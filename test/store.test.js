import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/store.js';

const data = { guildId: 'guild', ownerId: 'participant', supportRoleId: 'staff', category: 'technical',
  subject: 'Platform unavailable', details: 'The login page returns an error.', team: 'Team Zero' };
const open = (store, ownerId = data.ownerId, now = Date.now()) => {
  const ticket = store.reserve({ ...data, ownerId }, now);
  return store.attach(ticket.id, `channel-${ticket.id}`);
};

test('one player can create many tickets immediately, including while another is still being created', () => {
  const store = new Store(':memory:');
  try {
    const first = store.reserve(data);
    const second = store.reserve(data);
    assert.notEqual(first.id, second.id);
    store.attach(first.id, 'private-channel');
    const additional = Array.from({ length: 100 }, () => open(store));
    assert.equal(store.activeForOwner(data.guildId, data.ownerId).length, 102);
    assert.equal(new Set(additional.map(t => t.channel_id)).size, 100);
  } finally { store.close(); }
});

test('separate database connections can create tickets for the same player', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pz-test-'));
  const first = new Store(join(dir, 'tickets.sqlite'));
  const second = new Store(join(dir, 'tickets.sqlite'));
  try {
    const a = first.reserve(data);
    const b = second.reserve(data);
    assert.notEqual(a.id, b.id);
    assert.equal(first.activeForOwner(data.guildId, data.ownerId).length, 2);
  } finally { first.close(); second.close(); rmSync(dir, { recursive: true }); }
});

test('configuration, ticket ownership, and claims survive a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pz-test-'));
  const path = join(dir, 'tickets.sqlite');
  let store = new Store(path);
  try {
    store.saveConfig(data.guildId, { supportRoleId: 'staff', categoryId: 'category', logChannelId: 'logs' });
    const ticket = open(store);
    assert.equal(store.claim(ticket.id, 'alice'), true);
    assert.equal(store.claim(ticket.id, 'bob'), false);
    store.close();
    store = new Store(path);
    assert.equal(store.config(data.guildId).supportRoleId, 'staff');
    assert.equal(store.byChannel(ticket.channel_id).claimed_by, 'alice');
    assert.equal(store.activeForOwner(data.guildId, data.ownerId)[0].id, ticket.id);
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});

test('closing and reopening one ticket does not restrict other tickets from the same player', () => {
  const store = new Store(':memory:');
  try {
    const ticket = open(store, data.ownerId, Date.now() - 120_000);
    store.beginTransition(ticket.id, 'closed', 'staff-member', 'Resolved');
    assert.equal(store.get(ticket.id).pending_state, 'closed');
    const second = open(store);
    store.finishTransition(ticket.id, 'closed');
    assert.equal(store.get(ticket.id).close_reason, 'Resolved');
    assert.equal(store.claim(ticket.id, 'staff-member'), false);
    store.beginTransition(ticket.id, 'open', 'staff-member');
    const third = open(store);
    assert.equal(store.activeForOwner(data.guildId, data.ownerId).length, 3);
    store.finishTransition(ticket.id, 'open');
    assert.equal(store.get(ticket.id).closed_at, null);
    assert.equal(store.get(second.id).status, 'open');
    assert.equal(store.get(third.id).status, 'open');
  } finally { store.close(); }
});

test('failed creation can be retried and rapid close/recreate has no cooldown', () => {
  const store = new Store(':memory:');
  try {
    const reservation = store.reserve(data);
    store.abandon(reservation.id);
    const ticket = open(store);
    store.abandon(ticket.id);
    assert.equal(store.get(ticket.id).status, 'open');
    store.beginTransition(ticket.id, 'closed', 'staff', 'Done');
    store.finishTransition(ticket.id, 'closed');
    assert.equal(store.reserve(data, ticket.created_at).status, 'creating');
  } finally { store.close(); }
});

test('upgrading an existing database removes the old limit without losing tickets or claims', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pz-upgrade-'));
  const path = join(dir, 'tickets.sqlite');
  let store = new Store(path);
  try {
    const existing = open(store);
    store.claim(existing.id, 'staff-member');
    store.db.exec(`CREATE UNIQUE INDEX one_active_ticket ON tickets(guild_id, owner_id)
      WHERE status IN ('creating','open') OR pending_state='open'`);
    store.close();
    store = new Store(path);
    const another = open(store, data.ownerId, existing.created_at);
    assert.notEqual(existing.id, another.id);
    assert.equal(store.get(existing.id).claimed_by, 'staff-member');
    assert.equal(store.get(existing.id).channel_id, existing.channel_id);
    assert.equal(store.activeForOwner(data.guildId, data.ownerId).length, 2);
    assert.equal(store.db.prepare("SELECT name FROM sqlite_master WHERE name='one_active_ticket'").get(), undefined);
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});

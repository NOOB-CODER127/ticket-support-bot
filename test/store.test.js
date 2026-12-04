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

test('duplicate reservations are rejected and transaction rollback leaves database usable', () => {
  const store = new Store(':memory:');
  try {
    const ticket = store.reserve(data);
    assert.throws(() => store.reserve(data), /being created/);
    store.attach(ticket.id, 'private-channel');
    assert.throws(() => store.reserve(data), /private-channel/);
    assert.equal(store.reserve({ ...data, ownerId: 'another-participant' }).status, 'creating');
  } finally { store.close(); }
});

test('one database enforces the active-ticket constraint across connections', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pz-test-'));
  const first = new Store(join(dir, 'tickets.sqlite'));
  const second = new Store(join(dir, 'tickets.sqlite'));
  try {
    first.reserve(data);
    assert.throws(() => second.reserve(data), /being created/);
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
    assert.equal(store.active(data.guildId, data.ownerId).id, ticket.id);
  } finally { store.close(); rmSync(dir, { recursive: true }); }
});

test('close intent is durable and reopening cannot create a second active ticket', () => {
  const store = new Store(':memory:');
  try {
    const ticket = open(store, data.ownerId, Date.now() - 120_000);
    store.beginTransition(ticket.id, 'closed', 'staff-member', 'Resolved');
    assert.equal(store.get(ticket.id).pending_state, 'closed');
    assert.throws(() => store.reserve(data), /already have an open/);
    store.finishTransition(ticket.id, 'closed');
    assert.equal(store.get(ticket.id).close_reason, 'Resolved');
    assert.equal(store.claim(ticket.id, 'staff-member'), false);
    const newer = open(store);
    assert.throws(() => store.beginTransition(ticket.id, 'open', 'staff-member'), /another open ticket/);
    store.deleted(newer.id);
    store.beginTransition(ticket.id, 'open', 'staff-member');
    assert.equal(store.active(data.guildId, data.ownerId).id, ticket.id);
    assert.throws(() => store.reserve(data), /already have an open/);
    store.finishTransition(ticket.id, 'open');
    assert.equal(store.get(ticket.id).closed_at, null);
  } finally { store.close(); }
});

test('failed creation can be retried, but rapid close/recreate is rate limited', () => {
  const store = new Store(':memory:');
  try {
    const reservation = store.reserve(data);
    store.abandon(reservation.id);
    const ticket = open(store);
    store.abandon(ticket.id);
    assert.equal(store.get(ticket.id).status, 'open');
    store.beginTransition(ticket.id, 'closed', 'staff', 'Done');
    store.finishTransition(ticket.id, 'closed');
    assert.throws(() => store.reserve(data), /one minute/);
    assert.equal(store.reserve(data, Date.now() + 61_000).status, 'creating');
  } finally { store.close(); }
});

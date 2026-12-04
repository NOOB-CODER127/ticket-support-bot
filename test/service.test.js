import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, Collection } from 'discord.js';
import { Store } from '../src/store.js';
import { TicketService } from '../src/service.js';

const guildId = '111111111111111111';
const ownerId = '222222222222222222';
const supportRoleId = '333333333333333333';
const botId = '444444444444444444';
const form = { category: 'technical', subject: 'Cannot log in', details: 'Error on login', team: '' };

function fixture() {
  const store = new Store(':memory:');
  store.saveConfig(guildId, { supportRoleId, categoryId: 'category', logChannelId: 'logs' });
  const channels = new Collection([['category', { id: 'category', type: ChannelType.GuildCategory }]]);
  let count = 0;
  const makeChannel = (id, topic) => {
    const messages = new Collection();
    const channel = { id, topic, applied: [],
      send: async payload => {
        const message = { id: `message-${++count}`, payload, edit: async edited => { message.payload = edited; } };
        messages.set(message.id, message);
        return message;
      },
      messages: { fetch: async messageId => {
        if (!messages.has(messageId)) throw Object.assign(new Error('Unknown Message'), { code: 10008 });
        return messages.get(messageId);
      } },
      permissionOverwrites: { set: async overwrites => { channel.applied.push(overwrites); } },
    };
    channels.set(id, channel);
    return channel;
  };
  const guild = { id: guildId,
    roles: { fetch: async () => ({ id: supportRoleId }) },
    channels: {
      fetch: async id => id ? channels.get(id) : channels,
      create: async options => makeChannel(`channel-${++count}`, options.topic),
    },
  };
  const service = new TicketService(store, botId);
  service.audit = async () => {}; // Log privacy is tested separately.
  return { store, service, guild, channels, makeChannel };
}

test('open, claim, close, and reopen preserve the same private ticket', async () => {
  const { store, service, guild, channels } = fixture();
  try {
    const ticket = await service.open(guild, ownerId, form);
    const channel = channels.get(ticket.channel_id);
    assert.equal(store.get(ticket.id).status, 'open');
    assert.ok(store.get(ticket.id).control_id);
    await service.assign(guild, channel, ticket.id, 'staff-a', false);
    await assert.rejects(service.assign(guild, channel, ticket.id, 'staff-b', false), /already been claimed/);
    await assert.rejects(service.assign(guild, channel, ticket.id, 'staff-b', true), /assigned staff/);
    await service.assign(guild, channel, ticket.id, 'staff-a', true);
    await service.transition(guild, channel, ticket.id, 'closed', 'staff-a', 'Account fixed');
    assert.equal(store.get(ticket.id).close_reason, 'Account fixed');
    await service.transition(guild, channel, ticket.id, 'open', 'staff-a');
    assert.equal(store.get(ticket.id).status, 'open');
    assert.equal(store.get(ticket.id).channel_id, channel.id);
    assert.equal(channel.applied.length, 2);
  } finally { store.close(); }
});

test('channel creation failure releases the reservation when Discord confirms no channel exists', async () => {
  const { store, service, guild } = fixture();
  try {
    guild.channels.create = async () => { throw new Error('Network failure'); };
    await assert.rejects(service.open(guild, ownerId, form), /Network failure/);
    assert.equal(store.activeForOwner(guildId, ownerId).length, 0);
  } finally { store.close(); }
});

test('creation timeout recovers a channel that Discord created before the response was lost', async () => {
  const { store, service, guild, makeChannel } = fixture();
  try {
    guild.channels.create = async options => { makeChannel('recovered-channel', options.topic); throw new Error('Timeout'); };
    const ticket = await service.open(guild, ownerId, form);
    assert.equal(ticket.channel_id, 'recovered-channel');
    assert.equal(store.all(guildId).length, 1);
  } finally { store.close(); }
});

test('failed permission update leaves a durable intent that startup completes', async () => {
  const { store, service, guild, channels } = fixture();
  try {
    const ticket = await service.open(guild, ownerId, form);
    const channel = channels.get(ticket.channel_id);
    const original = channel.permissionOverwrites.set;
    channel.permissionOverwrites.set = async () => { throw new Error('Missing permissions'); };
    await assert.rejects(service.transition(guild, channel, ticket.id, 'closed', 'staff', 'Resolved'), /Missing permissions/);
    assert.equal(store.get(ticket.id).pending_state, 'closed');
    channel.permissionOverwrites.set = original;
    await service.recover(guild);
    assert.equal(store.get(ticket.id).status, 'closed');
    assert.equal(store.get(ticket.id).pending_state, null);
    assert.equal(store.get(ticket.id).close_reason, 'Resolved');
  } finally { store.close(); }
});

test('startup recovers orphaned creation and marks deleted tickets', async () => {
  const { store, service, guild, makeChannel, channels } = fixture();
  try {
    const creating = store.reserve({ ...form, guildId, ownerId, supportRoleId });
    makeChannel('orphan', `pz-ticket=${creating.id}`);
    const abandoned = store.reserve({ ...form, guildId, ownerId: 'other-player', supportRoleId });
    await service.recover(guild);
    assert.equal(store.get(creating.id).channel_id, 'orphan');
    assert.equal(store.get(abandoned.id), undefined);
    channels.delete('orphan');
    await service.recover(guild);
    assert.equal(store.get(creating.id).status, 'deleted');
    assert.equal(store.activeForOwner(guildId, ownerId).length, 0);
  } finally { store.close(); }
});

test('the same player can submit tickets concurrently and staff can reopen one alongside the others', async () => {
  const { store, service, guild, channels } = fixture();
  try {
    const tickets = await Promise.all(Array.from({ length: 5 }, (_, i) =>
      service.open(guild, ownerId, { ...form, subject: `Issue ${i}` })));
    assert.equal(new Set(tickets.map(t => t.channel_id)).size, 5);
    assert.equal(store.activeForOwner(guildId, ownerId).length, 5);
    const first = tickets[0];
    const channel = channels.get(first.channel_id);
    await service.transition(guild, channel, first.id, 'closed', 'staff', 'Resolved');
    assert.equal(store.activeForOwner(guildId, ownerId).length, 4);
    await service.transition(guild, channel, first.id, 'open', 'staff');
    assert.equal(store.activeForOwner(guildId, ownerId).length, 5);
  } finally { store.close(); }
});

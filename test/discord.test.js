import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits as P, PermissionsBitField, Collection, ChannelType } from 'discord.js';
import { commands } from '../src/commands.js';
import { panel, ticketCard, openModal, closeModal, eventInfo } from '../src/ui.js';
import { CATEGORIES } from '../src/event.js';
import { ticketOverwrites } from '../src/permissions.js';
import { canManageTicket, createHandler } from '../src/handlers.js';
import { assertPrivateLog, readTicketForm } from '../src/validation.js';
import { transcript } from '../src/transcript.js';

const ticket = { id: 1, guild_id: '111111111111111111', owner_id: '222222222222222222', support_role_id: '333333333333333333',
  channel_id: '555555555555555555', category: 'technical', subject: '*'.repeat(100), details: '*'.repeat(2000), team: '@everyone',
  status: 'open', created_at: Date.now(), claimed_by: null };
const botId = '444444444444444444';
const member = (id, staff = false, admin = false) => ({ id, permissions: new PermissionsBitField(admin ? [P.Administrator] : []),
  roles: { cache: new Map(staff ? [[ticket.support_role_id, {}]] : []) } });

test('commands and all interaction builders serialize within Discord limits', () => {
  for (const command of commands) command.toJSON();
  for (const category of CATEGORIES) openModal(category).toJSON();
  closeModal(ticket).toJSON();
  for (const payload of [panel(), eventInfo(), ticketCard(ticket), ticketCard({ ...ticket, status: 'closed', close_reason: '*'.repeat(500) })]) {
    for (const embed of payload.embeds) {
      const json = embed.toJSON();
      assert.ok(json.description.length <= 4096);
      for (const field of json.fields || []) assert.ok(field.value.length <= 1024);
    }
    for (const component of payload.components || []) component.toJSON();
  }
});

test('ticket permissions hide channels and keep closed participants read only', () => {
  const open = ticketOverwrites(ticket, botId);
  assert.ok(open.find(o => o.id === ticket.guild_id).deny.includes(P.ViewChannel));
  assert.ok(open.find(o => o.id === ticket.owner_id).allow.includes(P.SendMessages));
  const closed = ticketOverwrites(ticket, botId, true);
  const owner = closed.find(o => o.id === ticket.owner_id);
  assert.ok(owner.allow.includes(P.ViewChannel));
  assert.ok(owner.deny.includes(P.SendMessages));
  assert.ok(owner.deny.includes(P.CreatePrivateThreads));
  assert.ok(!closed.some(o => o.id === 'unrelated-role'));
});

test('participants may close only their own ticket; staff actions require the ticket support role', () => {
  assert.equal(canManageTicket(member(ticket.owner_id), ticket, 'close'), true);
  assert.equal(canManageTicket(member('other'), ticket, 'close'), false);
  for (const action of ['claim', 'release', 'reopen', 'transcript']) {
    assert.equal(canManageTicket(member(ticket.owner_id), ticket, action), false);
    assert.equal(canManageTicket(member('staff', true), ticket, action), true);
    assert.equal(canManageTicket(member('admin', false, true), ticket, action), true);
  }
});

test('forged ticket IDs cannot act in a different ticket channel', async () => {
  const handler = createHandler({ store: { get: () => ticket }, service: {}, guildId: ticket.guild_id, botId });
  const replies = [];
  await handler({ guildId: ticket.guild_id, channelId: 'different-channel', member: member('staff', true),
    inCachedGuild: () => true, isButton: () => true, isChatInputCommand: () => false,
    isStringSelectMenu: () => false, isModalSubmit: () => false, customId: 'pz:reopen:1',
    reply: async data => replies.push(data.content) });
  assert.match(replies[0], /matching support ticket/);
});

test('players with existing tickets can open another ticket form', async () => {
  let shown;
  const handler = createHandler({
    store: { config: () => ({}), activeForOwner: () => [ticket] },
    service: {}, guildId: ticket.guild_id, botId,
  });
  await handler({ guildId: ticket.guild_id, user: { id: ticket.owner_id }, values: ['technical'],
    inCachedGuild: () => true, isButton: () => false, isChatInputCommand: () => false,
    isStringSelectMenu: () => true, isModalSubmit: () => false, customId: 'pz:create',
    showModal: async modal => { shown = modal.toJSON(); } });
  assert.equal(shown.custom_id, 'pz:open:technical');
});

test('log validation rejects public visibility and unrelated role grants', () => {
  const guild = { id: ticket.guild_id, roles: { everyone: {}, cache: new Map() } };
  const channel = { type: ChannelType.GuildText, permissionsFor: () => new PermissionsBitField([P.ViewChannel]),
    permissionOverwrites: { cache: new Map() } };
  assert.throws(() => assertPrivateLog(channel, guild, ticket.support_role_id, botId), /private/);
  channel.permissionsFor = () => new PermissionsBitField();
  channel.permissionOverwrites.cache.set(guild.id, { id: guild.id, type: 0,
    allow: new PermissionsBitField(), deny: new PermissionsBitField([P.ViewChannel]) });
  channel.permissionOverwrites.cache.set('other', { id: 'other', type: 0, allow: new PermissionsBitField([P.ViewChannel]) });
  assert.throws(() => assertPrivateLog(channel, guild, ticket.support_role_id, botId), /outside/);
  channel.permissionOverwrites.cache.clear();
  channel.permissionOverwrites.cache.set(guild.id, { id: guild.id, type: 0,
    allow: new PermissionsBitField(), deny: new PermissionsBitField([P.ViewChannel]) });
  assert.doesNotThrow(() => assertPrivateLog(channel, guild, ticket.support_role_id, botId));
});

test('whitespace-only ticket forms are rejected', () => {
  assert.throws(() => readTicketForm({ getTextInputValue: () => '   ' }), /Provide a subject/);
});

test('transcript paginates, orders messages, preserves text, and marks truncation', async () => {
  const messages = Array.from({ length: 105 }, (_, i) => ({ id: String(1000 + i), createdAt: new Date(i * 1000),
    author: { id: 'author', username: 'user', bot: false }, content: `<script>message ${i}</script>\nnext line`,
    attachments: new Map(), embeds: [] }));
  const channel = { id: 'channel', messages: { fetch: async ({ limit, before }) => new Collection(messages
    .filter(m => !before || BigInt(m.id) < BigInt(before)).reverse().slice(0, limit).map(m => [m.id, m])) } };
  const result = await transcript(channel, ticket);
  const rows = result.attachment.attachment.toString().trim().split('\n').map(line => JSON.parse(line));
  assert.equal(rows.length, 106);
  assert.equal(rows[1].id, '1000');
  assert.equal(rows.at(-1).id, '1104');
  assert.equal(rows[1].content, messages[0].content);
  assert.equal(result.truncated, false);
  const limited = await transcript(channel, ticket, { maxMessages: 3 });
  assert.equal(limited.truncated, true);
  const small = await transcript(channel, ticket, { maxBytes: 1 });
  assert.equal(small.truncated, true);
});

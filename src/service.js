import { ChannelType } from 'discord.js';
import { ticketOverwrites } from './permissions.js';
import { ticketCard } from './ui.js';
import { UserError, logError } from './errors.js';
import { assertPrivateLog } from './validation.js';

export class TicketService {
  constructor(store, botId) {
    this.store = store;
    this.botId = botId;
    this.locks = new Set();
  }

  async locked(key, work) {
    if (this.locks.has(key)) throw new UserError('An action is already in progress. Please wait a moment.');
    this.locks.add(key);
    try { return await work(); } finally { this.locks.delete(key); }
  }

  async open(guild, ownerId, data) {
    return this.locked(`owner:${ownerId}`, async () => {
      const config = this.store.config(guild.id);
      if (!config) throw new UserError('Support has not been configured. Please contact an organiser.');
      const parent = await guild.channels.fetch(config.categoryId);
      const role = await guild.roles.fetch(config.supportRoleId);
      if (!parent || parent.type !== ChannelType.GuildCategory || !role) {
        throw new UserError('The support category or role is missing. An organiser needs to run /setup again.');
      }
      const ticket = this.store.reserve({ ...data, guildId: guild.id, ownerId, supportRoleId: role.id });
      let channel;
      try {
        channel = await guild.channels.create({
          name: `ticket-${String(ticket.id).padStart(4, '0')}`,
          type: ChannelType.GuildText, parent: parent.id,
          topic: `pz-ticket=${ticket.id}`,
          permissionOverwrites: ticketOverwrites(ticket, this.botId),
          reason: `Protocol Zero ticket #${ticket.id}`,
        });
        this.store.attach(ticket.id, channel.id);
      } catch (error) {
        // A network timeout may mean Discord created the channel. Reconcile by topic
        // before releasing the reservation, so a retry cannot create duplicates.
        try {
          const channels = await guild.channels.fetch();
          channel = channels.find(c => c?.topic === `pz-ticket=${ticket.id}`);
          if (channel) this.store.attach(ticket.id, channel.id);
          else this.store.abandon(ticket.id);
        } catch (recoveryError) {
          logError(`Creation recovery pending for ticket ${ticket.id}`, recoveryError);
        }
        if (!this.store.get(ticket.id)?.channel_id) throw error;
      }
      const saved = this.store.get(ticket.id);
      await this.refresh(channel, saved).catch(error => logError(`Ticket ${ticket.id} card pending`, error));
      // Explicit IDs only: participant-provided content never triggers mentions.
      await channel.send({ content: `<@${ownerId}> <@&${role.id}> — your support ticket is ready.`,
        allowedMentions: { users: [ownerId], roles: [role.id] } })
        .catch(error => logError(`Ticket ${ticket.id} notification failed`, error));
      await this.audit(guild, `Ticket #${ticket.id} opened by <@${ownerId}> · ${data.category} · <#${channel.id}>`);
      return saved;
    });
  }

  async refresh(channel, ticket) {
    if (ticket.control_id) {
      try {
        const message = await channel.messages.fetch(ticket.control_id);
        await message.edit(ticketCard(ticket));
        return;
      } catch (error) {
        if (error.code !== 10008) throw error; // Only replace genuinely deleted messages.
      }
    }
    const message = await channel.send({ ...ticketCard(ticket), allowedMentions: { parse: [] } });
    this.store.control(ticket.id, message.id);
  }

  async transition(guild, channel, id, state, actorId, reason = null) {
    return this.locked(`ticket:${id}`, async () => {
      let ticket = this.store.get(id);
      if (ticket.status === 'deleted') throw new UserError('This ticket channel has been deleted.');
      if (ticket.pending_state && ticket.pending_state !== state) {
        throw new UserError('The previous action is incomplete. Retry that action before changing the ticket again.');
      }
      if (ticket.status !== state || ticket.pending_state) {
        ticket = this.store.beginTransition(id, state, actorId, reason);
        // Persist intent first; recovery completes interrupted permission changes.
        await channel.permissionOverwrites.set(ticketOverwrites(ticket, this.botId, state === 'closed'),
          `Protocol Zero ticket #${id}: ${state}`);
        ticket = this.store.finishTransition(id, state);
        await this.audit(guild, `Ticket #${id} ${state} by <@${actorId}> · <#${channel.id}>`);
      }
      await this.refresh(channel, ticket);
      return ticket;
    });
  }

  async assign(guild, channel, id, actorId, release, administrator = false) {
    return this.locked(`ticket:${id}`, async () => {
      const ticket = this.store.get(id);
      if (ticket.status !== 'open' || ticket.pending_state) throw new UserError('Only open tickets can be assigned.');
      if (release) {
        if (ticket.claimed_by && ticket.claimed_by !== actorId && !administrator) {
          throw new UserError('Only the assigned staff member or an administrator can release this ticket.');
        }
        this.store.release(id);
      } else if (!this.store.claim(id, actorId)) {
        throw new UserError('This ticket has already been claimed.');
      }
      await this.refresh(channel, this.store.get(id));
      await this.audit(guild, `Ticket #${id} ${release ? 'released' : 'claimed'} by <@${actorId}> · <#${channel.id}>`);
    });
  }

  async audit(guild, content) {
    try {
      const config = this.store.config(guild.id);
      const channel = await guild.channels.fetch(config.logChannelId);
      assertPrivateLog(channel, guild, config.supportRoleId, this.botId);
      await channel.send({ content, allowedMentions: { parse: [] } });
    } catch (error) { logError('Support log delivery failed', error); }
  }

  async recover(guild) {
    // A complete fetch is required: never mark channels deleted after a fetch failure.
    const channels = await guild.channels.fetch();
    for (let ticket of this.store.all(guild.id)) {
      try {
        let channel = channels.get(ticket.channel_id);
        if (ticket.status === 'creating') {
          channel = channels.find(c => c?.topic === `pz-ticket=${ticket.id}`);
          if (!channel) { this.store.abandon(ticket.id); continue; }
          ticket = this.store.attach(ticket.id, channel.id);
        }
        if (!channel) { this.store.deleted(ticket.id); continue; }
        if (ticket.pending_state) {
          await channel.permissionOverwrites.set(ticketOverwrites(ticket, this.botId, ticket.pending_state === 'closed'));
          ticket = this.store.finishTransition(ticket.id, ticket.pending_state);
        }
        await this.refresh(channel, ticket);
      } catch (error) { logError(`Recovery pending for ticket ${ticket.id}`, error); }
    }
  }
}

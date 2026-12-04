import { ChannelType, MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import { categoryFor } from './event.js';
import { UserError, logError } from './errors.js';
import { isStaff } from './permissions.js';
import { closeModal, eventInfo, openModal, panel } from './ui.js';
import { readTicketForm, validateSetup } from './validation.js';
import { transcript } from './transcript.js';

const privateReply = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const defer = interaction => interaction.deferReply({ flags: MessageFlags.Ephemeral });

export function canManageTicket(member, ticket, action) {
  return isStaff(member, ticket.support_role_id) || (action === 'close' && member.id === ticket.owner_id);
}

export function createHandler({ store, service, guildId, botId, isReady = () => true }) {
  function getTicket(interaction, id) {
    const ticket = id ? store.get(Number(id)) : store.byChannel(interaction.channelId);
    if (!ticket || ticket.guild_id !== interaction.guildId || ticket.channel_id !== interaction.channelId || ticket.status === 'deleted') {
      throw new UserError('Use this action inside the matching support ticket channel.');
    }
    return ticket;
  }

  async function ticketAction(interaction, action, id, reason) {
    const ticket = getTicket(interaction, id);
    if (!canManageTicket(interaction.member, ticket, action)) {
      throw new UserError(action === 'close' ? 'Only the ticket owner or support staff can close this ticket.' : 'This action is for support staff only.');
    }
    if (action === 'close' && interaction.isButton()) {
      if (ticket.status !== 'open') throw new UserError('This ticket is already closed.');
      return interaction.showModal(closeModal(ticket));
    }
    await defer(interaction);
    if (action === 'transcript') {
      const exported = await transcript(interaction.channel, ticket);
      return interaction.editReply({ content: exported.truncated
        ? 'Transcript exported. This ticket exceeds the export limit; the file contains the newest messages only.'
        : 'Transcript exported. Attachment links may expire; attached files are not embedded.', files: [exported.attachment] });
    }
    if (action === 'close' || action === 'reopen') {
      if (action === 'close' && (!reason?.trim() || reason.trim().length > 500)) throw new UserError('Provide a closing reason of 1–500 characters.');
      await service.transition(interaction.guild, interaction.channel, ticket.id,
        action === 'close' ? 'closed' : 'open', interaction.user.id, reason?.trim());
      return interaction.editReply(action === 'close' ? 'Ticket closed. The participant can still read this channel; staff can reopen it.' : 'Ticket reopened.');
    }
    if (action === 'claim' || action === 'release') {
      // The card offers release when already claimed; the slash command always claims.
      const release = action === 'release' || (interaction.isButton() && Boolean(ticket.claimed_by));
      await service.assign(interaction.guild, interaction.channel, ticket.id, interaction.user.id,
        release, interaction.member.permissions.has(P.Administrator));
      return interaction.editReply(release ? 'Assignment released.' : 'Ticket assigned to you.');
    }
    throw new UserError('Unknown ticket action.');
  }

  return async interaction => {
    if (!interaction.isChatInputCommand() && !interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isModalSubmit()) return;
    try {
      if (interaction.guildId !== guildId || !interaction.inCachedGuild()) throw new UserError('Use this bot in the configured Protocol Zero server.');
      if (!isReady()) throw new UserError('Support is restarting. Please try again in a moment.');
      if (interaction.isChatInputCommand()) {
        if (interaction.commandName === 'event') return await interaction.reply({ ...eventInfo(), flags: MessageFlags.Ephemeral });
        if (interaction.commandName === 'ticket') {
          return await ticketAction(interaction, interaction.options.getSubcommand(), null, interaction.options.getString('reason'));
        }
        if (!['setup', 'panel'].includes(interaction.commandName)) return;
        if (!interaction.member.permissions.has(P.ManageGuild)) throw new UserError('You need Manage Server permission to configure the support desk.');
        await defer(interaction);
        if (interaction.commandName === 'setup') {
          const config = {
            ...store.config(guildId),
            supportRoleId: interaction.options.getRole('support-role', true).id,
            categoryId: interaction.options.getChannel('ticket-category', true).id,
            logChannelId: interaction.options.getChannel('log-channel', true).id,
          };
          await validateSetup(interaction.guild, config, botId);
          store.saveConfig(guildId, config);
          return await interaction.editReply('Support configured. Run /panel in your public support desk channel.');
        }
        const config = store.config(guildId);
        if (!config) throw new UserError('Run /setup before posting the support panel.');
        const channel = interaction.options.getChannel('channel') || interaction.channel;
        if (channel.type !== ChannelType.GuildText) throw new UserError('Choose a server text channel for the support panel.');
        const me = await interaction.guild.members.fetchMe();
        if (!channel.permissionsFor(me).has([P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory])) {
          throw new UserError('Allow the bot to view, send messages, embed links, and read history in the panel channel.');
        }
        let message;
        if (config.panelChannelId === channel.id && config.panelMessageId) {
          try { message = await channel.messages.fetch(config.panelMessageId); }
          catch (error) { if (error.code !== 10008) throw error; }
        }
        if (message) await message.edit(panel());
        else message = await channel.send({ ...panel(), allowedMentions: { parse: [] } });
        store.saveConfig(guildId, { ...config, panelChannelId: channel.id, panelMessageId: message.id });
        return await interaction.editReply(`Support panel ready: ${message.url}`);
      }
      if (interaction.isStringSelectMenu() && interaction.customId === 'pz:create') {
        const category = categoryFor(interaction.values[0]);
        if (!category) throw new UserError('Choose a valid support category.');
        if (!store.config(guildId)) throw new UserError('Support is not configured. Please contact an organiser.');
        const active = store.active(guildId, interaction.user.id);
        if (active) throw new UserError(active.channel_id ? `Your open ticket is <#${active.channel_id}>.` : 'Your ticket is being created. Please wait.');
        return await interaction.showModal(openModal(category));
      }
      if (interaction.isModalSubmit() && interaction.customId.startsWith('pz:open:')) {
        const category = categoryFor(interaction.customId.split(':')[2]);
        if (!category) throw new UserError('Invalid support category. Open a new ticket from the panel.');
        await defer(interaction);
        const ticket = await service.open(interaction.guild, interaction.user.id, { category: category.id, ...readTicketForm(interaction.fields) });
        return await interaction.editReply(`Your private support ticket is ready: <#${ticket.channel_id}>.`);
      }
      if (interaction.isModalSubmit() && /^pz:resolve:\d+$/.test(interaction.customId)) {
        return await ticketAction(interaction, 'close', interaction.customId.split(':')[2], interaction.fields.getTextInputValue('reason'));
      }
      if (interaction.isButton()) {
        const match = /^pz:(claim|close|reopen|transcript):(\d+)$/.exec(interaction.customId);
        if (match) return await ticketAction(interaction, match[1], match[2]);
      }
    } catch (error) {
      logError('Support interaction failed', error);
      const content = error instanceof UserError ? error.message
        : 'That action could not be completed. Please try again. If it continues, ask an organiser to check the bot permissions and logs.';
      try {
        if (interaction.deferred) await interaction.editReply({ content, allowedMentions: { parse: [] } });
        else if (interaction.replied) await interaction.followUp(privateReply(content));
        else await interaction.reply(privateReply(content));
      } catch (replyError) { logError('Unable to reply to interaction', replyError); }
    }
  };
}

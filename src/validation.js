import { ChannelType, PermissionFlagsBits as P, OverwriteType } from 'discord.js';
import { BOT_PERMISSIONS } from './permissions.js';
import { UserError } from './errors.js';

export function assertPrivateLog(channel, guild, supportRoleId, botId) {
  if (channel?.type !== ChannelType.GuildText ||
      !channel.permissionOverwrites.cache.get(guild.id)?.deny.has(P.ViewChannel) ||
      channel.permissionsFor(guild.roles.everyone).has(P.ViewChannel)) {
    throw new UserError('Use a private staff text channel for logs: deny View Channel to @everyone.');
  }
  for (const overwrite of channel.permissionOverwrites.cache.values()) {
    if (!overwrite.allow.has(P.ViewChannel)) continue;
    if (overwrite.id === supportRoleId || overwrite.id === botId) continue;
    if (overwrite.type === OverwriteType.Role) {
      const role = guild.roles.cache.get(overwrite.id);
      if (role?.permissions.has(P.Administrator) || (role?.managed && role?.tags?.botId === botId)) continue;
    }
    throw new UserError('The log channel grants View Channel outside the support role. Remove those grants or choose another private channel.');
  }
}

export async function validateSetup(guild, config, botId) {
  const role = await guild.roles.fetch(config.supportRoleId);
  if (!role || role.id === guild.id || role.managed) throw new UserError('Choose a normal staff role, separate from @everyone and bot roles.');
  const category = await guild.channels.fetch(config.categoryId);
  const logs = await guild.channels.fetch(config.logChannelId);
  if (category?.type !== ChannelType.GuildCategory || !logs) throw new UserError('Choose an existing ticket category and private staff log channel.');
  assertPrivateLog(logs, guild, role.id, botId);
  if (!logs.permissionsFor(role).has(P.ViewChannel)) throw new UserError('Allow the support role to view the staff log channel.');
  const me = await guild.members.fetchMe();
  if (!category.permissionsFor(me).has(BOT_PERMISSIONS)) {
    throw new UserError('The bot needs View Channel, Read Message History, Send Messages, Embed Links, Attach Files, Add Reactions, Manage Channels, and Manage Roles in the ticket category.');
  }
  if (!logs.permissionsFor(me).has([P.ViewChannel, P.SendMessages])) {
    throw new UserError('Allow the bot to view and send messages in the staff log channel.');
  }
}

export function readTicketForm(fields) {
  const subject = fields.getTextInputValue('subject').trim();
  const details = fields.getTextInputValue('details').trim();
  const team = fields.getTextInputValue('team').trim();
  if (!subject || !details || subject.length > 100 || details.length > 2000 || team.length > 100) {
    throw new UserError('Provide a subject (1–100 characters), description (1–2000), and optional team name (up to 100).');
  }
  return { subject, details, team };
}

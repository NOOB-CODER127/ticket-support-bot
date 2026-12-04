import { PermissionFlagsBits as P } from 'discord.js';

export const READ = [P.ViewChannel, P.ReadMessageHistory];
export const WRITE = [P.SendMessages, P.AttachFiles, P.EmbedLinks, P.AddReactions];
const THREADS = [P.CreatePublicThreads, P.CreatePrivateThreads, P.SendMessagesInThreads];
export const BOT_PERMISSIONS = [...READ, ...WRITE, P.ManageChannels, P.ManageRoles];

export function ticketOverwrites(ticket, botId, closed = false) {
  return [
    { id: ticket.guild_id, type: 0, deny: [P.ViewChannel, ...THREADS] },
    { id: ticket.support_role_id, type: 0, allow: [...READ, ...WRITE], deny: THREADS },
    { id: botId, type: 1, allow: BOT_PERMISSIONS },
    { id: ticket.owner_id, type: 1, allow: closed ? READ : [...READ, ...WRITE], deny: [...THREADS, ...(closed ? WRITE : [])] },
  ];
}

export function isStaff(member, roleId) {
  return member.permissions.has(P.Administrator) || member.roles.cache.has(roleId);
}

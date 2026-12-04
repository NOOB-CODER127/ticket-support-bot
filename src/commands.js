import { ChannelType, InteractionContextType, PermissionFlagsBits as P, SlashCommandBuilder } from 'discord.js';

const command = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description)
  .setContexts(InteractionContextType.Guild);

export const commands = [
  command('setup', 'Configure Protocol Zero support (organisers only)')
    .setDefaultMemberPermissions(P.ManageGuild)
    .addRoleOption(o => o.setName('support-role').setDescription('Staff who can access and manage tickets').setRequired(true))
    .addChannelOption(o => o.setName('ticket-category').setDescription('Category for private ticket channels')
      .addChannelTypes(ChannelType.GuildCategory).setRequired(true))
    .addChannelOption(o => o.setName('log-channel').setDescription('Private staff text channel for ticket activity')
      .addChannelTypes(ChannelType.GuildText).setRequired(true)),
  command('panel', 'Post or update the support desk panel (organisers only)')
    .setDefaultMemberPermissions(P.ManageGuild)
    .addChannelOption(o => o.setName('channel').setDescription('Public support desk channel (defaults to this channel)')
      .addChannelTypes(ChannelType.GuildText)),
  command('event', 'View the Protocol Zero timeline, team size, and official website'),
  command('ticket', 'Manage the ticket in this channel')
    .addSubcommand(o => o.setName('claim').setDescription('Assign this ticket to yourself (staff)'))
    .addSubcommand(o => o.setName('release').setDescription('Release your assignment (staff)'))
    .addSubcommand(o => o.setName('close').setDescription('Close this ticket with a resolution')
      .addStringOption(s => s.setName('reason').setDescription('Resolution or reason for closing').setMaxLength(500).setRequired(true)))
    .addSubcommand(o => o.setName('reopen').setDescription('Reopen this ticket (staff)'))
    .addSubcommand(o => o.setName('transcript').setDescription('Download a private conversation export (staff)')),
];

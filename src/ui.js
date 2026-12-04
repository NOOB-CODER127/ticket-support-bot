import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder,
  StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, escapeMarkdown,
} from 'discord.js';
import { CATEGORIES, EVENT, categoryFor } from './event.js';

const base = () => new EmbedBuilder().setColor(0x00c9a7).setFooter({ text: 'Protocol Zero • CyStar, IIT Madras' });
const safe = value => escapeMarkdown(value).replaceAll('@', '@\u200b');

export function panel() {
  return {
    embeds: [base().setTitle('PROTOCOL ZERO | SUPPORT DESK')
      .setDescription('**Learn. Build. Exploit. Defend.**\n\nNeed help with Protocol Zero? Choose a category below and describe your issue. We’ll open a private channel for you and the support team.\n\nYou can open multiple tickets at the same time. Please keep challenge solutions and flags out of support requests.')
      .addFields(
        { name: 'Before you open a ticket', value: 'Include the affected phase, error message, and steps to reproduce. You can attach screenshots inside your ticket. Never share passwords or access tokens.' },
        { name: 'Team size', value: '2–3 members', inline: true },
        { name: 'Event details', value: `[Official website](${EVENT.website}) · Use /event for the timeline.`, inline: true },
      )],
    components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
      .setCustomId('pz:create').setPlaceholder('Choose a support category…')
      .addOptions(CATEGORIES.map(({ id, label, description, emoji }) => ({ value: id, label, description, emoji }))))],
  };
}

export function eventInfo() {
  return { embeds: [base().setTitle(EVENT.name).setURL(EVENT.website)
    .setDescription(`**Learn. Build. Exploit. Defend.**\nOrganised by **${EVENT.organiser}**, in association with ${EVENT.partners}.`)
    .addFields(...EVENT.timeline.map(([name, value], i) => ({ name: `Phase ${i + 1} — ${name}`, value })),
      { name: 'Rewards & opportunities', value: '₹10,00,000 total cash prize pool, plus paid internship opportunities for top-performing participants at IIT Madras and partner institutions.' },
      { name: 'Team requirements', value: '2–3 members' })] };
}

export function openModal(category) {
  return new ModalBuilder().setCustomId(`pz:open:${category.id}`).setTitle(category.label)
    .addComponents(
      input('subject', 'What do you need help with?', TextInputStyle.Short, true, 100),
      input('details', 'Describe the issue and steps to reproduce', TextInputStyle.Paragraph, true, 2000),
      input('team', 'Team name / registration ID (optional)', TextInputStyle.Short, false, 100),
    );
}

function input(id, label, style, required, maxLength) {
  return new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label)
    .setStyle(style).setRequired(required).setMaxLength(maxLength));
}

export function closeModal(ticket) {
  return new ModalBuilder().setCustomId(`pz:resolve:${ticket.id}`).setTitle(`Close ticket #${ticket.id}`)
    .addComponents(input('reason', 'Resolution / reason for closing', TextInputStyle.Paragraph, true, 500));
}

export function ticketCard(ticket) {
  const closed = ticket.status === 'closed';
  const embed = base().setColor(closed ? 0x64748b : 0x00c9a7)
    .setTitle(`Ticket #${String(ticket.id).padStart(4, '0')} · ${closed ? 'Closed' : 'Open'}`)
    .setDescription(`**${safe(ticket.subject)}**\n\n${safe(ticket.details).slice(0, 3500)}`)
    .addFields(
      { name: 'Participant', value: `<@${ticket.owner_id}>`, inline: true },
      { name: 'Category', value: categoryFor(ticket.category)?.label ?? ticket.category, inline: true },
      { name: 'Assigned to', value: ticket.claimed_by ? `<@${ticket.claimed_by}>` : 'Waiting for support', inline: true },
      { name: 'Team / registration', value: safe(ticket.team || 'Not provided') },
    ).setTimestamp(ticket.created_at);
  if (closed) embed.addFields({ name: 'Resolution', value: safe(ticket.close_reason || 'Closed by support') });
  else embed.addFields({ name: 'Next steps', value: 'Add relevant screenshots here. A support team member will respond when available. Use Close ticket once resolved.' });
  const button = (action, label, style) => new ButtonBuilder().setCustomId(`pz:${action}:${ticket.id}`).setLabel(label).setStyle(style);
  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(...(closed
      ? [button('reopen', 'Reopen (staff)', ButtonStyle.Success), button('transcript', 'Transcript (staff)', ButtonStyle.Secondary)]
      : [button('claim', ticket.claimed_by ? 'Release (staff)' : 'Claim (staff)', ButtonStyle.Primary),
        button('close', 'Close ticket', ButtonStyle.Danger), button('transcript', 'Transcript (staff)', ButtonStyle.Secondary)]))],
  };
}

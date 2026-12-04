import { AttachmentBuilder } from 'discord.js';

// JSON Lines safely preserves user text without rendering HTML or Markdown.
export async function transcript(channel, ticket, { maxMessages = 5000, maxBytes = 7 * 1024 * 1024 } = {}) {
  let before;
  let bytes = 0;
  let truncated = false;
  const rows = [];
  outer: while (rows.length < maxMessages) {
    const limit = Math.min(100, maxMessages - rows.length);
    const batch = await channel.messages.fetch({ limit, ...(before ? { before } : {}) });
    if (!batch.size) break;
    const sorted = [...batch.values()].sort((a, b) => BigInt(a.id) > BigInt(b.id) ? -1 : 1);
    for (const message of sorted) {
      const row = JSON.stringify({
        id: message.id, timestamp: message.createdAt.toISOString(),
        author: { id: message.author.id, username: message.author.username, bot: message.author.bot },
        content: message.content,
        attachments: [...message.attachments.values()].map(a => ({ name: a.name, url: a.url })),
        embeds: message.embeds.map(e => e.toJSON()),
      });
      bytes += Buffer.byteLength(row) + 1;
      if (bytes > maxBytes) { truncated = true; break outer; }
      rows.push(row);
    }
    before = sorted.at(-1).id;
    if (batch.size < limit) break;
  }
  if (rows.length === maxMessages) {
    truncated = (await channel.messages.fetch({ limit: 1, before })).size > 0;
  }
  const header = JSON.stringify({
    type: 'ticket_metadata', ticketId: ticket.id, channelId: channel.id, ownerId: ticket.owner_id,
    category: ticket.category, subject: ticket.subject, details: ticket.details, team: ticket.team,
    status: ticket.status, claimedBy: ticket.claimed_by, closeReason: ticket.close_reason,
    createdAt: new Date(ticket.created_at).toISOString(), exportedAt: new Date().toISOString(),
    messageCount: rows.length, truncated,
    note: 'Chronological order. When truncated, only the newest messages are included. Deleted messages are unavailable. Attachment URLs may expire; files are not embedded.',
  });
  return { attachment: new AttachmentBuilder(Buffer.from([header, ...rows.reverse()].join('\n') + '\n'),
    { name: `protocol-zero-ticket-${ticket.id}.jsonl` }), truncated };
}

import { join } from 'node:path';
import { Client, Events, GatewayIntentBits, ActivityType } from 'discord.js';
import { readEnv } from './env.js';
import { Store } from './store.js';
import { TicketService } from './service.js';
import { createHandler } from './handlers.js';
import { logError } from './errors.js';

let env;
try { env = readEnv(); } catch (error) { console.error(error.message); process.exit(1); }
const store = new Store(join(env.dataDir, 'tickets.sqlite'));
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  allowedMentions: { parse: [], repliedUser: false },
});
let service;
let ready = false;
client.once(Events.ClientReady, async bot => {
  try {
    if (bot.user.id !== env.clientId) throw new Error('Application ID does not match the bot token.');
    const guild = await bot.guilds.fetch(env.guildId);
    await guild.roles.fetch();
    service = new TicketService(store, bot.user.id);
    client.on(Events.InteractionCreate, createHandler({ store, service, guildId: env.guildId, botId: bot.user.id, isReady: () => ready }));
    await service.recover(guild);
    ready = true;
    bot.user.setActivity('Protocol Zero | /event', { type: ActivityType.Watching });
    console.log(`Protocol Zero support is online in server ${guild.id}.`);
  } catch (error) {
    logError('Startup failed. Check the configured server, token, application ID, and bot permissions.', error);
    await client.destroy();
    store.close();
    process.exitCode = 1;
  }
});
client.on(Events.ChannelDelete, channel => {
  if (channel.guild?.id !== env.guildId) return;
  const ticket = store.byChannel(channel.id);
  if (ticket) store.deleted(ticket.id);
});
client.on(Events.Error, error => logError('Discord client error', error));

async function shutdown() {
  ready = false;
  await client.destroy();
  store.close();
  process.exit(0);
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
try { await client.login(env.token); }
catch (error) {
  logError('Login failed. Check DISCORD_TOKEN and enable Message Content Intent in the Developer Portal.', error);
  await client.destroy();
  store.close();
  process.exitCode = 1;
}

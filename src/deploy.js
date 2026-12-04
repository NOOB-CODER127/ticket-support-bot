import { REST, Routes } from 'discord.js';
import { commands } from './commands.js';
import { readEnv } from './env.js';
import { logError } from './errors.js';

let env;
try { env = readEnv(); } catch (error) { console.error(error.message); process.exit(1); }
try {
  await new REST({ version: '10' }).setToken(env.token)
    .put(Routes.applicationGuildCommands(env.clientId, env.guildId), { body: commands.map(c => c.toJSON()) });
  console.log('Registered /setup, /panel, /event, and /ticket in the configured server.');
} catch (error) {
  logError('Command registration failed. Check the application ID, server ID, token, and bot installation.', error);
  process.exitCode = 1;
}

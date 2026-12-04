import { resolve } from 'node:path';

export function readEnv(env = process.env) {
  if (!env.DISCORD_TOKEN?.trim()) throw new Error('Set DISCORD_TOKEN in .env.');
  for (const key of ['DISCORD_CLIENT_ID', 'DISCORD_GUILD_ID']) {
    if (!/^\d{17,20}$/.test(env[key] ?? '')) throw new Error(`Set a valid ${key} in .env.`);
  }
  return {
    token: env.DISCORD_TOKEN.trim(),
    clientId: env.DISCORD_CLIENT_ID,
    guildId: env.DISCORD_GUILD_ID,
    dataDir: resolve(env.DATA_DIR || './data'),
  };
}

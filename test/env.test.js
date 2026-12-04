import test from 'node:test';
import assert from 'node:assert/strict';
import { readEnv } from '../src/env.js';

test('missing secrets and malformed IDs produce actionable errors without leaking tokens', () => {
  assert.throws(() => readEnv({}), /DISCORD_TOKEN/);
  assert.throws(() => readEnv({ DISCORD_TOKEN: 'sensitive-token' }), error =>
    error.message.includes('DISCORD_CLIENT_ID') && !error.message.includes('sensitive-token'));
  assert.throws(() => readEnv({ DISCORD_TOKEN: 'token', DISCORD_CLIENT_ID: '123456789012345678', DISCORD_GUILD_ID: 'wrong' }), /DISCORD_GUILD_ID/);
  const env = readEnv({ DISCORD_TOKEN: ' token ', DISCORD_CLIENT_ID: '123456789012345678', DISCORD_GUILD_ID: '234567890123456789' });
  assert.equal(env.token, 'token');
});

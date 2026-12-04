import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { UserError } from './errors.js';

export class Store {
  constructor(path) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS settings (guild_id TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL, owner_id TEXT NOT NULL, support_role_id TEXT NOT NULL,
        category TEXT NOT NULL, subject TEXT NOT NULL, details TEXT NOT NULL, team TEXT NOT NULL,
        channel_id TEXT UNIQUE, control_id TEXT, claimed_by TEXT,
        status TEXT NOT NULL CHECK (status IN ('creating','open','closed','deleted')),
        pending_state TEXT, close_reason TEXT, closed_by TEXT,
        created_at INTEGER NOT NULL, closed_at INTEGER
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_active_ticket ON tickets(guild_id, owner_id)
        WHERE status IN ('creating','open') OR pending_state='open';
    `);
  }

  close() { this.db.close(); }
  config(guildId) {
    const row = this.db.prepare('SELECT value FROM settings WHERE guild_id=?').get(guildId);
    return row ? JSON.parse(row.value) : null;
  }
  saveConfig(guildId, config) {
    this.db.prepare('INSERT INTO settings VALUES (?,?) ON CONFLICT(guild_id) DO UPDATE SET value=excluded.value')
      .run(guildId, JSON.stringify(config));
  }
  get(id) { return this.db.prepare('SELECT * FROM tickets WHERE id=?').get(id); }
  byChannel(channelId) { return this.db.prepare('SELECT * FROM tickets WHERE channel_id=?').get(channelId); }
  active(guildId, ownerId) {
    return this.db.prepare("SELECT * FROM tickets WHERE guild_id=? AND owner_id=? AND (status IN ('creating','open') OR pending_state='open')")
      .get(guildId, ownerId);
  }
  all(guildId) { return this.db.prepare("SELECT * FROM tickets WHERE guild_id=? AND status!='deleted'").all(guildId); }

  reserve({ guildId, ownerId, supportRoleId, category, subject, details, team }, now = Date.now()) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const active = this.active(guildId, ownerId);
      if (active) throw new UserError(active.channel_id
        ? `You already have an open ticket: <#${active.channel_id}>.`
        : 'Your ticket is being created. Please wait a moment.');
      const last = this.db.prepare('SELECT MAX(created_at) AS time FROM tickets WHERE guild_id=? AND owner_id=?').get(guildId, ownerId);
      if (last.time && now - last.time < 60_000) throw new UserError('Please wait one minute between opening tickets.');
      const { lastInsertRowid } = this.db.prepare(`INSERT INTO tickets
        (guild_id,owner_id,support_role_id,category,subject,details,team,status,created_at)
        VALUES (?,?,?,?,?,?,?,'creating',?)`).run(guildId, ownerId, supportRoleId, category, subject, details, team, now);
      this.db.exec('COMMIT');
      return this.get(Number(lastInsertRowid));
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  attach(id, channelId) {
    this.db.prepare("UPDATE tickets SET channel_id=?,status='open' WHERE id=?").run(channelId, id);
    return this.get(id);
  }
  abandon(id) { this.db.prepare("DELETE FROM tickets WHERE id=? AND status='creating'").run(id); }
  control(id, messageId) { this.db.prepare('UPDATE tickets SET control_id=? WHERE id=?').run(messageId, id); }
  deleted(id) { this.db.prepare("UPDATE tickets SET status='deleted',pending_state=NULL WHERE id=?").run(id); }
  claim(id, userId) {
    return this.db.prepare("UPDATE tickets SET claimed_by=? WHERE id=? AND status='open' AND claimed_by IS NULL AND pending_state IS NULL")
      .run(userId, id).changes === 1;
  }
  release(id) { this.db.prepare('UPDATE tickets SET claimed_by=NULL WHERE id=?').run(id); }
  beginTransition(id, state, actorId, reason) {
    if (state === 'open') {
      const ticket = this.get(id);
      const active = this.active(ticket.guild_id, ticket.owner_id);
      if (active && active.id !== id) throw new UserError('This participant already has another open ticket. Close it before reopening this one.');
    }
    this.db.prepare('UPDATE tickets SET pending_state=?,closed_by=?,close_reason=? WHERE id=?')
      .run(state, state === 'closed' ? actorId : null, state === 'closed' ? reason : null, id);
    return this.get(id);
  }
  finishTransition(id, state) {
    this.db.prepare('UPDATE tickets SET status=?,pending_state=NULL,closed_at=? WHERE id=?')
      .run(state, state === 'closed' ? Date.now() : null, id);
    return this.get(id);
  }
}

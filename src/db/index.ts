import { drizzle } from "drizzle-orm/bun-sqlite";
import { Database } from "bun:sqlite";
import path from "path";
import * as schema from "./schema";

const dbPath = path.join(import.meta.dir, "../../data.db");
const sqlite = new Database(dbPath);
sqlite.run("PRAGMA journal_mode = WAL");

export const db = drizzle(sqlite, { schema });

export function initializeDatabase() {
  sqlite.run(`
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL UNIQUE,
      nickname TEXT NOT NULL,
      profile_path TEXT NOT NULL,
      is_active INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS action_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT,
      timestamp INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scraped_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id TEXT NOT NULL UNIQUE,
      account_id TEXT NOT NULL,
      username TEXT NOT NULL,
      display_name TEXT NOT NULL,
      content TEXT NOT NULL,
      posted_at INTEGER NOT NULL,
      scraped_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reply_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL,
      post_id TEXT NOT NULL,
      post_username TEXT NOT NULL,
      post_content TEXT NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      error TEXT,
      created_at INTEGER NOT NULL,
      sent_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_action_logs_account ON action_logs(account_id);
    CREATE INDEX IF NOT EXISTS idx_scraped_posts_account ON scraped_posts(account_id);
    CREATE INDEX IF NOT EXISTS idx_reply_queue_account ON reply_queue(account_id);
  `);

  // Seed default settings
  sqlite.run(`
    INSERT OR IGNORE INTO settings (key, value) VALUES
      ('typing_delay_ms', '60'),
      ('action_cooldown_s', '75'),
      ('posts_per_fetch', '20');
  `);

  // Migrate: add persona column if not exists (safe to run multiple times)
  try { sqlite.run(`ALTER TABLE accounts ADD COLUMN persona TEXT`); } catch { /* already exists */ }
  try { sqlite.run(`ALTER TABLE scraped_posts ADD COLUMN is_verified INTEGER DEFAULT 0`); } catch { /* already exists */ }

  console.log("✓ Database ready at", dbPath);
}

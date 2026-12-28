import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * Schema changes, applied in order. Each runs once; PRAGMA user_version records
 * how many have run. Only ever append — never edit an entry that has shipped.
 */
const MIGRATIONS: string[] = [
  // 1: action queue + undo log (Phase 2)
  `CREATE TABLE actions (
     id          INTEGER PRIMARY KEY AUTOINCREMENT,
     kind        TEXT    NOT NULL,
     provider    TEXT    NOT NULL,
     account     TEXT    NOT NULL,
     mails       TEXT    NOT NULL,
     status      TEXT    NOT NULL,
     undo_of     INTEGER REFERENCES actions(id),
     undone_by   INTEGER REFERENCES actions(id),
     attempts    INTEGER NOT NULL DEFAULT 0,
     last_error  TEXT,
     dismissed   INTEGER NOT NULL DEFAULT 0,
     created_at  INTEGER NOT NULL,
     settled_at  INTEGER
   );
   CREATE INDEX actions_open ON actions (status) WHERE status IN ('pending', 'failed');`,

  // 2: unread mail cache (offline list, instant start) + the user's sender rules (Phase 3)
  `CREATE TABLE mail_cache (
     provider      TEXT    NOT NULL,
     account       TEXT    NOT NULL,
     id            TEXT    NOT NULL,
     from_name     TEXT    NOT NULL,
     from_address  TEXT    NOT NULL,
     subject       TEXT    NOT NULL,
     snippet       TEXT    NOT NULL,
     received_at   INTEGER NOT NULL,
     category      TEXT    NOT NULL,
     fetched_at    INTEGER NOT NULL,
     PRIMARY KEY (provider, account, id)
   );
   CREATE TABLE sender_rules (
     match       TEXT    PRIMARY KEY,
     category    TEXT    NOT NULL,
     created_at  INTEGER NOT NULL
   );`,

  // 3: one-line summaries written by the on-device model (Phase 3b)
  `CREATE TABLE summaries (
     provider    TEXT    NOT NULL,
     account     TEXT    NOT NULL,
     id          TEXT    NOT NULL,
     summary     TEXT    NOT NULL,
     model       TEXT    NOT NULL,
     created_at  INTEGER NOT NULL,
     PRIMARY KEY (provider, account, id)
   );`,

  // 4: deadlines found in mails; due_at is NULL for a mail checked and found to have none
  `CREATE TABLE deadlines (
     provider    TEXT    NOT NULL,
     account     TEXT    NOT NULL,
     id          TEXT    NOT NULL,
     due_at      INTEGER,
     has_time    INTEGER NOT NULL DEFAULT 0,
     checked_at  INTEGER NOT NULL,
     PRIMARY KEY (provider, account, id)
   );`,
];

async function open(): Promise<SQLiteDatabase> {
  const db = await openDatabaseAsync('heymail.db');
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  for (let version = row?.user_version ?? 0; version < MIGRATIONS.length; version++) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[version]);
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
  }
  return db;
}

let database: Promise<SQLiteDatabase> | null = null;

/** The app's on-device database (mail never leaves the phone). Opened on first use. */
export function getDatabase(): Promise<SQLiteDatabase> {
  database ??= open().catch((error: unknown) => {
    database = null; // let the next call try again
    throw error;
  });
  return database;
}

import { getDatabase } from '../db/database';
import type { ActionKind, MailSummary, ProviderId } from '../mail/types';
import type { ActionPatch, ActionRecord, ActionStatus, ActionStore, NewActionRecord } from './types';

type Row = {
  id: number;
  kind: string;
  provider: string;
  account: string;
  mails: string;
  status: string;
  undo_of: number | null;
  undone_by: number | null;
  attempts: number;
  last_error: string | null;
  dismissed: number;
  created_at: number;
  settled_at: number | null;
};

const COLUMN: Record<keyof NewActionRecord, keyof Row> = {
  kind: 'kind',
  provider: 'provider',
  account: 'account',
  mails: 'mails',
  status: 'status',
  undoOf: 'undo_of',
  undoneBy: 'undone_by',
  attempts: 'attempts',
  lastError: 'last_error',
  dismissed: 'dismissed',
  createdAt: 'created_at',
  settledAt: 'settled_at',
};

function toRecord(row: Row): ActionRecord {
  return {
    id: row.id,
    kind: row.kind as ActionKind,
    provider: row.provider as ProviderId,
    account: row.account,
    mails: JSON.parse(row.mails) as MailSummary[],
    status: row.status as ActionStatus,
    undoOf: row.undo_of,
    undoneBy: row.undone_by,
    attempts: row.attempts,
    lastError: row.last_error,
    dismissed: row.dismissed === 1,
    createdAt: row.created_at,
    settledAt: row.settled_at,
  };
}

function toColumnValue(key: keyof NewActionRecord, value: unknown): string | number | null {
  if (key === 'mails') return JSON.stringify(value);
  if (key === 'dismissed') return value ? 1 : 0;
  return value as string | number | null;
}

export const sqliteActionStore: ActionStore = {
  async loadOpen() {
    const db = await getDatabase();
    const rows = await db.getAllAsync<Row>(
      `SELECT * FROM actions
       WHERE status = 'pending' OR (status = 'failed' AND dismissed = 0)
       ORDER BY id`,
    );
    return rows.map(toRecord);
  },

  async loadDoneSince(time) {
    const db = await getDatabase();
    const rows = await db.getAllAsync<Row>(
      `SELECT * FROM actions WHERE status = 'done' AND settled_at >= ? ORDER BY id`,
      time,
    );
    return rows.map(toRecord);
  },

  async get(id) {
    const db = await getDatabase();
    const row = await db.getFirstAsync<Row>('SELECT * FROM actions WHERE id = ?', id);
    return row ? toRecord(row) : null;
  },

  async insert(record) {
    const db = await getDatabase();
    const keys = Object.keys(COLUMN) as (keyof NewActionRecord)[];
    const result = await db.runAsync(
      `INSERT INTO actions (${keys.map((k) => COLUMN[k]).join(', ')})
       VALUES (${keys.map(() => '?').join(', ')})`,
      keys.map((k) => toColumnValue(k, record[k])),
    );
    return result.lastInsertRowId;
  },

  async update(id, patch: ActionPatch) {
    const keys = Object.keys(patch) as (keyof NewActionRecord)[];
    if (keys.length === 0) return;
    const db = await getDatabase();
    await db.runAsync(
      `UPDATE actions SET ${keys.map((k) => `${COLUMN[k]} = ?`).join(', ')} WHERE id = ?`,
      [...keys.map((k) => toColumnValue(k, patch[k])), id],
    );
  },
};

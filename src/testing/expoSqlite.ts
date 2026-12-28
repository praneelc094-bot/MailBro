/**
 * Stands in for expo-sqlite in tests, running the app's real SQL on Node's own
 * SQLite. Covers only the calls the app makes.
 */
type Value = string | number | null;
type Statement = {
  all(...params: Value[]): unknown[];
  get(...params: Value[]): unknown;
  run(...params: Value[]): { lastInsertRowid: number | bigint; changes: number | bigint };
};
type NodeDatabase = { exec(sql: string): void; prepare(sql: string): Statement };
declare const process: {
  getBuiltinModule(name: 'node:sqlite'): { DatabaseSync: new (path: string) => NodeDatabase };
};

const flat = (params: (Value | Value[])[]): Value[] => params.flat();

export async function openDatabaseAsync() {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(':memory:');
  return {
    execAsync: async (sql: string) => db.exec(sql),
    runAsync: async (sql: string, ...params: (Value | Value[])[]) => {
      const { lastInsertRowid, changes } = db.prepare(sql).run(...flat(params));
      return { lastInsertRowId: Number(lastInsertRowid), changes: Number(changes) };
    },
    getAllAsync: async (sql: string, ...params: (Value | Value[])[]) => db.prepare(sql).all(...flat(params)),
    getFirstAsync: async (sql: string, ...params: (Value | Value[])[]) =>
      db.prepare(sql).get(...flat(params)) ?? null,
    withTransactionAsync: async (task: () => Promise<void>) => {
      db.exec('BEGIN');
      try {
        await task();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

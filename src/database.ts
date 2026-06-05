import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import fs from 'fs';
import path from 'path';

const DB_PATH = path.join(__dirname, '..', 'data', 'medical.db');

let db: SqlJsDatabase;
let inTransaction = false;

export async function initDatabase(): Promise<void> {
  const SQL = await initSqlJs();

  const dataDir = path.join(__dirname, '..', 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  db.run('PRAGMA foreign_keys = ON');
}

export function getDatabase(): SqlJsDatabase {
  if (!db) {
    throw new Error('数据库未初始化，请先调用 initDatabase()');
  }
  return db;
}

export function saveDatabase(): void {
  if (db && !inTransaction) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
  }
}

export function forceSaveDatabase(): void {
  if (db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
  }
}

export function closeDatabase(): void {
  if (db) {
    forceSaveDatabase();
    db.close();
  }
}

export function runQuery(sql: string, params?: any[]): any {
  const database = getDatabase();
  try {
    const stmt = database.prepare(sql);
    if (params && params.length > 0) {
      stmt.bind(params);
    }

    const results: any[] = [];
    if (sql.trim().toUpperCase().startsWith('SELECT')) {
      while (stmt.step()) {
        results.push(stmt.getAsObject());
      }
    } else {
      stmt.step();
    }
    stmt.free();

    saveDatabase();
    return results;
  } catch (error) {
    throw error;
  }
}

export function runExec(sql: string): void {
  const database = getDatabase();
  try {
    database.exec(sql);
    saveDatabase();
  } catch (error) {
    throw error;
  }
}

export function runRun(sql: string, params?: any[]): { lastInsertRowid: number; changes: number } {
  const database = getDatabase();
  try {
    database.run(sql, params);
    saveDatabase();
    return { lastInsertRowid: 0, changes: 1 };
  } catch (error) {
    throw error;
  }
}

export function runGet(sql: string, params?: any[]): any {
  const results = runQuery(sql, params);
  return results.length > 0 ? results[0] : undefined;
}

export function runAll(sql: string, params?: any[]): any[] {
  return runQuery(sql, params);
}

export function runTransaction(fn: () => void): void {
  const database = getDatabase();
  const wasInTransaction = inTransaction;
  inTransaction = true;
  try {
    database.run('BEGIN TRANSACTION');
    fn();
    database.run('COMMIT');
    inTransaction = wasInTransaction;
    forceSaveDatabase();
  } catch (error) {
    try {
      database.run('ROLLBACK');
    } catch (rollbackErr) {
      console.warn('ROLLBACK 警告: 事务可能已自动回滚:', (rollbackErr as Error).message);
    }
    inTransaction = wasInTransaction;
    throw error;
  }
}

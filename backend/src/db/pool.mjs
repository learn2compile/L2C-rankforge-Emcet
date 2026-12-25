import pg from 'pg';
import { config } from '../config.mjs';

const { Pool } = pg;
export const pool = new Pool({
  connectionString: config.databaseUrl || undefined,
  ssl: config.databaseSsl ? { rejectUnauthorized: true } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  // A runaway query or a transaction left open must not hold connections forever. Override with DB_STATEMENT_TIMEOUT_MS (0 turns it off, for one-off scripts).
  statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS ?? 15_000),
  idle_in_transaction_session_timeout: 30_000,
});
pool.on('error', (error) => console.error(JSON.stringify({ level: 'error', event: 'database_pool_error', message: error.message })));

import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";

import { PrismaClient } from "./generated/client.js";

export interface DatabaseClientOptions {
  databaseUrl: string;
  maxConnections?: number;
  statementTimeoutMs?: number;
  idleInTransactionSessionTimeoutMs?: number;
  ssl?: pg.PoolConfig["ssl"];
}

function parseDatabaseUrl(value: string): URL {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new TypeError("DATABASE_URL must be a valid PostgreSQL URL.");
  }

  if (!["postgresql:", "postgres:"].includes(url.protocol) || !url.hostname) {
    throw new TypeError("DATABASE_URL must use the postgresql:// protocol and include a host.");
  }

  return url;
}

function assertTimeout(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 250 || value > 120_000) {
    throw new RangeError(`${name} must be an integer between 250 and 120000 milliseconds.`);
  }
  return value;
}

type PrismaPgAdapter = Awaited<ReturnType<PrismaPg["connect"]>>;
type PrismaPgTransaction = Awaited<ReturnType<PrismaPgAdapter["startTransaction"]>>;

/**
 * Serializes all wire operations on a single pinned PostgreSQL transaction client.
 * Prisma 7's query compiler can dispatch parallel sub-queries for nested relations
 * (`include`/`select`) on the same `pg.Client` inside `$transaction`, triggering
 * `pg@9.0`'s concurrent `client.query()` deprecation warning. Chaining operations
 * per transaction preserves strict FIFO order on the single connection without
 * affecting pool concurrency outside transactions.
 */
function serializeTransaction(tx: PrismaPgTransaction): PrismaPgTransaction {
  let tail: Promise<void> = Promise.resolve();
  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const next = tail.then(operation, operation);
    tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const wrapped: PrismaPgTransaction = {
    provider: tx.provider,
    adapterName: tx.adapterName,
    options: tx.options,
    queryRaw: (query) => enqueue(() => tx.queryRaw(query)),
    executeRaw: (query) => enqueue(() => tx.executeRaw(query)),
    commit: () => enqueue(() => tx.commit()),
    rollback: () => enqueue(() => tx.rollback()),
  };

  if (tx.createSavepoint) {
    const createSavepoint = tx.createSavepoint.bind(tx);
    wrapped.createSavepoint = (name) => enqueue(() => createSavepoint(name));
  }
  if (tx.rollbackToSavepoint) {
    const rollbackToSavepoint = tx.rollbackToSavepoint.bind(tx);
    wrapped.rollbackToSavepoint = (name) => enqueue(() => rollbackToSavepoint(name));
  }
  if (tx.releaseSavepoint) {
    const releaseSavepoint = tx.releaseSavepoint.bind(tx);
    wrapped.releaseSavepoint = (name) => enqueue(() => releaseSavepoint(name));
  }

  return wrapped;
}

class SerializedTransactionPrismaPg extends PrismaPg {
  override async connect(): Promise<PrismaPgAdapter> {
    const adapter = await super.connect();
    const startTransaction = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = async (isolationLevel) =>
      serializeTransaction(await startTransaction(isolationLevel));
    return adapter;
  }
}

export function createDatabaseClient(options: DatabaseClientOptions): PrismaClient {
  const databaseUrl = parseDatabaseUrl(options.databaseUrl);
  const maxConnections = options.maxConnections ?? 10;
  const statementTimeoutMs = assertTimeout(
    options.statementTimeoutMs ?? 15_000,
    "statementTimeoutMs",
  );
  const idleInTransactionSessionTimeoutMs = assertTimeout(
    options.idleInTransactionSessionTimeoutMs ?? 15_000,
    "idleInTransactionSessionTimeoutMs",
  );

  if (!Number.isInteger(maxConnections) || maxConnections < 1 || maxConnections > 50) {
    throw new RangeError("maxConnections must be an integer between 1 and 50.");
  }

  const pool = new pg.Pool({
    connectionString: databaseUrl.toString(),
    max: maxConnections,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: statementTimeoutMs,
    idle_in_transaction_session_timeout: idleInTransactionSessionTimeoutMs,
    application_name: "backend",
    ...(options.ssl === undefined ? {} : { ssl: options.ssl }),
  });
  const adapter = new SerializedTransactionPrismaPg(pool, { disposeExternalPool: true });

  return new PrismaClient({ adapter });
}

// Connections to the local Postgres as the superuser (setup, seeding, test assertions).
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { HOST, PG_DATABASE, PG_SUPERUSER, ports } from "./config.js";

const connection = () => ({ host: HOST, port: ports.postgres, user: PG_SUPERUSER, database: PG_DATABASE });

export async function connect() {
  const client = new pg.Client(connection());
  await client.connect();
  return client;
}

export const pool = (max = 4) => new pg.Pool({ ...connection(), max });

/** Runs a client callback and always closes the connection. */
export async function withClient(fn) {
  const client = await connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/**
 * Runs a .sql file as one simple-protocol query: all statements in one implicit transaction, like a
 * migration. Throws with the file name and the Postgres position on failure.
 */
export async function applySqlFile(client, file) {
  const sql = fs.readFileSync(file, "utf8");
  try {
    await client.query(sql);
  } catch (error) {
    const where = error.position ? ` (line ${sql.slice(0, Number(error.position)).split("\n").length})` : "";
    throw new Error(`${path.basename(file)}${where}: ${error.message}`, { cause: error });
  }
}

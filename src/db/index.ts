import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";

const globalForDb = globalThis as unknown as {
  __papertrailPgPool?: Pool;
};

function createPool(): Pool {
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) {
    throw new Error("DATABASE_URL is not configured.");
  }
  const connectionString = rawUrl.replace(
    "sslmode=require",
    "sslmode=verify-full",
  );
  const pool = new Pool({
    connectionString,
    max: 10,
  });
  pool.on("error", (error: Error) => {
    console.error("[pg pool error]", error);
  });
  return pool;
}

export const pool = globalForDb.__papertrailPgPool ?? createPool();
if (process.env.NODE_ENV !== "production") {
  globalForDb.__papertrailPgPool = pool;
}

export const db = drizzle(pool, { schema });

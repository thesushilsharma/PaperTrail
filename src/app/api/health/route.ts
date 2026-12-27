import { sql } from "drizzle-orm";
import { db } from "@/db";

export async function GET() {
  try {
    const result = await db.execute(
      sql`select current_database() as database, now()::text as server_time`,
    );
    const row = result.rows[0] as
      | { database?: string; server_time?: string }
      | undefined;

    return Response.json(
      {
        ok: true,
        services: {
          postgres: "connected",
          auth: Boolean(process.env.NEON_AUTH_BASE_URL),
          objectStorage: Boolean(
            process.env.AWS_ENDPOINT_URL_S3 && process.env.AWS_ACCESS_KEY_ID,
          ),
          realtime: Boolean(
            process.env.NEON_REALTIME_URL && process.env.NEON_REALTIME_SECRET,
          ),
        },
        database: row?.database ?? null,
        serverTime: row?.server_time ?? null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Health check failed",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

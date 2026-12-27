import "server-only";
import { createRealtime } from "@neon/realtime/server";
import { drizzleAdapter } from "@neon/realtime-drizzle";
import { and, desc, eq, getTableColumns } from "drizzle-orm";
import { db } from "@/db";
import { auditEvents, envelopeSigners, envelopes } from "@/db/schema";

function getDbNameFromUrl(): string {
  const raw = process.env.DATABASE_URL ?? "";
  try {
    const parsed = new URL(raw);
    const name = parsed.pathname.replace(/^\//, "");
    return name || "neondb";
  } catch {
    return "neondb";
  }
}

const secret = process.env.NEON_REALTIME_SECRET;
if (!secret) {
  throw new Error("NEON_REALTIME_SECRET is not configured.");
}

export const realtime = createRealtime({
  secret,
  db: getDbNameFromUrl(),
  adapter: drizzleAdapter(),
});

/**
 * Owner-scoped live query for the dashboard envelope list.
 * Keys match Postgres column names (snake_case) for @neon/realtime-drizzle.
 */
export function ownerEnvelopesQuery(userId: string) {
  return db
    .select(getTableColumns(envelopes))
    .from(envelopes)
    .where(eq(envelopes.owner_id, userId))
    .orderBy(desc(envelopes.updated_at))
    .limit(100);
}

/**
 * Owner-scoped live query for signers on a specific envelope.
 * Joins through envelopes so ownership stays enforced live.
 */
export function ownerSignersQuery(userId: string, envelopeId: string) {
  return db
    .select({
      id: envelopeSigners.id,
      envelope_id: envelopeSigners.envelope_id,
      name: envelopeSigners.name,
      email: envelopeSigners.email,
      role: envelopeSigners.role,
      status: envelopeSigners.status,
      expires_at: envelopeSigners.expires_at,
      viewed_at: envelopeSigners.viewed_at,
      signed_at: envelopeSigners.signed_at,
      created_at: envelopeSigners.created_at,
    })
    .from(envelopeSigners)
    .innerJoin(envelopes, eq(envelopes.id, envelopeSigners.envelope_id))
    .where(
      and(
        eq(envelopes.owner_id, userId),
        eq(envelopeSigners.envelope_id, envelopeId),
      ),
    )
    .orderBy(envelopeSigners.created_at);
}

/**
 * Owner-scoped live query for immutable audit trail events on an envelope.
 */
export function ownerAuditQuery(userId: string, envelopeId: string) {
  return db
    .select(getTableColumns(auditEvents))
    .from(auditEvents)
    .innerJoin(envelopes, eq(envelopes.id, auditEvents.envelope_id))
    .where(
      and(
        eq(envelopes.owner_id, userId),
        eq(auditEvents.envelope_id, envelopeId),
      ),
    )
    .orderBy(desc(auditEvents.created_at))
    .limit(200);
}

import "server-only";
import { createHash } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  type WorkspaceAuditAction,
  type WorkspaceAuditCategory,
  type WorkspaceAuditEventRow,
  workspaceAuditEvents,
} from "@/db/schema";
import { canonicalJson, GENESIS_HASH } from "@/lib/crypto-seal";
import { getRequestClientInfo } from "@/lib/server-crypto";

export const SYSTEM_AUDIT_OWNER = "__system__";

export function computeWorkspaceAuditHash(params: {
  prevHash: string;
  sequenceNumber: number;
  ownerId: string;
  category: WorkspaceAuditCategory;
  resourceType: string;
  resourceId: string | null;
  resourceTitle: string | null;
  action: WorkspaceAuditAction;
  outcome: string | null;
  actorId: string | null;
  actorName: string;
  actorEmail: string;
  sha256Before: string | null;
  sha256After: string | null;
  ipAddress: string | null;
  createdAtIso: string;
  metadata: Record<string, unknown> | null;
}): string {
  const payload = canonicalJson({
    action: params.action,
    actorEmail: params.actorEmail,
    actorId: params.actorId,
    actorName: params.actorName,
    category: params.category,
    createdAtIso: params.createdAtIso,
    ipAddress: params.ipAddress,
    metadata: params.metadata ?? null,
    outcome: params.outcome,
    ownerId: params.ownerId,
    prevHash: params.prevHash,
    resourceId: params.resourceId,
    resourceTitle: params.resourceTitle,
    resourceType: params.resourceType,
    sequenceNumber: params.sequenceNumber,
    sha256After: params.sha256After,
    sha256Before: params.sha256Before,
  });
  return createHash("sha256").update(payload).digest("hex");
}

export interface LogWorkspaceAuditInput {
  ownerId: string;
  category: WorkspaceAuditCategory;
  resourceType: "envelope" | "doc" | "signing_link" | "verify";
  resourceId?: string | null;
  resourceTitle?: string | null;
  action: WorkspaceAuditAction;
  outcome?: string | null;
  actorId?: string | null;
  actorName: string;
  actorEmail?: string;
  sha256Before?: string | null;
  sha256After?: string | null;
  request?: Request;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

export async function logWorkspaceAudit(
  input: LogWorkspaceAuditInput,
): Promise<WorkspaceAuditEventRow> {
  const reqInfo = input.request ? getRequestClientInfo(input.request) : null;
  const ipAddress = input.ipAddress ?? reqInfo?.ipAddress ?? null;
  const userAgent = input.userAgent ?? reqInfo?.userAgent ?? null;

  const [last] = await db
    .select({
      sequence_number: workspaceAuditEvents.sequence_number,
      entry_hash: workspaceAuditEvents.entry_hash,
    })
    .from(workspaceAuditEvents)
    .where(eq(workspaceAuditEvents.owner_id, input.ownerId))
    .orderBy(
      desc(workspaceAuditEvents.sequence_number),
      desc(workspaceAuditEvents.created_at),
    )
    .limit(1);

  const sequenceNumber = (last?.sequence_number ?? 0) + 1;
  const prevHash = last?.entry_hash ?? GENESIS_HASH;
  const createdAt = new Date();
  const actorEmail = input.actorEmail ?? "";

  const entryHash = computeWorkspaceAuditHash({
    prevHash,
    sequenceNumber,
    ownerId: input.ownerId,
    category: input.category,
    resourceType: input.resourceType,
    resourceId: input.resourceId ?? null,
    resourceTitle: input.resourceTitle ?? null,
    action: input.action,
    outcome: input.outcome ?? null,
    actorId: input.actorId ?? null,
    actorName: input.actorName,
    actorEmail,
    sha256Before: input.sha256Before ?? null,
    sha256After: input.sha256After ?? null,
    ipAddress,
    createdAtIso: createdAt.toISOString(),
    metadata: input.metadata ?? null,
  });

  const [inserted] = await db
    .insert(workspaceAuditEvents)
    .values({
      owner_id: input.ownerId,
      category: input.category,
      resource_type: input.resourceType,
      resource_id: input.resourceId ?? null,
      resource_title: input.resourceTitle ?? null,
      action: input.action,
      outcome: input.outcome ?? null,
      actor_id: input.actorId ?? null,
      actor_name: input.actorName,
      actor_email: actorEmail,
      sha256_before: input.sha256Before ?? null,
      sha256_after: input.sha256After ?? null,
      ip_address: ipAddress,
      user_agent: userAgent,
      metadata: input.metadata ?? null,
      sequence_number: sequenceNumber,
      prev_hash: prevHash,
      entry_hash: entryHash,
      created_at: createdAt,
    })
    .returning();

  return inserted;
}

/**
 * Best-effort audit logger for telemetry, read/open events, and denied probes
 * so audit logging failures never mask the real HTTP response.
 */
export async function safeLogWorkspaceAudit(
  input: LogWorkspaceAuditInput,
): Promise<void> {
  try {
    await logWorkspaceAudit(input);
  } catch (err) {
    console.error("[workspace-audit error]", err);
  }
}

export interface WorkspaceChainVerification {
  valid: boolean;
  checkedCount: number;
  tipHash: string | null;
  brokenAtSequence: number | null;
}

/**
 * Verifies the owner's SHA-256 chain over a full ordered set of workspace events.
 */
export function verifyWorkspaceAuditChain(
  events: WorkspaceAuditEventRow[],
): WorkspaceChainVerification {
  if (events.length === 0) {
    return {
      valid: true,
      checkedCount: 0,
      tipHash: null,
      brokenAtSequence: null,
    };
  }

  const ordered = [...events].sort(
    (a, b) =>
      a.sequence_number - b.sequence_number ||
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );

  let expectedPrev = GENESIS_HASH;
  for (let i = 0; i < ordered.length; i += 1) {
    const ev = ordered[i];
    if (i > 0 && ev.prev_hash !== expectedPrev) {
      return {
        valid: false,
        checkedCount: i,
        tipHash: expectedPrev,
        brokenAtSequence: ev.sequence_number,
      };
    }

    const recomputed = computeWorkspaceAuditHash({
      prevHash: ev.prev_hash,
      sequenceNumber: ev.sequence_number,
      ownerId: ev.owner_id,
      category: ev.category,
      resourceType: ev.resource_type,
      resourceId: ev.resource_id,
      resourceTitle: ev.resource_title,
      action: ev.action,
      outcome: ev.outcome,
      actorId: ev.actor_id,
      actorName: ev.actor_name,
      actorEmail: ev.actor_email,
      sha256Before: ev.sha256_before,
      sha256After: ev.sha256_after,
      ipAddress: ev.ip_address,
      createdAtIso: new Date(ev.created_at).toISOString(),
      metadata: ev.metadata ?? null,
    });

    if (recomputed !== ev.entry_hash) {
      return {
        valid: false,
        checkedCount: i,
        tipHash: expectedPrev,
        brokenAtSequence: ev.sequence_number,
      };
    }

    expectedPrev = ev.entry_hash;
  }

  return {
    valid: true,
    checkedCount: ordered.length,
    tipHash: expectedPrev,
    brokenAtSequence: null,
  };
}

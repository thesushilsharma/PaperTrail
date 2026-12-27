import "server-only";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign as edSign,
  verify as edVerify,
  type KeyObject,
} from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  type AuditAction,
  type AuditEventRow,
  auditEvents,
  envelopeSigners,
  envelopes,
  type SealManifest,
} from "@/db/schema";

export const GENESIS_HASH = "0".repeat(64);
export const SEAL_ALGORITHM = "Ed25519" as const;

/**
 * Validates that raw uploaded bytes start with the PDF magic header `%PDF-`.
 */
export function isValidPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  return (
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

/**
 * Deterministic JSON serialization with alphabetically sorted keys so
 * Ed25519 signatures and audit hashes remain byte-identical across runtimes.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

function getSigningKeys(): {
  keyId: string;
  privateKey: KeyObject;
  publicKey: KeyObject;
  publicKeySpkiB64: string;
} {
  const privB64 = process.env.PAPERTRAIL_SEAL_PRIVATE_KEY;
  const pubB64 = process.env.PAPERTRAIL_SEAL_PUBLIC_KEY;

  if (!privB64 || !pubB64) {
    throw new Error(
      "PAPERTRAIL_SEAL_PRIVATE_KEY and PAPERTRAIL_SEAL_PUBLIC_KEY must be configured.",
    );
  }

  const privateKey = createPrivateKey({
    key: Buffer.from(privB64, "base64"),
    format: "der",
    type: "pkcs8",
  });
  const publicKey = createPublicKey({
    key: Buffer.from(pubB64, "base64"),
    format: "der",
    type: "spki",
  });
  const keyId =
    process.env.PAPERTRAIL_SEAL_KEY_ID ||
    `pt-${createHash("sha256").update(pubB64).digest("hex").slice(0, 12)}`;

  return {
    keyId,
    privateKey,
    publicKey,
    publicKeySpkiB64: pubB64,
  };
}

export function getPublicKeyRegistryEntry() {
  const pubB64 = process.env.PAPERTRAIL_SEAL_PUBLIC_KEY;
  if (!pubB64) return null;
  const publicKey = createPublicKey({
    key: Buffer.from(pubB64, "base64"),
    format: "der",
    type: "spki",
  });
  const keyId =
    process.env.PAPERTRAIL_SEAL_KEY_ID ||
    `pt-${createHash("sha256").update(pubB64).digest("hex").slice(0, 12)}`;

  return {
    keyId,
    algorithm: SEAL_ALGORITHM,
    format: "spki-der-base64",
    publicKeyBase64: pubB64,
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
  };
}

export function computeAuditEntryHash(params: {
  prevHash: string;
  sequenceNumber: number;
  envelopeId: string;
  actorId: string | null;
  actorName: string;
  actorEmail: string;
  action: AuditAction;
  pdfSha256: string;
  ipAddress: string | null;
  createdAtIso: string;
  metadata: Record<string, unknown> | null;
}): string {
  const payload = canonicalJson({
    action: params.action,
    actorEmail: params.actorEmail,
    actorId: params.actorId,
    actorName: params.actorName,
    createdAtIso: params.createdAtIso,
    envelopeId: params.envelopeId,
    ipAddress: params.ipAddress,
    metadata: params.metadata ?? null,
    pdfSha256: params.pdfSha256,
    prevHash: params.prevHash,
    sequenceNumber: params.sequenceNumber,
  });
  return createHash("sha256").update(payload).digest("hex");
}

/**
 * Appends a tamper-evident hash-chained audit event linked to the previous
 * event for the same envelope.
 */
export async function appendAuditEvent(input: {
  envelopeId: string;
  actorId?: string | null;
  actorName: string;
  actorEmail: string;
  action: AuditAction;
  pdfSha256: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<AuditEventRow> {
  const [last] = await db
    .select({
      sequence_number: auditEvents.sequence_number,
      entry_hash: auditEvents.entry_hash,
    })
    .from(auditEvents)
    .where(eq(auditEvents.envelope_id, input.envelopeId))
    .orderBy(desc(auditEvents.sequence_number), desc(auditEvents.created_at))
    .limit(1);

  const sequenceNumber = (last?.sequence_number ?? 0) + 1;
  const prevHash = last?.entry_hash ?? GENESIS_HASH;
  const createdAt = new Date();
  const entryHash = computeAuditEntryHash({
    prevHash,
    sequenceNumber,
    envelopeId: input.envelopeId,
    actorId: input.actorId ?? null,
    actorName: input.actorName,
    actorEmail: input.actorEmail,
    action: input.action,
    pdfSha256: input.pdfSha256,
    ipAddress: input.ipAddress ?? null,
    createdAtIso: createdAt.toISOString(),
    metadata: input.metadata ?? null,
  });

  const [inserted] = await db
    .insert(auditEvents)
    .values({
      envelope_id: input.envelopeId,
      actor_id: input.actorId ?? null,
      actor_name: input.actorName,
      actor_email: input.actorEmail,
      action: input.action,
      pdf_sha256: input.pdfSha256,
      ip_address: input.ipAddress ?? null,
      user_agent: input.userAgent ?? null,
      metadata: input.metadata ?? null,
      sequence_number: sequenceNumber,
      prev_hash: prevHash,
      entry_hash: entryHash,
      created_at: createdAt,
    })
    .returning();

  return inserted;
}

export interface AuditChainVerification {
  valid: boolean;
  checkedCount: number;
  tipHash: string | null;
  legacyUnchainedCount: number;
  brokenAtSequence: number | null;
}

/**
 * Recomputes the entire SHA-256 chain from genesis to tip to detect any
 * modified, reordered, or deleted audit rows.
 */
export function verifyAuditChain(
  events: AuditEventRow[],
): AuditChainVerification {
  if (events.length === 0) {
    return {
      valid: true,
      checkedCount: 0,
      tipHash: null,
      legacyUnchainedCount: 0,
      brokenAtSequence: null,
    };
  }

  const ordered = [...events].sort(
    (a, b) =>
      a.sequence_number - b.sequence_number ||
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );

  // Separate any legacy rows created before hash chaining was enabled
  const chained = ordered.filter((ev) =>
    Boolean(ev.entry_hash && ev.prev_hash),
  );
  const legacyUnchainedCount = ordered.length - chained.length;

  if (chained.length === 0) {
    return {
      valid: true,
      checkedCount: 0,
      tipHash: null,
      legacyUnchainedCount,
      brokenAtSequence: null,
    };
  }

  let expectedPrev = GENESIS_HASH;
  for (let i = 0; i < chained.length; i += 1) {
    const ev = chained[i];
    if (i > 0 && ev.prev_hash !== expectedPrev) {
      return {
        valid: false,
        checkedCount: i,
        tipHash: expectedPrev,
        legacyUnchainedCount,
        brokenAtSequence: ev.sequence_number,
      };
    }

    const recomputed = computeAuditEntryHash({
      prevHash: ev.prev_hash ?? GENESIS_HASH,
      sequenceNumber: ev.sequence_number,
      envelopeId: ev.envelope_id,
      actorId: ev.actor_id,
      actorName: ev.actor_name,
      actorEmail: ev.actor_email,
      action: ev.action,
      pdfSha256: ev.pdf_sha256,
      ipAddress: ev.ip_address,
      createdAtIso: new Date(ev.created_at).toISOString(),
      metadata: ev.metadata ?? null,
    });

    if (recomputed !== ev.entry_hash) {
      return {
        valid: false,
        checkedCount: i,
        tipHash: expectedPrev,
        legacyUnchainedCount,
        brokenAtSequence: ev.sequence_number,
      };
    }

    expectedPrev = ev.entry_hash;
  }

  return {
    valid: true,
    checkedCount: chained.length,
    tipHash: expectedPrev,
    legacyUnchainedCount,
    brokenAtSequence: null,
  };
}

/**
 * Cryptographically seals an envelope with an Ed25519 digital signature over
 * its canonical manifest (document hashes + signers + audit chain tip).
 */
export async function sealEnvelopeWithEd25519(envelopeId: string): Promise<{
  keyId: string;
  algorithm: "Ed25519";
  signature: string;
  manifest: SealManifest;
  sealedAt: Date;
}> {
  const [envelope] = await db
    .select()
    .from(envelopes)
    .where(eq(envelopes.id, envelopeId))
    .limit(1);

  if (!envelope) {
    throw new Error("Envelope not found for sealing.");
  }

  const [signers, events] = await Promise.all([
    db
      .select({
        name: envelopeSigners.name,
        email: envelopeSigners.email,
        role: envelopeSigners.role,
        status: envelopeSigners.status,
        signed_at: envelopeSigners.signed_at,
      })
      .from(envelopeSigners)
      .where(eq(envelopeSigners.envelope_id, envelopeId))
      .orderBy(asc(envelopeSigners.created_at)),
    db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.envelope_id, envelopeId))
      .orderBy(asc(auditEvents.sequence_number), asc(auditEvents.created_at)),
  ]);

  const chainCheck = verifyAuditChain(events);
  const { keyId, privateKey, publicKeySpkiB64 } = getSigningKeys();
  const sealedAt = new Date();

  const manifest: SealManifest = {
    version: "papertrail.seal/v1",
    algorithm: SEAL_ALGORITHM,
    keyId,
    envelopeId: envelope.id,
    title: envelope.title,
    originalSha256: envelope.original_sha256,
    signedSha256: envelope.signed_sha256,
    auditChainTipHash: chainCheck.tipHash ?? GENESIS_HASH,
    auditEventCount: events.length,
    sealedAt: sealedAt.toISOString(),
    signers: signers.map((s) => ({
      name: s.name,
      email: s.email,
      role: s.role,
      status: s.status,
      signedAt: s.signed_at ? new Date(s.signed_at).toISOString() : null,
    })),
  };

  const payload = Buffer.from(canonicalJson(manifest), "utf8");
  const signature = edSign(null, payload, privateKey).toString("base64");

  await db
    .update(envelopes)
    .set({
      seal_key_id: keyId,
      seal_algorithm: SEAL_ALGORITHM,
      seal_signature: signature,
      seal_public_key: publicKeySpkiB64,
      seal_manifest: manifest,
      sealed_at: sealedAt,
      updated_at: sealedAt,
    })
    .where(eq(envelopes.id, envelopeId));

  return {
    keyId,
    algorithm: SEAL_ALGORITHM,
    signature,
    manifest,
    sealedAt,
  };
}

/**
 * Verifies an envelope's Ed25519 digital signature against the canonical seal manifest.
 */
export function verifyEnvelopeSeal(params: {
  manifest: SealManifest | null;
  signature: string | null;
  publicKeySpkiB64: string | null;
}): { sealed: boolean; valid: boolean; reason?: string } {
  if (!params.manifest || !params.signature || !params.publicKeySpkiB64) {
    return { sealed: false, valid: false, reason: "Envelope not yet sealed" };
  }

  try {
    const publicKey = createPublicKey({
      key: Buffer.from(params.publicKeySpkiB64, "base64"),
      format: "der",
      type: "spki",
    });
    const payload = Buffer.from(canonicalJson(params.manifest), "utf8");
    const sigBytes = Buffer.from(params.signature, "base64");
    const ok = edVerify(null, payload, publicKey, sigBytes);
    return {
      sealed: true,
      valid: ok,
      reason: ok ? undefined : "Signature verification failed",
    };
  } catch (err) {
    return {
      sealed: true,
      valid: false,
      reason: err instanceof Error ? err.message : "Invalid key or signature",
    };
  }
}

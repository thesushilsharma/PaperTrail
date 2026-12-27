import { asc, eq, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { auditEvents, envelopeSigners, envelopes } from "@/db/schema";
import {
  isValidPdfMagicBytes,
  verifyAuditChain,
  verifyEnvelopeSeal,
} from "@/lib/crypto-seal";
import { sha256Hex } from "@/lib/server-crypto";
import {
  SYSTEM_AUDIT_OWNER,
  safeLogWorkspaceAudit,
} from "@/lib/workspace-audit";

const MAX_PDF_BYTES = 20 * 1024 * 1024;
const sha256Schema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[0-9a-f]{64}$/, "Expected a 64-character hex SHA-256 hash");

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  let hash = "";
  let inputMode: "sha256" | "file" = "sha256";
  let checkedFileName: string | null = null;
  let checkedFileSize: number | null = null;

  if (contentType.includes("multipart/form-data")) {
    inputMode = "file";
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return Response.json(
        { error: "Invalid multipart form data" },
        { status: 400 },
      );
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return Response.json({ error: "PDF file is required" }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_PDF_BYTES) {
      return Response.json(
        { error: "PDF must be between 1 byte and 20 MB" },
        { status: 400 },
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isValidPdfMagicBytes(bytes)) {
      await safeLogWorkspaceAudit({
        ownerId: SYSTEM_AUDIT_OWNER,
        category: "security",
        resourceType: "verify",
        action: "invalid_file_rejected",
        outcome: "denied",
        actorName: "Public Verifier",
        request,
        metadata: { fileName: file.name, surface: "verify" },
      });
      return Response.json(
        { error: "File is not a valid PDF (missing %PDF- header)" },
        { status: 400 },
      );
    }

    hash = sha256Hex(bytes).toLowerCase();
    checkedFileName = file.name;
    checkedFileSize = bytes.byteLength;
  } else {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json(
        { error: "Expected JSON body with { sha256 }" },
        { status: 400 },
      );
    }

    const parsed = z.object({ sha256: sha256Schema }).safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: "Provide a valid 64-character SHA-256 hex digest" },
        { status: 400 },
      );
    }
    hash = parsed.data.sha256;
  }

  const [envelope] = await db
    .select()
    .from(envelopes)
    .where(
      or(
        eq(envelopes.signed_sha256, hash),
        eq(envelopes.original_sha256, hash),
      ),
    )
    .limit(1);

  if (!envelope) {
    await safeLogWorkspaceAudit({
      ownerId: SYSTEM_AUDIT_OWNER,
      category: "security",
      resourceType: "verify",
      action: "verify_checked_unknown",
      outcome: "unknown",
      actorName: "Public Verifier",
      sha256After: hash,
      request,
      metadata: { inputMode },
    });
    return Response.json(
      {
        found: false,
        authentic: false,
        matchType: "unknown",
        queriedSha256: hash,
        inputMode,
        checkedFileName,
        checkedFileSize,
        message:
          "No sealed or registered PaperTrail document matches this SHA-256 digest. If you expected a match, the file may have been modified.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const matchType =
    envelope.signed_sha256 === hash ? "signed_final" : "original_unsigned";

  const [signers, events] = await Promise.all([
    db
      .select({
        id: envelopeSigners.id,
        name: envelopeSigners.name,
        email: envelopeSigners.email,
        role: envelopeSigners.role,
        status: envelopeSigners.status,
        viewed_at: envelopeSigners.viewed_at,
        signed_at: envelopeSigners.signed_at,
        expires_at: envelopeSigners.expires_at,
      })
      .from(envelopeSigners)
      .where(eq(envelopeSigners.envelope_id, envelope.id))
      .orderBy(asc(envelopeSigners.created_at)),
    db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.envelope_id, envelope.id))
      .orderBy(asc(auditEvents.sequence_number), asc(auditEvents.created_at)),
  ]);

  const chain = verifyAuditChain(events);
  const seal = verifyEnvelopeSeal({
    manifest: envelope.seal_manifest,
    signature: envelope.seal_signature,
    publicKeySpkiB64: envelope.seal_public_key,
  });

  const manifestMatchesDocument = seal.sealed
    ? envelope.seal_manifest?.originalSha256 === envelope.original_sha256 &&
      envelope.seal_manifest?.signedSha256 === envelope.signed_sha256
    : true;

  const authentic =
    chain.valid && (!seal.sealed || (seal.valid && manifestMatchesDocument));

  await safeLogWorkspaceAudit({
    ownerId: envelope.owner_id,
    category: "security",
    resourceType: "envelope",
    resourceId: envelope.id,
    resourceTitle: envelope.title,
    action: authentic ? "verify_checked_authentic" : "verify_checked_unknown",
    outcome: authentic ? "authentic" : "denied",
    actorName: "Public Verifier",
    sha256After: hash,
    request,
    metadata: { inputMode, matchType, chainValid: chain.valid },
  });

  return Response.json(
    {
      found: true,
      authentic,
      matchType,
      queriedSha256: hash,
      inputMode,
      checkedFileName,
      checkedFileSize,
      document: {
        id: envelope.id,
        title: envelope.title,
        fileName: envelope.file_name,
        pageCount: envelope.page_count,
        status: envelope.status,
        originalSha256: envelope.original_sha256,
        signedSha256: envelope.signed_sha256,
        createdAt: envelope.created_at,
        completedAt: envelope.completed_at,
        sealedAt: envelope.sealed_at,
      },
      seal: {
        sealed: seal.sealed,
        valid: seal.valid && manifestMatchesDocument,
        reason: !manifestMatchesDocument
          ? "Envelope hashes no longer match the signed seal manifest"
          : seal.reason,
        algorithm: envelope.seal_algorithm,
        keyId: envelope.seal_key_id,
        signaturePreview: envelope.seal_signature
          ? `${envelope.seal_signature.slice(0, 24)}…${envelope.seal_signature.slice(-12)}`
          : null,
        signature: envelope.seal_signature,
        sealedAt: envelope.sealed_at,
        manifestVersion: envelope.seal_manifest?.version ?? null,
        auditChainTipHash: envelope.seal_manifest?.auditChainTipHash ?? null,
      },
      chain,
      signers: signers.map((s) => ({
        id: s.id,
        name: s.name,
        maskedEmail: maskEmail(s.email),
        role: s.role,
        status: s.status,
        viewedAt: s.viewed_at,
        signedAt: s.signed_at,
        expiresAt: s.expires_at,
      })),
      timeline: events.map((ev) => ({
        id: ev.id,
        sequenceNumber: ev.sequence_number,
        action: ev.action,
        actorName: ev.actor_name,
        maskedActorEmail: maskEmail(ev.actor_email),
        pdfSha256: ev.pdf_sha256,
        prevHash: ev.prev_hash,
        entryHash: ev.entry_hash,
        createdAt: ev.created_at,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

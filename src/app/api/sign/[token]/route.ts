import { and, eq, sql } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { db } from "@/db";
import { envelopeSigners, envelopes } from "@/db/schema";
import {
  appendAuditEvent,
  isValidPdfMagicBytes,
  sealEnvelopeWithEd25519,
} from "@/lib/crypto-seal";
import { canSubmitSigningAction } from "@/lib/rbac";
import { getRequestClientInfo, sha256Hex } from "@/lib/server-crypto";
import { uploadPdfObject } from "@/lib/storage";
import {
  SYSTEM_AUDIT_OWNER,
  safeLogWorkspaceAudit,
} from "@/lib/workspace-audit";

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const txidExpr = sql<string>`pg_current_xact_id()::text`;

type Context = {
  params: Promise<{ token: string }>;
};

async function findSignerByToken(token: string) {
  const tokenHash = sha256Hex(token);
  const [row] = await db
    .select({
      signer: envelopeSigners,
      envelope: envelopes,
    })
    .from(envelopeSigners)
    .innerJoin(envelopes, eq(envelopes.id, envelopeSigners.envelope_id))
    .where(eq(envelopeSigners.token_hash, tokenHash))
    .limit(1);
  return row ?? null;
}

export async function GET(request: Request, { params }: Context) {
  const { token } = await params;
  if (!token || token.length < 16) {
    return Response.json({ error: "Invalid signing link" }, { status: 400 });
  }

  const match = await findSignerByToken(token);
  if (!match) {
    await safeLogWorkspaceAudit({
      ownerId: SYSTEM_AUDIT_OWNER,
      category: "security",
      resourceType: "signing_link",
      action: "link_invalid",
      outcome: "denied",
      actorName: "Anonymous",
      request,
      metadata: { method: "GET" },
    });
    return Response.json(
      { error: "Signing link not found or revoked" },
      { status: 404 },
    );
  }

  const { signer, envelope } = match;
  if (signer.expires_at && new Date(signer.expires_at).getTime() < Date.now()) {
    await safeLogWorkspaceAudit({
      ownerId: envelope.owner_id,
      category: "security",
      resourceType: "envelope",
      resourceId: envelope.id,
      resourceTitle: envelope.title,
      action: "link_expired",
      outcome: "denied",
      actorId: signer.id,
      actorName: signer.name,
      actorEmail: signer.email,
      request,
      metadata: { role: signer.role, method: "GET" },
    });
    return Response.json(
      { error: "This signing link has expired. Ask the owner for a new link." },
      { status: 410 },
    );
  }

  const { ipAddress, userAgent } = getRequestClientInfo(request);

  // Record first view immutably on the hash chain; record re-opens in workspace audit
  if (signer.status === "pending") {
    const now = new Date();
    await db
      .update(envelopeSigners)
      .set({ status: "viewed", viewed_at: now })
      .where(
        and(
          eq(envelopeSigners.id, signer.id),
          eq(envelopeSigners.status, "pending"),
        ),
      );
    await appendAuditEvent({
      envelopeId: envelope.id,
      actorId: signer.id,
      actorName: signer.name,
      actorEmail: signer.email,
      action: "viewed",
      pdfSha256: envelope.signed_sha256 ?? envelope.original_sha256,
      ipAddress,
      userAgent,
      metadata: { role: signer.role },
    });
    await safeLogWorkspaceAudit({
      ownerId: envelope.owner_id,
      category: "envelope",
      resourceType: "envelope",
      resourceId: envelope.id,
      resourceTitle: envelope.title,
      action: "envelope_viewed",
      outcome: "view_only",
      actorId: signer.id,
      actorName: signer.name,
      actorEmail: signer.email,
      sha256After: envelope.signed_sha256 ?? envelope.original_sha256,
      ipAddress,
      userAgent,
      metadata: { role: signer.role, firstView: true },
    });
  } else {
    await safeLogWorkspaceAudit({
      ownerId: envelope.owner_id,
      category: "envelope",
      resourceType: "envelope",
      resourceId: envelope.id,
      resourceTitle: envelope.title,
      action: "envelope_reopened",
      outcome: "view_only",
      actorId: signer.id,
      actorName: signer.name,
      actorEmail: signer.email,
      sha256After: envelope.signed_sha256 ?? envelope.original_sha256,
      ipAddress,
      userAgent,
      metadata: { role: signer.role, signerStatus: signer.status },
    });
  }

  return Response.json(
    {
      signer: {
        id: signer.id,
        name: signer.name,
        email: signer.email,
        role: signer.role,
        status: signer.status === "pending" ? "viewed" : signer.status,
        signedAt: signer.signed_at,
        expiresAt: signer.expires_at,
      },
      envelope: {
        id: envelope.id,
        title: envelope.title,
        fileName: envelope.file_name,
        pageCount: envelope.page_count,
        status: envelope.status,
        originalSha256: envelope.original_sha256,
        latestSha256: envelope.signed_sha256 ?? envelope.original_sha256,
        ownerEmail: envelope.owner_email,
      },
      pdfUrl: `/api/sign/${encodeURIComponent(token)}/pdf`,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request, { params }: Context) {
  const { token } = await params;
  if (!token || token.length < 16) {
    return Response.json({ error: "Invalid signing link" }, { status: 400 });
  }

  const match = await findSignerByToken(token);
  if (!match) {
    await safeLogWorkspaceAudit({
      ownerId: SYSTEM_AUDIT_OWNER,
      category: "security",
      resourceType: "signing_link",
      action: "link_invalid",
      outcome: "denied",
      actorName: "Anonymous",
      request,
      metadata: { method: "POST" },
    });
    return Response.json(
      { error: "Signing link not found or revoked" },
      { status: 404 },
    );
  }

  const { signer, envelope } = match;
  if (signer.expires_at && new Date(signer.expires_at).getTime() < Date.now()) {
    await safeLogWorkspaceAudit({
      ownerId: envelope.owner_id,
      category: "security",
      resourceType: "envelope",
      resourceId: envelope.id,
      resourceTitle: envelope.title,
      action: "link_expired",
      outcome: "denied",
      actorId: signer.id,
      actorName: signer.name,
      actorEmail: signer.email,
      request,
      metadata: { role: signer.role, method: "POST" },
    });
    return Response.json(
      { error: "This signing link has expired" },
      { status: 410 },
    );
  }
  if (signer.status === "signed") {
    return Response.json(
      { error: "This signing link has already been signed" },
      { status: 409 },
    );
  }
  if (!canSubmitSigningAction(signer.role)) {
    await safeLogWorkspaceAudit({
      ownerId: envelope.owner_id,
      category: "security",
      resourceType: "envelope",
      resourceId: envelope.id,
      resourceTitle: envelope.title,
      action: "access_denied_rbac",
      outcome: "denied",
      actorId: signer.id,
      actorName: signer.name,
      actorEmail: signer.email,
      request,
      metadata: { role: signer.role, attempted: "sign_submit" },
    });
    return Response.json(
      {
        error: `Role "${signer.role}" does not have permission to sign or approve this document`,
      },
      { status: 403 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json(
      { error: "Expected multipart form data" },
      { status: 400 },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return Response.json(
      { error: "Signed PDF file is required" },
      { status: 400 },
    );
  }
  if (file.size === 0 || file.size > MAX_PDF_BYTES) {
    return Response.json(
      { error: "Signed PDF must be between 1 byte and 25 MB" },
      { status: 400 },
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isValidPdfMagicBytes(bytes)) {
    await safeLogWorkspaceAudit({
      ownerId: envelope.owner_id,
      category: "security",
      resourceType: "envelope",
      resourceId: envelope.id,
      resourceTitle: envelope.title,
      action: "invalid_file_rejected",
      outcome: "denied",
      actorId: signer.id,
      actorName: signer.name,
      actorEmail: signer.email,
      request,
      metadata: { reason: "Missing %PDF- magic bytes on sign submit" },
    });
    return Response.json(
      { error: "Submitted file is not a valid PDF document" },
      { status: 400 },
    );
  }
  try {
    await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch {
    return Response.json({ error: "Invalid PDF payload" }, { status: 400 });
  }

  const fieldCount = Number(formData.get("fieldCount") ?? "0") || 0;
  const serverSha256 = sha256Hex(bytes);
  const versionKey = `envelopes/${envelope.id}/signed-${signer.id}-${Date.now()}.pdf`;
  const { ipAddress, userAgent } = getRequestClientInfo(request);
  const signedAt = new Date();

  await uploadPdfObject(versionKey, bytes);

  const [updatedSigner] = await db
    .update(envelopeSigners)
    .set({
      status: "signed",
      viewed_at: signer.viewed_at ?? signedAt,
      signed_at: signedAt,
    })
    .where(eq(envelopeSigners.id, signer.id))
    .returning({ id: envelopeSigners.id, txid: txidExpr });

  // Check if all required signer/editor roles have now signed
  const allSigners = await db
    .select({ role: envelopeSigners.role, status: envelopeSigners.status })
    .from(envelopeSigners)
    .where(eq(envelopeSigners.envelope_id, envelope.id));

  const requiredSigners = allSigners.filter(
    (s) => s.role === "signer" || s.role === "editor" || s.role === "owner",
  );
  const allDone =
    requiredSigners.length > 0 &&
    requiredSigners.every((s) => s.status === "signed");

  const nextStatus = allDone ? "completed" : "sent";

  await db
    .update(envelopes)
    .set({
      signed_object_key: versionKey,
      signed_sha256: serverSha256,
      file_size: bytes.byteLength,
      status: nextStatus,
      updated_at: signedAt,
      completed_at: allDone ? signedAt : envelope.completed_at,
    })
    .where(eq(envelopes.id, envelope.id));

  await appendAuditEvent({
    envelopeId: envelope.id,
    actorId: signer.id,
    actorName: signer.name,
    actorEmail: signer.email,
    action: "signed",
    pdfSha256: serverSha256,
    ipAddress,
    userAgent,
    metadata: {
      role: signer.role,
      fieldCount,
      previousSha256: envelope.signed_sha256 ?? envelope.original_sha256,
    },
  });
  await safeLogWorkspaceAudit({
    ownerId: envelope.owner_id,
    category: "envelope",
    resourceType: "envelope",
    resourceId: envelope.id,
    resourceTitle: envelope.title,
    action: signer.role === "reviewer" ? "approved" : "signed",
    outcome: "edited",
    actorId: signer.id,
    actorName: signer.name,
    actorEmail: signer.email,
    sha256Before: envelope.signed_sha256 ?? envelope.original_sha256,
    sha256After: serverSha256,
    ipAddress,
    userAgent,
    metadata: { role: signer.role, fieldCount },
  });

  let sealInfo: { keyId: string; algorithm: string; sealedAt: string } | null =
    null;

  if (allDone) {
    await appendAuditEvent({
      envelopeId: envelope.id,
      actorId: "system",
      actorName: "PaperTrail",
      actorEmail: "audit@papertrail.local",
      action: "completed",
      pdfSha256: serverSha256,
      ipAddress,
      userAgent,
      metadata: { totalRequiredSigners: requiredSigners.length },
    });
    await safeLogWorkspaceAudit({
      ownerId: envelope.owner_id,
      category: "envelope",
      resourceType: "envelope",
      resourceId: envelope.id,
      resourceTitle: envelope.title,
      action: "completed",
      outcome: "allowed",
      actorId: "system",
      actorName: "PaperTrail",
      actorEmail: "audit@papertrail.local",
      sha256After: serverSha256,
      ipAddress,
      userAgent,
      metadata: { totalRequiredSigners: requiredSigners.length },
    });

    const sealed = await sealEnvelopeWithEd25519(envelope.id);
    await appendAuditEvent({
      envelopeId: envelope.id,
      actorId: "system",
      actorName: "PaperTrail Seal Service",
      actorEmail: "seal@papertrail.local",
      action: "sealed",
      pdfSha256: serverSha256,
      ipAddress,
      userAgent,
      metadata: {
        algorithm: sealed.algorithm,
        keyId: sealed.keyId,
        signaturePrefix: sealed.signature.slice(0, 24),
      },
    });
    await safeLogWorkspaceAudit({
      ownerId: envelope.owner_id,
      category: "envelope",
      resourceType: "envelope",
      resourceId: envelope.id,
      resourceTitle: envelope.title,
      action: "sealed",
      outcome: "allowed",
      actorId: "system",
      actorName: "PaperTrail Seal Service",
      actorEmail: "seal@papertrail.local",
      sha256After: serverSha256,
      ipAddress,
      userAgent,
      metadata: { algorithm: sealed.algorithm, keyId: sealed.keyId },
    });
    sealInfo = {
      keyId: sealed.keyId,
      algorithm: sealed.algorithm,
      sealedAt: sealed.sealedAt.toISOString(),
    };
  }

  return Response.json(
    {
      ok: true,
      signedSha256: serverSha256,
      envelopeStatus: nextStatus,
      signedAt: signedAt.toISOString(),
      seal: sealInfo,
      txid: updatedSigner?.txid,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

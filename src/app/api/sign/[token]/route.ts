import { and, eq, sql } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { db } from "@/db";
import { auditEvents, envelopeSigners, envelopes } from "@/db/schema";
import { getRequestClientInfo, sha256Hex } from "@/lib/server-crypto";
import { uploadPdfObject } from "@/lib/storage";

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
    return Response.json(
      { error: "Signing link not found or revoked" },
      { status: 404 },
    );
  }

  const { signer, envelope } = match;
  const { ipAddress, userAgent } = getRequestClientInfo(request);

  // Record first view immutably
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
    await db.insert(auditEvents).values({
      envelope_id: envelope.id,
      actor_id: signer.id,
      actor_name: signer.name,
      actor_email: signer.email,
      action: "viewed",
      pdf_sha256: envelope.signed_sha256 ?? envelope.original_sha256,
      ip_address: ipAddress,
      user_agent: userAgent,
      metadata: { role: signer.role },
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
    return Response.json(
      { error: "Signing link not found or revoked" },
      { status: 404 },
    );
  }

  const { signer, envelope } = match;
  if (signer.status === "signed") {
    return Response.json(
      { error: "This signing link has already been signed" },
      { status: 409 },
    );
  }
  if (signer.role === "viewer") {
    return Response.json(
      { error: "View-only links cannot submit signatures" },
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

  // Check if all signer-role recipients have now signed
  const allSigners = await db
    .select({ role: envelopeSigners.role, status: envelopeSigners.status })
    .from(envelopeSigners)
    .where(eq(envelopeSigners.envelope_id, envelope.id));

  const requiredSigners = allSigners.filter((s) => s.role === "signer");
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

  await db.insert(auditEvents).values([
    {
      envelope_id: envelope.id,
      actor_id: signer.id,
      actor_name: signer.name,
      actor_email: signer.email,
      action: "signed",
      pdf_sha256: serverSha256,
      ip_address: ipAddress,
      user_agent: userAgent,
      metadata: {
        role: signer.role,
        fieldCount,
        previousSha256: envelope.signed_sha256 ?? envelope.original_sha256,
      },
    },
    ...(allDone
      ? [
          {
            envelope_id: envelope.id,
            actor_id: "system",
            actor_name: "PaperTrail",
            actor_email: "audit@papertrail.local",
            action: "completed" as const,
            pdf_sha256: serverSha256,
            ip_address: ipAddress,
            user_agent: userAgent,
            metadata: { totalRequiredSigners: requiredSigners.length },
          },
        ]
      : []),
  ]);

  return Response.json(
    {
      ok: true,
      signedSha256: serverSha256,
      envelopeStatus: nextStatus,
      signedAt: signedAt.toISOString(),
      txid: updatedSigner?.txid,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

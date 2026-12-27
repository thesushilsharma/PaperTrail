import { randomUUID } from "node:crypto";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import { db } from "@/db";
import { envelopeSigners, envelopes, SIGNER_ROLES } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { appendAuditEvent, isValidPdfMagicBytes } from "@/lib/crypto-seal";
import {
  generateSigningToken,
  getRequestClientInfo,
  getRequestOrigin,
  sha256Hex,
} from "@/lib/server-crypto";
import { uploadPdfObject } from "@/lib/storage";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20 MB

const signerInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  role: z.enum(SIGNER_ROLES).default("signer"),
});

const signersArraySchema = z.array(signerInputSchema).max(20);

const txidExpr = sql<string>`pg_current_xact_id()::text`;

export async function GET() {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rows = await db
    .select()
    .from(envelopes)
    .where(eq(envelopes.owner_id, session.user.id))
    .orderBy(desc(envelopes.updated_at))
    .limit(100);

  const ids = rows.map((r) => r.id);
  const signerRows =
    ids.length > 0
      ? await db
          .select({
            id: envelopeSigners.id,
            envelope_id: envelopeSigners.envelope_id,
            status: envelopeSigners.status,
            role: envelopeSigners.role,
          })
          .from(envelopeSigners)
          .where(inArray(envelopeSigners.envelope_id, ids))
      : [];

  const counts = new Map<
    string,
    { total: number; signed: number; viewed: number }
  >();
  for (const s of signerRows) {
    const entry = counts.get(s.envelope_id) ?? {
      total: 0,
      signed: 0,
      viewed: 0,
    };
    entry.total += 1;
    if (s.status === "signed") entry.signed += 1;
    if (s.status === "viewed") entry.viewed += 1;
    counts.set(s.envelope_id, entry);
  }

  return Response.json(
    {
      envelopes: rows.map((row) => ({
        ...row,
        signer_stats: counts.get(row.id) ?? { total: 0, signed: 0, viewed: 0 },
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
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
    return Response.json({ error: "PDF file is required" }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_PDF_BYTES) {
    return Response.json(
      { error: "PDF must be between 1 byte and 20 MB" },
      { status: 400 },
    );
  }

  const rawTitle = String(formData.get("title") ?? "").trim();
  const title = (rawTitle || file.name.replace(/\.pdf$/i, "")).slice(0, 160);

  let parsedSigners: Array<z.infer<typeof signerInputSchema>> = [];
  const signersRaw = formData.get("signers");
  if (typeof signersRaw === "string" && signersRaw.trim().length > 0) {
    try {
      const json = JSON.parse(signersRaw);
      parsedSigners = signersArraySchema.parse(json);
    } catch {
      return Response.json(
        { error: "Invalid signers payload" },
        { status: 400 },
      );
    }
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isValidPdfMagicBytes(bytes)) {
    await safeLogWorkspaceAudit({
      ownerId: session.user.id,
      category: "security",
      resourceType: "envelope",
      resourceTitle: title,
      action: "invalid_file_rejected",
      outcome: "denied",
      actorId: session.user.id,
      actorName: session.user.name || session.user.email || "Owner",
      actorEmail: session.user.email || "",
      request,
      metadata: { fileName: file.name, reason: "Missing %PDF- magic bytes" },
    });
    return Response.json(
      { error: "Uploaded file failed PDF magic-byte validation (%PDF-)" },
      { status: 400 },
    );
  }
  let pageCount = 1;
  try {
    const loaded = await PDFDocument.load(bytes, { ignoreEncryption: false });
    pageCount = loaded.getPageCount();
  } catch {
    return Response.json(
      { error: "Uploaded file is not a valid unencrypted PDF" },
      { status: 400 },
    );
  }

  const envelopeId = randomUUID();
  const originalSha256 = sha256Hex(bytes);
  const originalObjectKey = `envelopes/${envelopeId}/original.pdf`;

  await uploadPdfObject(originalObjectKey, bytes);

  const origin = getRequestOrigin(request);
  const { ipAddress, userAgent } = getRequestClientInfo(request);
  const ownerName = session.user.name || session.user.email || "Owner";
  const ownerEmail = session.user.email || "";

  const generatedLinks: Array<{
    signerId: string;
    name: string;
    email: string;
    role: string;
    signingUrl: string;
  }> = [];

  const status = parsedSigners.length > 0 ? "sent" : "draft";

  const [created] = await db
    .insert(envelopes)
    .values({
      id: envelopeId,
      owner_id: session.user.id,
      owner_email: ownerEmail,
      title,
      file_name: file.name || `${title}.pdf`,
      original_object_key: originalObjectKey,
      original_sha256: originalSha256,
      file_size: bytes.byteLength,
      page_count: pageCount,
      status,
    })
    .returning({
      id: envelopes.id,
      owner_id: envelopes.owner_id,
      owner_email: envelopes.owner_email,
      title: envelopes.title,
      file_name: envelopes.file_name,
      original_object_key: envelopes.original_object_key,
      original_sha256: envelopes.original_sha256,
      signed_object_key: envelopes.signed_object_key,
      signed_sha256: envelopes.signed_sha256,
      file_size: envelopes.file_size,
      page_count: envelopes.page_count,
      status: envelopes.status,
      created_at: envelopes.created_at,
      updated_at: envelopes.updated_at,
      completed_at: envelopes.completed_at,
      txid: txidExpr,
    });

  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  if (parsedSigners.length > 0) {
    const signerValues = parsedSigners.map((signer) => {
      const signerId = randomUUID();
      const { token, tokenHash } = generateSigningToken();
      generatedLinks.push({
        signerId,
        name: signer.name,
        email: signer.email,
        role: signer.role,
        signingUrl: `${origin}/sign/${token}`,
      });
      return {
        id: signerId,
        envelope_id: envelopeId,
        name: signer.name,
        email: signer.email,
        role: signer.role,
        token_hash: tokenHash,
        expires_at: expiresAt,
        status: "pending" as const,
      };
    });

    await db.insert(envelopeSigners).values(signerValues);
  }

  await appendAuditEvent({
    envelopeId,
    actorId: session.user.id,
    actorName: ownerName,
    actorEmail: ownerEmail,
    action: "created",
    pdfSha256: originalSha256,
    ipAddress,
    userAgent,
    metadata: {
      fileName: file.name,
      fileSize: bytes.byteLength,
      pageCount,
    },
  });
  await safeLogWorkspaceAudit({
    ownerId: session.user.id,
    category: "envelope",
    resourceType: "envelope",
    resourceId: envelopeId,
    resourceTitle: title,
    action: "envelope_created",
    outcome: "allowed",
    actorId: session.user.id,
    actorName: ownerName,
    actorEmail: ownerEmail,
    sha256After: originalSha256,
    ipAddress,
    userAgent,
    metadata: { fileName: file.name, fileSize: bytes.byteLength, pageCount },
  });

  if (parsedSigners.length > 0) {
    await appendAuditEvent({
      envelopeId,
      actorId: session.user.id,
      actorName: ownerName,
      actorEmail: ownerEmail,
      action: "sent",
      pdfSha256: originalSha256,
      ipAddress,
      userAgent,
      metadata: {
        recipientCount: parsedSigners.length,
        recipients: parsedSigners.map((s) => s.email),
        expiresAt: expiresAt.toISOString(),
      },
    });
    await safeLogWorkspaceAudit({
      ownerId: session.user.id,
      category: "envelope",
      resourceType: "envelope",
      resourceId: envelopeId,
      resourceTitle: title,
      action: "envelope_sent",
      outcome: "allowed",
      actorId: session.user.id,
      actorName: ownerName,
      actorEmail: ownerEmail,
      sha256After: originalSha256,
      ipAddress,
      userAgent,
      metadata: {
        recipientCount: parsedSigners.length,
        recipients: parsedSigners.map((s) => s.email),
        expiresAt: expiresAt.toISOString(),
      },
    });
  }

  const { txid, ...envelope } = created;
  return Response.json(
    {
      envelope,
      signingLinks: generatedLinks,
      txid,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}

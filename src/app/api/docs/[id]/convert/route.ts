import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import { db } from "@/db";
import { docs, envelopes } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { appendAuditEvent, isValidPdfMagicBytes } from "@/lib/crypto-seal";
import { canDoc, getDocAccess } from "@/lib/doc-rbac";
import { getRequestClientInfo, sha256Hex } from "@/lib/server-crypto";
import { uploadPdfObject } from "@/lib/storage";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const uuidSchema = z.string().uuid();
const MAX_PDF_BYTES = 20 * 1024 * 1024;

type Context = { params: Promise<{ id: string }> };

/**
 * Hands a converted PDF from Phase 3 Docs straight into a Phase 2 signing envelope:
 * uploads to Neon Object Storage, computes server-side SHA-256, creates the envelope
 * and initial immutable audit event, and links docs.last_envelope_id.
 */
export async function POST(request: Request, { params }: Context) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid document ID" }, { status: 400 });
  }

  const access = await getDocAccess(id, session.user);
  if (!access) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }
  if (!canDoc(access.role, "convert")) {
    await safeLogWorkspaceAudit({
      ownerId: access.doc.owner_id,
      category: "security",
      resourceType: "doc",
      resourceId: access.doc.id,
      resourceTitle: access.doc.title,
      action: "access_denied_rbac",
      outcome: "denied",
      actorId: session.user.id,
      actorName: session.user.name || session.user.email || "User",
      actorEmail: session.user.email || "",
      request,
      metadata: { role: access.role, attempted: "convert_to_envelope" },
    });
    return Response.json(
      { error: `Role "${access.role}" cannot send this document for signing` },
      { status: 403 },
    );
  }
  const { doc } = access;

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
      { error: "Converted PDF file required" },
      { status: 400 },
    );
  }
  if (file.size === 0 || file.size > MAX_PDF_BYTES) {
    return Response.json({ error: "Invalid PDF size" }, { status: 400 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isValidPdfMagicBytes(bytes)) {
    await safeLogWorkspaceAudit({
      ownerId: session.user.id,
      category: "security",
      resourceType: "doc",
      resourceId: doc.id,
      resourceTitle: doc.title,
      action: "invalid_file_rejected",
      outcome: "denied",
      actorId: session.user.id,
      actorName: session.user.name || session.user.email || "Owner",
      actorEmail: session.user.email || "",
      request,
      metadata: { reason: "Missing %PDF- header during doc convert" },
    });
    return Response.json({ error: "Invalid PDF header" }, { status: 400 });
  }
  let pageCount = 1;
  try {
    const pdf = await PDFDocument.load(bytes);
    pageCount = pdf.getPageCount();
  } catch {
    return Response.json({ error: "Invalid PDF payload" }, { status: 400 });
  }

  const envelopeId = randomUUID();
  const originalSha256 = sha256Hex(bytes);
  const safeName = doc.title.replace(/[^\w\s-]/g, "").trim() || "document";
  const fileName = `${safeName.replace(/\s+/g, "-")}.pdf`;
  const objectKey = `envelopes/${envelopeId}/original.pdf`;

  await uploadPdfObject(objectKey, bytes);

  const { ipAddress, userAgent } = getRequestClientInfo(request);
  const ownerName = session.user.name || session.user.email || "Owner";
  const ownerEmail = session.user.email || "";

  const [envelope] = await db
    .insert(envelopes)
    .values({
      id: envelopeId,
      owner_id: session.user.id,
      owner_email: ownerEmail,
      title: doc.title,
      file_name: fileName,
      original_object_key: objectKey,
      original_sha256: originalSha256,
      file_size: bytes.byteLength,
      page_count: pageCount,
      status: "draft",
    })
    .returning();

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
      source: "papertrail-docs",
      sourceDocId: doc.id,
      pageCount,
      fileSize: bytes.byteLength,
    },
  });
  await safeLogWorkspaceAudit({
    ownerId: session.user.id,
    category: "doc",
    resourceType: "doc",
    resourceId: doc.id,
    resourceTitle: doc.title,
    action: "doc_converted_to_envelope",
    outcome: "allowed",
    actorId: session.user.id,
    actorName: ownerName,
    actorEmail: ownerEmail,
    sha256Before: doc.sha256,
    sha256After: originalSha256,
    ipAddress,
    userAgent,
    metadata: { envelopeId, pageCount, fileSize: bytes.byteLength },
  });
  await safeLogWorkspaceAudit({
    ownerId: session.user.id,
    category: "envelope",
    resourceType: "envelope",
    resourceId: envelopeId,
    resourceTitle: doc.title,
    action: "envelope_created",
    outcome: "allowed",
    actorId: session.user.id,
    actorName: ownerName,
    actorEmail: ownerEmail,
    sha256After: originalSha256,
    ipAddress,
    userAgent,
    metadata: { sourceDocId: doc.id, pageCount, fileSize: bytes.byteLength },
  });

  await db
    .update(docs)
    .set({ last_envelope_id: envelopeId, updated_at: new Date() })
    .where(eq(docs.id, doc.id));

  return Response.json(
    {
      envelopeId: envelope.id,
      originalSha256,
      pageCount,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}

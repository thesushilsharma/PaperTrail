import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { docs } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { canDoc, getDocAccess } from "@/lib/doc-rbac";
import { generateStarterDocx } from "@/lib/docx-templates";
import { sha256Hex } from "@/lib/server-crypto";
import { DOCX_MIME, downloadDocxObject, uploadDocxObject } from "@/lib/storage";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const uuidSchema = z.string().uuid();
const MAX_DOCX_BYTES = 25 * 1024 * 1024;

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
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
  const { doc } = access;

  let bytes: Uint8Array;
  if (doc.docx_object_key) {
    bytes = await downloadDocxObject(doc.docx_object_key);
  } else {
    // Graceful upgrade for any pre-DOCX legacy doc row
    bytes = await generateStarterDocx("agreement", {
      title: doc.title,
      pageSize: doc.page_size,
    });
    const key = `docs/${doc.id}/current.docx`;
    await uploadDocxObject(key, bytes);
    await db
      .update(docs)
      .set({
        docx_object_key: key,
        file_size: bytes.byteLength,
        sha256: sha256Hex(bytes),
      })
      .where(eq(docs.id, doc.id));
  }

  const safeName = doc.title.replace(/[^\w\s-]/g, "").trim() || "document";
  const fileName = `${safeName.replace(/\s+/g, "-")}.docx`;

  await safeLogWorkspaceAudit({
    ownerId: doc.owner_id,
    category: "doc",
    resourceType: "doc",
    resourceId: doc.id,
    resourceTitle: doc.title,
    action: "doc_opened",
    outcome: "view_only",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "User",
    actorEmail: session.user.email || "",
    sha256After: doc.sha256 ?? sha256Hex(bytes),
    request,
    metadata: { fileSize: bytes.byteLength, role: access.role },
  });

  return new Response(
    new Uint8Array(
      bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer,
    ),
    {
      status: 200,
      headers: {
        "Content-Type": DOCX_MIME,
        "Content-Disposition": `inline; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function PUT(request: Request, { params }: Context) {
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
  const { doc } = access;

  if (!canDoc(access.role, "edit")) {
    await safeLogWorkspaceAudit({
      ownerId: doc.owner_id,
      category: "security",
      resourceType: "doc",
      resourceId: doc.id,
      resourceTitle: doc.title,
      action: "access_denied_rbac",
      outcome: "denied",
      actorId: session.user.id,
      actorName: session.user.name || session.user.email || "User",
      actorEmail: session.user.email || "",
      request,
      metadata: { role: access.role, attempted: "save_docx" },
    });
    return Response.json(
      { error: `Role "${access.role}" cannot save edits to this document` },
      { status: 403 },
    );
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_DOCX_BYTES) {
    return Response.json(
      { error: "Invalid .docx payload size" },
      { status: 400 },
    );
  }

  const key = doc.docx_object_key ?? `docs/${doc.id}/current.docx`;
  const hash = sha256Hex(bytes);

  await uploadDocxObject(key, bytes);

  const [updated] = await db
    .update(docs)
    .set({
      docx_object_key: key,
      file_size: bytes.byteLength,
      sha256: hash,
      updated_at: new Date(),
    })
    .where(eq(docs.id, doc.id))
    .returning();

  await safeLogWorkspaceAudit({
    ownerId: doc.owner_id,
    category: "doc",
    resourceType: "doc",
    resourceId: doc.id,
    resourceTitle: doc.title,
    action: "doc_edited_saved",
    outcome: "edited",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "User",
    actorEmail: session.user.email || "",
    sha256Before: doc.sha256,
    sha256After: hash,
    request,
    metadata: {
      previousBytes: doc.file_size,
      nextBytes: bytes.byteLength,
      byteDelta: bytes.byteLength - doc.file_size,
      role: access.role,
    },
  });

  return Response.json(
    {
      ok: true,
      sha256: hash,
      fileSize: bytes.byteLength,
      updatedAt: updated.updated_at,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

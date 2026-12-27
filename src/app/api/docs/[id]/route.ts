import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { docComments, docs, docVersions, PAGE_SIZES } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { canDoc, getDocAccess } from "@/lib/doc-rbac";
import { deletePdfObject } from "@/lib/storage";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const uuidSchema = z.string().uuid();

const patchDocSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  page_size: z.enum(PAGE_SIZES).optional(),
  margin_left: z.number().int().min(24).max(200).optional(),
  margin_right: z.number().int().min(24).max(200).optional(),
  margin_top: z.number().int().min(32).max(160).optional(),
  margin_bottom: z.number().int().min(32).max(160).optional(),
  header_text: z.string().max(240).optional(),
  footer_text: z.string().max(240).optional(),
  content_html: z.string().max(500_000).optional(),
  track_changes_enabled: z.boolean().optional(),
});

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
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

  const [comments, versions] = await Promise.all([
    db
      .select()
      .from(docComments)
      .where(eq(docComments.doc_id, doc.id))
      .orderBy(desc(docComments.created_at)),
    db
      .select()
      .from(docVersions)
      .where(eq(docVersions.doc_id, doc.id))
      .orderBy(desc(docVersions.version_number)),
  ]);

  return Response.json(
    { doc, role: access.role, comments, versions },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PATCH(request: Request, { params }: Context) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid document ID" }, { status: 400 });
  }

  let body: z.infer<typeof patchDocSchema>;
  try {
    body = patchDocSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const access = await getDocAccess(id, session.user);
  if (!access) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }
  if (!canDoc(access.role, "edit")) {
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
      metadata: { role: access.role, attempted: "doc_patch" },
    });
    return Response.json(
      { error: `Role "${access.role}" cannot edit this document` },
      { status: 403 },
    );
  }
  const existing = access.doc;

  const [updated] = await db
    .update(docs)
    .set({
      ...body,
      updated_at: new Date(),
    })
    .where(eq(docs.id, id))
    .returning();

  const renamed = body.title !== undefined && body.title !== existing.title;
  await safeLogWorkspaceAudit({
    ownerId: access.doc.owner_id,
    category: "doc",
    resourceType: "doc",
    resourceId: updated.id,
    resourceTitle: updated.title,
    action: renamed ? "doc_renamed" : "doc_updated",
    outcome: "edited",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Owner",
    actorEmail: session.user.email || "",
    sha256After: updated.sha256,
    request,
    metadata: renamed
      ? { previousTitle: existing.title, nextTitle: updated.title }
      : { updatedFields: Object.keys(body) },
  });

  return Response.json(
    { doc: updated },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(request: Request, { params }: Context) {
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
  if (!canDoc(access.role, "delete")) {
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
      metadata: { role: access.role, attempted: "doc_delete" },
    });
    return Response.json(
      { error: "Only the document owner can delete this document" },
      { status: 403 },
    );
  }

  const versionRows = await db
    .select({ docx_object_key: docVersions.docx_object_key })
    .from(docVersions)
    .where(eq(docVersions.doc_id, id));

  const [deleted] = await db
    .delete(docs)
    .where(and(eq(docs.id, id), eq(docs.owner_id, access.doc.owner_id)))
    .returning({
      id: docs.id,
      title: docs.title,
      sha256: docs.sha256,
      docx_object_key: docs.docx_object_key,
    });

  if (!deleted) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

  await safeLogWorkspaceAudit({
    ownerId: access.doc.owner_id,
    category: "doc",
    resourceType: "doc",
    resourceId: deleted.id,
    resourceTitle: deleted.title,
    action: "doc_deleted",
    outcome: "allowed",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Owner",
    actorEmail: session.user.email || "",
    sha256Before: deleted.sha256,
    request,
    metadata: { versionCount: versionRows.length },
  });

  const keysToDelete = [
    ...(deleted.docx_object_key ? [deleted.docx_object_key] : []),
    ...versionRows
      .map((v) => v.docx_object_key)
      .filter((k): k is string => Boolean(k)),
  ];
  if (keysToDelete.length > 0) {
    await Promise.allSettled(keysToDelete.map((key) => deletePdfObject(key)));
  }

  return Response.json({ ok: true, id: deleted.id });
}

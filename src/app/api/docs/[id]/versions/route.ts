import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { docs, docVersions } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { canDoc, getDocAccess } from "@/lib/doc-rbac";
import { sha256Hex } from "@/lib/server-crypto";
import { downloadDocxObject, uploadDocxObject } from "@/lib/storage";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const uuidSchema = z.string().uuid();

const restoreVersionSchema = z.object({
  versionId: z.string().uuid(),
});

type Context = { params: Promise<{ id: string }> };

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
  if (!canDoc(access.role, "saveVersion")) {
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
      metadata: { role: access.role, attempted: "save_version" },
    });
    return Response.json(
      { error: `Role "${access.role}" cannot save snapshots` },
      { status: 403 },
    );
  }
  const { doc } = access;

  const [latest] = await db
    .select({ version_number: docVersions.version_number })
    .from(docVersions)
    .where(eq(docVersions.doc_id, doc.id))
    .orderBy(desc(docVersions.version_number))
    .limit(1);

  const nextNum = (latest?.version_number ?? 0) + 1;
  let label = `Snapshot v${nextNum}`;
  let snapshotBytes: Uint8Array | null = null;

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const rawLabel = String(formData.get("label") ?? "").trim();
    if (rawLabel) label = rawLabel.slice(0, 120);
    const file = formData.get("file");
    if (file instanceof File && file.size > 0) {
      snapshotBytes = new Uint8Array(await file.arrayBuffer());
    }
  } else {
    const body = (await request.json().catch(() => ({}))) as { label?: string };
    if (body.label?.trim()) label = body.label.trim().slice(0, 120);
  }

  if (!snapshotBytes && doc.docx_object_key) {
    snapshotBytes = await downloadDocxObject(doc.docx_object_key);
  }

  const versionKey = snapshotBytes ? `docs/${doc.id}/v${nextNum}.docx` : null;
  if (snapshotBytes && versionKey) {
    await uploadDocxObject(versionKey, snapshotBytes);
    // Also sync current.docx to match latest snapshot
    if (doc.docx_object_key) {
      await uploadDocxObject(doc.docx_object_key, snapshotBytes);
      await db
        .update(docs)
        .set({
          file_size: snapshotBytes.byteLength,
          sha256: sha256Hex(snapshotBytes),
          updated_at: new Date(),
        })
        .where(eq(docs.id, doc.id));
    }
  }

  const [version] = await db
    .insert(docVersions)
    .values({
      doc_id: doc.id,
      version_number: nextNum,
      label,
      author_name: session.user.name || session.user.email || "Author",
      content_html: doc.content_html,
      docx_object_key: versionKey,
      header_text: doc.header_text,
      footer_text: doc.footer_text,
      margin_left: doc.margin_left,
      margin_right: doc.margin_right,
    })
    .returning();

  await safeLogWorkspaceAudit({
    ownerId: doc.owner_id,
    category: "doc",
    resourceType: "doc",
    resourceId: doc.id,
    resourceTitle: doc.title,
    action: "doc_version_saved",
    outcome: "edited",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Author",
    actorEmail: session.user.email || "",
    sha256Before: doc.sha256,
    sha256After: snapshotBytes ? sha256Hex(snapshotBytes) : doc.sha256,
    request,
    metadata: { versionNumber: nextNum, label, role: access.role },
  });

  return Response.json(
    { version },
    { status: 201, headers: { "Cache-Control": "no-store" } },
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

  let body: z.infer<typeof restoreVersionSchema>;
  try {
    body = restoreVersionSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  const access = await getDocAccess(id, session.user);
  if (!access) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }
  if (!canDoc(access.role, "restoreVersion")) {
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
      metadata: { role: access.role, attempted: "restore_version" },
    });
    return Response.json(
      { error: `Role "${access.role}" cannot restore versions` },
      { status: 403 },
    );
  }
  const { doc } = access;

  const [version] = await db
    .select()
    .from(docVersions)
    .where(
      and(eq(docVersions.id, body.versionId), eq(docVersions.doc_id, doc.id)),
    )
    .limit(1);

  if (!version) {
    return Response.json({ error: "Version not found" }, { status: 404 });
  }

  let fileSize = doc.file_size;
  let hash = doc.sha256;
  const currentKey = doc.docx_object_key ?? `docs/${doc.id}/current.docx`;

  if (version.docx_object_key) {
    const bytes = await downloadDocxObject(version.docx_object_key);
    await uploadDocxObject(currentKey, bytes);
    fileSize = bytes.byteLength;
    hash = sha256Hex(bytes);
  }

  const [updatedDoc] = await db
    .update(docs)
    .set({
      docx_object_key: currentKey,
      file_size: fileSize,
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
    action: "doc_version_restored",
    outcome: "edited",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Author",
    actorEmail: session.user.email || "",
    sha256Before: doc.sha256,
    sha256After: hash,
    request,
    metadata: {
      restoredVersionNumber: version.version_number,
      label: version.label,
      role: access.role,
    },
  });

  return Response.json(
    { doc: updatedDoc },
    { headers: { "Cache-Control": "no-store" } },
  );
}

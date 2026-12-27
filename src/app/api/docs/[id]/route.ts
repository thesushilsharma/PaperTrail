import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { docComments, docs, docVersions, PAGE_SIZES } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { deletePdfObject } from "@/lib/storage";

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

  const [doc] = await db
    .select()
    .from(docs)
    .where(and(eq(docs.id, id), eq(docs.owner_id, session.user.id)))
    .limit(1);

  if (!doc) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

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
    { doc, comments, versions },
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

  const [updated] = await db
    .update(docs)
    .set({
      ...body,
      updated_at: new Date(),
    })
    .where(and(eq(docs.id, id), eq(docs.owner_id, session.user.id)))
    .returning();

  if (!updated) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

  return Response.json(
    { doc: updated },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(_request: Request, { params }: Context) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid document ID" }, { status: 400 });
  }

  const versionRows = await db
    .select({ docx_object_key: docVersions.docx_object_key })
    .from(docVersions)
    .where(eq(docVersions.doc_id, id));

  const [deleted] = await db
    .delete(docs)
    .where(and(eq(docs.id, id), eq(docs.owner_id, session.user.id)))
    .returning({ id: docs.id, docx_object_key: docs.docx_object_key });

  if (!deleted) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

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

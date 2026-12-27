import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { docs, docVersions } from "@/db/schema";
import { auth } from "@/lib/auth/server";

const uuidSchema = z.string().uuid();

const createVersionSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  content_html: z.string().max(500_000).optional(),
  header_text: z.string().max(240).optional(),
  footer_text: z.string().max(240).optional(),
  margin_left: z.number().int().min(24).max(200).optional(),
  margin_right: z.number().int().min(24).max(200).optional(),
});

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

  const [doc] = await db
    .select()
    .from(docs)
    .where(and(eq(docs.id, id), eq(docs.owner_id, session.user.id)))
    .limit(1);

  if (!doc) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

  let body: z.infer<typeof createVersionSchema>;
  try {
    body = createVersionSchema.parse(await request.json().catch(() => ({})));
  } catch {
    return Response.json(
      { error: "Invalid snapshot payload" },
      { status: 400 },
    );
  }

  const [latest] = await db
    .select({ version_number: docVersions.version_number })
    .from(docVersions)
    .where(eq(docVersions.doc_id, doc.id))
    .orderBy(desc(docVersions.version_number))
    .limit(1);

  const nextNum = (latest?.version_number ?? 0) + 1;
  const label = body.label || `Snapshot v${nextNum}`;

  const [version] = await db
    .insert(docVersions)
    .values({
      doc_id: doc.id,
      version_number: nextNum,
      label,
      author_name: session.user.name || session.user.email || "Author",
      content_html: body.content_html ?? doc.content_html,
      header_text: body.header_text ?? doc.header_text,
      footer_text: body.footer_text ?? doc.footer_text,
      margin_left: body.margin_left ?? doc.margin_left,
      margin_right: body.margin_right ?? doc.margin_right,
    })
    .returning();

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

  const [doc] = await db
    .select({ id: docs.id })
    .from(docs)
    .where(and(eq(docs.id, id), eq(docs.owner_id, session.user.id)))
    .limit(1);
  if (!doc) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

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

  const [updatedDoc] = await db
    .update(docs)
    .set({
      content_html: version.content_html,
      header_text: version.header_text,
      footer_text: version.footer_text,
      margin_left: version.margin_left,
      margin_right: version.margin_right,
      updated_at: new Date(),
    })
    .where(eq(docs.id, doc.id))
    .returning();

  return Response.json(
    { doc: updatedDoc },
    { headers: { "Cache-Control": "no-store" } },
  );
}

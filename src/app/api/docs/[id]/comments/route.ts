import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { docComments, docs } from "@/db/schema";
import { auth } from "@/lib/auth/server";

const uuidSchema = z.string().uuid();

const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  quote: z.string().max(400).default(""),
});

const patchCommentSchema = z.object({
  commentId: z.string().uuid(),
  resolved: z.boolean(),
});

const deleteCommentSchema = z.object({
  commentId: z.string().uuid(),
});

type Context = { params: Promise<{ id: string }> };

async function verifyOwnerDoc(userId: string, docId: string) {
  const [doc] = await db
    .select({ id: docs.id })
    .from(docs)
    .where(and(eq(docs.id, docId), eq(docs.owner_id, userId)))
    .limit(1);
  return doc ?? null;
}

export async function POST(request: Request, { params }: Context) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid document ID" }, { status: 400 });
  }
  if (!(await verifyOwnerDoc(session.user.id, id))) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

  let body: z.infer<typeof createCommentSchema>;
  try {
    body = createCommentSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid comment payload" }, { status: 400 });
  }

  const [comment] = await db
    .insert(docComments)
    .values({
      doc_id: id,
      author_id: session.user.id,
      author_name: session.user.name || session.user.email || "Author",
      author_email: session.user.email || "",
      quote: body.quote,
      body: body.body,
    })
    .returning();

  return Response.json(
    { comment },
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
  if (!(await verifyOwnerDoc(session.user.id, id))) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

  let body: z.infer<typeof patchCommentSchema>;
  try {
    body = patchCommentSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  const [comment] = await db
    .update(docComments)
    .set({ resolved: body.resolved })
    .where(and(eq(docComments.id, body.commentId), eq(docComments.doc_id, id)))
    .returning();

  if (!comment) {
    return Response.json({ error: "Comment not found" }, { status: 404 });
  }

  return Response.json(
    { comment },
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
  if (!(await verifyOwnerDoc(session.user.id, id))) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

  let body: z.infer<typeof deleteCommentSchema>;
  try {
    body = deleteCommentSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  await db
    .delete(docComments)
    .where(and(eq(docComments.id, body.commentId), eq(docComments.doc_id, id)));

  return Response.json({ ok: true });
}

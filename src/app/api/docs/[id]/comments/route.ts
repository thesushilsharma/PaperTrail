import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { docComments } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { canDoc, getDocAccess } from "@/lib/doc-rbac";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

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

async function requireCommentAccess(
  request: Request,
  docId: string,
  user: { id: string; name?: string | null; email?: string | null },
  attempted: string,
) {
  const access = await getDocAccess(docId, user);
  if (!access) {
    return {
      error: Response.json({ error: "Document not found" }, { status: 404 }),
    };
  }
  if (!canDoc(access.role, "comment")) {
    await safeLogWorkspaceAudit({
      ownerId: access.doc.owner_id,
      category: "security",
      resourceType: "doc",
      resourceId: access.doc.id,
      resourceTitle: access.doc.title,
      action: "access_denied_rbac",
      outcome: "denied",
      actorId: user.id,
      actorName: user.name || user.email || "User",
      actorEmail: user.email || "",
      request,
      metadata: { role: access.role, attempted },
    });
    return {
      error: Response.json(
        { error: `Role "${access.role}" cannot comment on this document` },
        { status: 403 },
      ),
    };
  }
  return { access };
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
  const guard = await requireCommentAccess(
    request,
    id,
    session.user,
    "add_comment",
  );
  if (guard.error) return guard.error;
  const { access } = guard;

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

  await safeLogWorkspaceAudit({
    ownerId: access.doc.owner_id,
    category: "doc",
    resourceType: "doc",
    resourceId: id,
    resourceTitle: access.doc.title,
    action: "doc_comment_added",
    outcome: "edited",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Author",
    actorEmail: session.user.email || "",
    request,
    metadata: {
      commentId: comment.id,
      hasQuote: Boolean(body.quote),
      role: access.role,
    },
  });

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
  const guard = await requireCommentAccess(
    request,
    id,
    session.user,
    "resolve_comment",
  );
  if (guard.error) return guard.error;
  const { access } = guard;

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

  await safeLogWorkspaceAudit({
    ownerId: access.doc.owner_id,
    category: "doc",
    resourceType: "doc",
    resourceId: id,
    resourceTitle: access.doc.title,
    action: "doc_comment_resolved",
    outcome: "edited",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Author",
    actorEmail: session.user.email || "",
    request,
    metadata: {
      commentId: comment.id,
      resolved: body.resolved,
      role: access.role,
    },
  });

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
  const guard = await requireCommentAccess(
    request,
    id,
    session.user,
    "delete_comment",
  );
  if (guard.error) return guard.error;
  const { access } = guard;

  let body: z.infer<typeof deleteCommentSchema>;
  try {
    body = deleteCommentSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  await db
    .delete(docComments)
    .where(and(eq(docComments.id, body.commentId), eq(docComments.doc_id, id)));

  await safeLogWorkspaceAudit({
    ownerId: access.doc.owner_id,
    category: "doc",
    resourceType: "doc",
    resourceId: id,
    resourceTitle: access.doc.title,
    action: "doc_comment_deleted",
    outcome: "edited",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Author",
    actorEmail: session.user.email || "",
    request,
    metadata: { commentId: body.commentId, role: access.role },
  });

  return Response.json({ ok: true });
}

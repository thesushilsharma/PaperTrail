import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { docCollaborators } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { canDoc, getDocAccess } from "@/lib/doc-rbac";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const uuidSchema = z.string().uuid();
const assignableRoleSchema = z.enum(["editor", "reviewer", "viewer"]);

const addCollabSchema = z.object({
  email: z.string().trim().email().max(200),
  name: z.string().trim().max(120).optional().default(""),
  role: assignableRoleSchema.default("viewer"),
});

const patchCollabSchema = z.object({
  collaboratorId: z.string().uuid(),
  role: assignableRoleSchema,
});

const deleteCollabSchema = z.object({
  collaboratorId: z.string().uuid(),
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

  const collaborators = await db
    .select()
    .from(docCollaborators)
    .where(eq(docCollaborators.doc_id, id))
    .orderBy(asc(docCollaborators.created_at));

  return Response.json(
    { role: access.role, collaborators },
    { headers: { "Cache-Control": "no-store" } },
  );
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

  const access = await getDocAccess(id, session.user);
  if (!access) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }
  if (!canDoc(access.role, "manageAccess")) {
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
      metadata: { role: access.role, attempted: "add_collaborator" },
    });
    return Response.json(
      { error: "Only the document owner can manage collaborators" },
      { status: 403 },
    );
  }

  let body: z.infer<typeof addCollabSchema>;
  try {
    body = addCollabSchema.parse(await request.json());
  } catch {
    return Response.json(
      { error: "Provide a valid email and role" },
      { status: 400 },
    );
  }

  const normalizedEmail = body.email.toLowerCase();
  if (
    session.user.email &&
    normalizedEmail === session.user.email.toLowerCase()
  ) {
    return Response.json(
      { error: "You are already the owner of this document" },
      { status: 400 },
    );
  }

  const [existing] = await db
    .select({ id: docCollaborators.id })
    .from(docCollaborators)
    .where(
      and(
        eq(docCollaborators.doc_id, id),
        eq(docCollaborators.email, normalizedEmail),
      ),
    )
    .limit(1);

  if (existing) {
    return Response.json(
      { error: "This email already has access to the document" },
      { status: 409 },
    );
  }

  const [collaborator] = await db
    .insert(docCollaborators)
    .values({
      doc_id: id,
      email: normalizedEmail,
      name: body.name || normalizedEmail.split("@")[0] || "Collaborator",
      role: body.role,
      invited_by: session.user.id,
    })
    .returning();

  await safeLogWorkspaceAudit({
    ownerId: access.doc.owner_id,
    category: "doc",
    resourceType: "doc",
    resourceId: access.doc.id,
    resourceTitle: access.doc.title,
    action: "doc_collaborator_added",
    outcome: "allowed",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Owner",
    actorEmail: session.user.email || "",
    request,
    metadata: {
      collaboratorEmail: normalizedEmail,
      role: body.role,
    },
  });

  return Response.json(
    { collaborator },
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

  const access = await getDocAccess(id, session.user);
  if (!access) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }
  if (!canDoc(access.role, "manageAccess")) {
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
      metadata: { role: access.role, attempted: "update_collaborator_role" },
    });
    return Response.json(
      { error: "Only the document owner can change roles" },
      { status: 403 },
    );
  }

  let body: z.infer<typeof patchCollabSchema>;
  try {
    body = patchCollabSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  const [previous] = await db
    .select()
    .from(docCollaborators)
    .where(
      and(
        eq(docCollaborators.id, body.collaboratorId),
        eq(docCollaborators.doc_id, id),
      ),
    )
    .limit(1);

  if (!previous) {
    return Response.json({ error: "Collaborator not found" }, { status: 404 });
  }

  const [collaborator] = await db
    .update(docCollaborators)
    .set({ role: body.role, updated_at: new Date() })
    .where(eq(docCollaborators.id, previous.id))
    .returning();

  await safeLogWorkspaceAudit({
    ownerId: access.doc.owner_id,
    category: "doc",
    resourceType: "doc",
    resourceId: access.doc.id,
    resourceTitle: access.doc.title,
    action: "doc_collaborator_role_changed",
    outcome: "allowed",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Owner",
    actorEmail: session.user.email || "",
    request,
    metadata: {
      collaboratorEmail: previous.email,
      previousRole: previous.role,
      nextRole: body.role,
    },
  });

  return Response.json(
    { collaborator },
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
  if (!canDoc(access.role, "manageAccess")) {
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
      metadata: { role: access.role, attempted: "remove_collaborator" },
    });
    return Response.json(
      { error: "Only the document owner can remove collaborators" },
      { status: 403 },
    );
  }

  let body: z.infer<typeof deleteCollabSchema>;
  try {
    body = deleteCollabSchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  const [removed] = await db
    .delete(docCollaborators)
    .where(
      and(
        eq(docCollaborators.id, body.collaboratorId),
        eq(docCollaborators.doc_id, id),
      ),
    )
    .returning();

  if (!removed) {
    return Response.json({ error: "Collaborator not found" }, { status: 404 });
  }

  await safeLogWorkspaceAudit({
    ownerId: access.doc.owner_id,
    category: "doc",
    resourceType: "doc",
    resourceId: access.doc.id,
    resourceTitle: access.doc.title,
    action: "doc_collaborator_removed",
    outcome: "allowed",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Owner",
    actorEmail: session.user.email || "",
    request,
    metadata: { collaboratorEmail: removed.email, role: removed.role },
  });

  return Response.json({ ok: true });
}

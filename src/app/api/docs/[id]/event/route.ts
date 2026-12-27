import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { docs } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const uuidSchema = z.string().uuid();

const docEventSchema = z.discriminatedUnion("event", [
  z.object({
    event: z.literal("doc_session_closed"),
    outcome: z.enum(["view_only", "edited"]),
    durationSec: z.number().int().min(0).max(86400),
    saveCount: z.number().int().min(0).max(10000),
  }),
  z.object({
    event: z.literal("doc_exported_docx"),
  }),
  z.object({
    event: z.literal("doc_exported_pdf"),
  }),
]);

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

  let body: z.infer<typeof docEventSchema>;
  try {
    const raw = await request.text();
    body = docEventSchema.parse(JSON.parse(raw));
  } catch {
    return Response.json({ error: "Invalid event payload" }, { status: 400 });
  }

  const [doc] = await db
    .select({ id: docs.id, title: docs.title, sha256: docs.sha256 })
    .from(docs)
    .where(and(eq(docs.id, id), eq(docs.owner_id, session.user.id)))
    .limit(1);

  if (!doc) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }

  if (body.event === "doc_session_closed") {
    await safeLogWorkspaceAudit({
      ownerId: session.user.id,
      category: "doc",
      resourceType: "doc",
      resourceId: doc.id,
      resourceTitle: doc.title,
      action: "doc_session_closed",
      outcome: body.outcome,
      actorId: session.user.id,
      actorName: session.user.name || session.user.email || "Owner",
      actorEmail: session.user.email || "",
      sha256After: doc.sha256,
      request,
      metadata: {
        durationSec: body.durationSec,
        saveCount: body.saveCount,
      },
    });
  } else {
    await safeLogWorkspaceAudit({
      ownerId: session.user.id,
      category: "doc",
      resourceType: "doc",
      resourceId: doc.id,
      resourceTitle: doc.title,
      action: body.event,
      outcome: "view_only",
      actorId: session.user.id,
      actorName: session.user.name || session.user.email || "Owner",
      actorEmail: session.user.email || "",
      sha256After: doc.sha256,
      request,
    });
  }

  return Response.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
}

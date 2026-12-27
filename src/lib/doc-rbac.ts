import "server-only";
import { and, eq, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { type DocRole, type DocRow, docCollaborators, docs } from "@/db/schema";

export { canDoc, DOC_ROLE_INFO, type DocPermission } from "@/lib/doc-roles";

export async function getDocAccess(
  docId: string,
  user: { id: string; email?: string | null },
): Promise<{ doc: DocRow; role: DocRole } | null> {
  const [doc] = await db.select().from(docs).where(eq(docs.id, docId)).limit(1);
  if (!doc) return null;

  if (doc.owner_id === user.id) {
    return { doc, role: "owner" };
  }

  const normalizedEmail = (user.email ?? "").trim().toLowerCase();
  const [collab] = await db
    .select()
    .from(docCollaborators)
    .where(
      and(
        eq(docCollaborators.doc_id, docId),
        normalizedEmail
          ? or(
              eq(docCollaborators.user_id, user.id),
              sql`LOWER(${docCollaborators.email}) = ${normalizedEmail}`,
            )
          : eq(docCollaborators.user_id, user.id),
      ),
    )
    .limit(1);

  if (!collab) return null;

  if (!collab.user_id) {
    await db
      .update(docCollaborators)
      .set({ user_id: user.id, updated_at: new Date() })
      .where(eq(docCollaborators.id, collab.id))
      .catch(() => {});
  }

  return { doc, role: collab.role };
}

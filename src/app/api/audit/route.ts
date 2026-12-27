import { and, desc, eq, ilike, or } from "drizzle-orm";
import { db } from "@/db";
import {
  WORKSPACE_AUDIT_CATEGORIES,
  type WorkspaceAuditCategory,
  workspaceAuditEvents,
} from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { verifyWorkspaceAuditChain } from "@/lib/workspace-audit";

export async function GET(request: Request) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const rawCategory = url.searchParams.get("category");
  const action = url.searchParams.get("action")?.trim() || null;
  const query = url.searchParams.get("q")?.trim() || null;
  const limit = Math.min(
    500,
    Math.max(10, Number(url.searchParams.get("limit") ?? "200") || 200),
  );

  // Verify full owner chain first (unfiltered)
  const fullChainRows = await db
    .select()
    .from(workspaceAuditEvents)
    .where(eq(workspaceAuditEvents.owner_id, session.user.id))
    .orderBy(
      desc(workspaceAuditEvents.sequence_number),
      desc(workspaceAuditEvents.created_at),
    )
    .limit(500);

  const chainVerification = verifyWorkspaceAuditChain(fullChainRows);

  const conditions = [eq(workspaceAuditEvents.owner_id, session.user.id)];

  if (
    rawCategory &&
    WORKSPACE_AUDIT_CATEGORIES.includes(rawCategory as WorkspaceAuditCategory)
  ) {
    conditions.push(
      eq(workspaceAuditEvents.category, rawCategory as WorkspaceAuditCategory),
    );
  }
  if (action) {
    conditions.push(eq(workspaceAuditEvents.action, action as never));
  }
  if (query) {
    const pattern = `%${query}%`;
    const searchCond = or(
      ilike(workspaceAuditEvents.resource_title, pattern),
      ilike(workspaceAuditEvents.actor_name, pattern),
      ilike(workspaceAuditEvents.actor_email, pattern),
      ilike(workspaceAuditEvents.action, pattern),
    );
    if (searchCond) conditions.push(searchCond);
  }

  const rows = await db
    .select()
    .from(workspaceAuditEvents)
    .where(and(...conditions))
    .orderBy(
      desc(workspaceAuditEvents.sequence_number),
      desc(workspaceAuditEvents.created_at),
    )
    .limit(limit);

  return Response.json(
    { events: rows, chainVerification },
    { headers: { "Cache-Control": "no-store" } },
  );
}

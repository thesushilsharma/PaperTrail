import { desc, eq, inArray, or, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { DocsListClient } from "@/components/docs-list-client";
import { Spinner } from "@/components/ui/spinner";
import { SuspenseReveal } from "@/components/view-transitions";
import { db } from "@/db";
import { type DocRole, docCollaborators, docs } from "@/db/schema";
import { auth } from "@/lib/auth/server";

async function DocsLoader() {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    redirect("/auth/sign-in");
  }

  const normalizedEmail = (session.user.email ?? "").trim().toLowerCase();
  const sharedEntries = await db
    .select({ doc_id: docCollaborators.doc_id, role: docCollaborators.role })
    .from(docCollaborators)
    .where(
      normalizedEmail
        ? or(
            eq(docCollaborators.user_id, session.user.id),
            sql`LOWER(${docCollaborators.email}) = ${normalizedEmail}`,
          )
        : eq(docCollaborators.user_id, session.user.id),
    );

  const roleMap = new Map<string, DocRole>();
  for (const entry of sharedEntries) {
    roleMap.set(entry.doc_id, entry.role);
  }
  const sharedIds = [...roleMap.keys()];

  const rows = await db
    .select()
    .from(docs)
    .where(
      sharedIds.length > 0
        ? or(eq(docs.owner_id, session.user.id), inArray(docs.id, sharedIds))
        : eq(docs.owner_id, session.user.id),
    )
    .orderBy(desc(docs.updated_at))
    .limit(100);

  return (
    <SuspenseReveal>
      <DocsListClient
        initialDocs={rows.map((row) => ({
          ...row,
          access_role:
            row.owner_id === session.user.id
              ? ("owner" as DocRole)
              : (roleMap.get(row.id) ?? ("viewer" as DocRole)),
        }))}
      />
    </SuspenseReveal>
  );
}

export default function DocsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background">
          <Spinner className="size-6" />
        </div>
      }
    >
      <DocsLoader />
    </Suspense>
  );
}

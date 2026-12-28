import { desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuditLogClient } from "@/components/audit-log-client";
import { Spinner } from "@/components/ui/spinner";
import { SuspenseReveal } from "@/components/view-transitions";
import { db } from "@/db";
import { workspaceAuditEvents } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { verifyWorkspaceAuditChain } from "@/lib/workspace-audit";

export const metadata = {
  title: "Audit Log — PaperTrail",
  description:
    "Immutable hash-chained log of PDF signing, Docs collaboration, exports, and security events.",
};

async function AuditLogLoader() {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    redirect("/auth/sign-in");
  }

  const events = await db
    .select()
    .from(workspaceAuditEvents)
    .where(eq(workspaceAuditEvents.owner_id, session.user.id))
    .orderBy(
      desc(workspaceAuditEvents.sequence_number),
      desc(workspaceAuditEvents.created_at),
    )
    .limit(300);

  const chainVerification = verifyWorkspaceAuditChain(events);

  return (
    <SuspenseReveal>
      <AuditLogClient initialEvents={events} initialChain={chainVerification} />
    </SuspenseReveal>
  );
}

export default function AuditPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background">
          <Spinner className="size-6" />
        </div>
      }
    >
      <AuditLogLoader />
    </Suspense>
  );
}

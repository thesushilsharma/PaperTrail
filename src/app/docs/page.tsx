import { desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { DocsListClient } from "@/components/docs-list-client";
import { Spinner } from "@/components/ui/spinner";
import { db } from "@/db";
import { docs } from "@/db/schema";
import { auth } from "@/lib/auth/server";

async function DocsLoader() {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    redirect("/auth/sign-in");
  }

  const rows = await db
    .select()
    .from(docs)
    .where(eq(docs.owner_id, session.user.id))
    .orderBy(desc(docs.updated_at))
    .limit(100);

  return <DocsListClient initialDocs={rows} />;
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

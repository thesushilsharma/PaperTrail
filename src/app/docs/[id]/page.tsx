import { asc, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { DocEditorClient } from "@/components/doc-editor-client";
import { Spinner } from "@/components/ui/spinner";
import { db } from "@/db";
import { docCollaborators, docVersions } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { getDocAccess } from "@/lib/doc-rbac";

const uuidSchema = z.string().uuid();

async function DocEditorLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    redirect("/auth/sign-in");
  }
  if (!uuidSchema.safeParse(id).success) {
    notFound();
  }

  const access = await getDocAccess(id, session.user);
  if (!access) {
    notFound();
  }

  const [versions, collaborators] = await Promise.all([
    db
      .select()
      .from(docVersions)
      .where(eq(docVersions.doc_id, access.doc.id))
      .orderBy(desc(docVersions.version_number)),
    db
      .select()
      .from(docCollaborators)
      .where(eq(docCollaborators.doc_id, access.doc.id))
      .orderBy(asc(docCollaborators.created_at)),
  ]);

  return (
    <DocEditorClient
      initialDoc={access.doc}
      initialVersions={versions}
      initialCollaborators={collaborators}
      userRole={access.role}
      authorName={session.user.name || session.user.email || "Author"}
    />
  );
}

export default function DocEditorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background">
          <Spinner className="size-6" />
        </div>
      }
    >
      <DocEditorLoader params={params} />
    </Suspense>
  );
}

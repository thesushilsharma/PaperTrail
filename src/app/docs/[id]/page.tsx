import { and, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { DocEditorClient } from "@/components/doc-editor-client";
import { Spinner } from "@/components/ui/spinner";
import { db } from "@/db";
import { docComments, docs, docVersions } from "@/db/schema";
import { auth } from "@/lib/auth/server";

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

  const [doc] = await db
    .select()
    .from(docs)
    .where(and(eq(docs.id, id), eq(docs.owner_id, session.user.id)))
    .limit(1);

  if (!doc) {
    notFound();
  }

  const [comments, versions] = await Promise.all([
    db
      .select()
      .from(docComments)
      .where(eq(docComments.doc_id, doc.id))
      .orderBy(desc(docComments.created_at)),
    db
      .select()
      .from(docVersions)
      .where(eq(docVersions.doc_id, doc.id))
      .orderBy(desc(docVersions.version_number)),
  ]);

  return (
    <DocEditorClient
      initialDoc={doc}
      initialComments={comments}
      initialVersions={versions}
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

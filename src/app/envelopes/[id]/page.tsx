import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { EnvelopeDetailClient } from "@/components/envelope-detail-client";
import { RealtimeRoot } from "@/components/realtime-root";
import { Spinner } from "@/components/ui/spinner";
import { DirectionalPage } from "@/components/view-transitions";
import { db } from "@/db";
import { envelopes } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { verifyAuditChain, verifyEnvelopeSeal } from "@/lib/crypto-seal";
import { ownerAuditQuery, ownerSignersQuery, realtime } from "@/lib/realtime";
import { getPdfPresignedUrl } from "@/lib/storage";

const uuidSchema = z.string().uuid();

async function EnvelopeDetailLoader({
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

  const [envelope] = await db
    .select()
    .from(envelopes)
    .where(and(eq(envelopes.id, id), eq(envelopes.owner_id, session.user.id)))
    .limit(1);

  if (!envelope) {
    notFound();
  }

  const sQuery = ownerSignersQuery(session.user.id, envelope.id);
  const aQuery = ownerAuditQuery(session.user.id, envelope.id);

  const [
    initialSigners,
    signersSealed,
    initialAudit,
    auditSealed,
    originalUrl,
    signedUrl,
  ] = await Promise.all([
    sQuery,
    realtime.seal({ query: sQuery }),
    aQuery,
    realtime.seal({ query: aQuery }),
    getPdfPresignedUrl(envelope.original_object_key, 900).catch(() => null),
    envelope.signed_object_key
      ? getPdfPresignedUrl(envelope.signed_object_key, 900).catch(() => null)
      : Promise.resolve(null),
  ]);

  const chainVerification = verifyAuditChain(initialAudit);
  const sealVerification = verifyEnvelopeSeal({
    manifest: envelope.seal_manifest ?? null,
    signature: envelope.seal_signature ?? null,
    publicKeySpkiB64: envelope.seal_public_key ?? null,
  });

  return (
    <DirectionalPage>
      <RealtimeRoot>
        <EnvelopeDetailClient
          key={`${signersSealed.queryFingerprint}-${auditSealed.queryFingerprint}`}
          userId={session.user.id}
          envelope={envelope}
          originalUrl={originalUrl}
          signedUrl={signedUrl}
          initialSigners={initialSigners}
          signersSealed={signersSealed}
          initialAudit={initialAudit}
          auditSealed={auditSealed}
          initialChainVerification={chainVerification}
          initialSealVerification={sealVerification}
        />
      </RealtimeRoot>
    </DirectionalPage>
  );
}

export default function EnvelopeDetailPage({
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
      <EnvelopeDetailLoader params={params} />
    </Suspense>
  );
}

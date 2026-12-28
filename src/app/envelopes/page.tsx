import { redirect } from "next/navigation";
import { Suspense } from "react";
import { EnvelopesDashboard } from "@/components/envelopes-dashboard";
import { RealtimeRoot } from "@/components/realtime-root";
import { Spinner } from "@/components/ui/spinner";
import { DirectionalPage } from "@/components/view-transitions";
import { auth } from "@/lib/auth/server";
import { ownerEnvelopesQuery, realtime } from "@/lib/realtime";

async function EnvelopesLoader() {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    redirect("/auth/sign-in");
  }

  const query = ownerEnvelopesQuery(session.user.id);
  const [initialData, sealedQuery] = await Promise.all([
    query,
    realtime.seal({ query }),
  ]);

  return (
    <DirectionalPage>
      <RealtimeRoot>
        <EnvelopesDashboard
          key={sealedQuery.queryFingerprint}
          userId={session.user.id}
          userName={session.user.name ?? ""}
          userEmail={session.user.email ?? ""}
          initialData={initialData}
          sealedQuery={sealedQuery}
        />
      </RealtimeRoot>
    </DirectionalPage>
  );
}

export default function EnvelopesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background">
          <Spinner className="size-6" />
        </div>
      }
    >
      <EnvelopesLoader />
    </Suspense>
  );
}

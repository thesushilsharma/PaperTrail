import { Suspense } from "react";
import { SigningSessionClient } from "@/components/signing-session-client";
import { Spinner } from "@/components/ui/spinner";

async function SigningLoader({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <SigningSessionClient token={token} />;
}

export default function SigningPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background">
          <Spinner className="size-6" />
        </div>
      }
    >
      <SigningLoader params={params} />
    </Suspense>
  );
}

import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { VerifyDocsClient } from "@/components/verify-docs-client";

export const metadata = {
  title: "Verify Document — PaperTrail",
  description:
    "Verify a PDF's SHA-256 fingerprint, Ed25519 seal, and hash-chained audit trail locally in your browser.",
};

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background">
          <Spinner className="size-6" />
        </div>
      }
    >
      <VerifyDocsClient />
    </Suspense>
  );
}

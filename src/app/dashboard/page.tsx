import { desc, eq } from "drizzle-orm";
import {
  ArrowRightIcon,
  FilePenLineIcon,
  SendIcon,
  ShieldCheckIcon,
  SignatureIcon,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { db } from "@/db";
import { auditEvents, docs, envelopeSigners, envelopes } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { shortHash } from "@/lib/crypto";

async function WorkspaceOverviewLoader() {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    redirect("/auth/sign-in");
  }

  const userId = session.user.id;
  const [userEnvelopes, userDocs, userSigners, recentEvents] =
    await Promise.all([
      db
        .select({
          id: envelopes.id,
          title: envelopes.title,
          status: envelopes.status,
          sealed_at: envelopes.sealed_at,
        })
        .from(envelopes)
        .where(eq(envelopes.owner_id, userId))
        .orderBy(desc(envelopes.updated_at))
        .limit(100),
      db
        .select({ id: docs.id })
        .from(docs)
        .where(eq(docs.owner_id, userId))
        .limit(100),
      db
        .select({ status: envelopeSigners.status })
        .from(envelopeSigners)
        .innerJoin(envelopes, eq(envelopes.id, envelopeSigners.envelope_id))
        .where(eq(envelopes.owner_id, userId)),
      db
        .select({
          id: auditEvents.id,
          envelope_id: auditEvents.envelope_id,
          action: auditEvents.action,
          actor_name: auditEvents.actor_name,
          pdf_sha256: auditEvents.pdf_sha256,
          created_at: auditEvents.created_at,
          envelope_title: envelopes.title,
        })
        .from(auditEvents)
        .innerJoin(envelopes, eq(envelopes.id, auditEvents.envelope_id))
        .where(eq(envelopes.owner_id, userId))
        .orderBy(desc(auditEvents.created_at))
        .limit(6),
    ]);

  const sealedCount = userEnvelopes.filter((e) => Boolean(e.sealed_at)).length;
  const pendingSigners = userSigners.filter(
    (s) => s.status !== "signed",
  ).length;

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4 pt-[env(safe-area-inset-top,0px)] sm:px-6">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-foreground"
          >
            <SignatureIcon className="size-5" aria-hidden="true" />
            <span className="font-heading text-lg font-semibold tracking-tight">
              PaperTrail
            </span>
          </Link>
          <Badge variant="outline">Dashboard</Badge>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            render={<Link href="/audit" />}
            nativeButton={false}
          >
            Audit Log
          </Button>
          <Button
            variant="ghost"
            size="sm"
            render={<Link href="/verify" />}
            nativeButton={false}
          >
            Verify
          </Button>
          <Button
            variant="ghost"
            size="sm"
            render={<Link href="/docs" />}
            nativeButton={false}
          >
            Docs
          </Button>
          <Button
            variant="outline"
            size="sm"
            render={<Link href="/envelopes" />}
            nativeButton={false}
          >
            Envelopes
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-heading text-3xl font-semibold tracking-tight">
            Workspace Overview
          </h1>
          <p className="text-sm text-muted-foreground">
            Signed in as {session.user.name || session.user.email}. Jump into
            drafts, signing envelopes, or cryptographic verification.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricCard label="Envelopes" value={userEnvelopes.length} />
          <MetricCard label="Sealed" value={sealedCount} />
          <MetricCard label="Pending Signers" value={pendingSigners} />
          <MetricCard label="Documents" value={userDocs.length} />
        </div>

        <div className="grid grid-cols-1 gap-px border border-border bg-border sm:grid-cols-3">
          <Link
            href="/envelopes"
            className="group flex flex-col gap-1.5 bg-card p-5 transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.99] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40"
          >
            <div className="flex items-center justify-between">
              <SendIcon
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <ArrowRightIcon
                className="size-3.5 text-muted-foreground transition-transform duration-150 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </div>
            <span className="font-heading text-base font-medium">
              Envelopes
            </span>
            <p className="text-xs text-muted-foreground">
              Send signing links, track status, and download audit certificates.
            </p>
          </Link>

          <Link
            href="/docs"
            className="group flex flex-col gap-1.5 bg-card p-5 transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.99] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40"
          >
            <div className="flex items-center justify-between">
              <FilePenLineIcon
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <ArrowRightIcon
                className="size-3.5 text-muted-foreground transition-transform duration-150 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </div>
            <span className="font-heading text-base font-medium">Docs</span>
            <p className="text-xs text-muted-foreground">
              Draft Word documents with versions and hand straight off to sign.
            </p>
          </Link>

          <Link
            href="/verify"
            className="group flex flex-col gap-1.5 bg-card p-5 transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.99] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40"
          >
            <div className="flex items-center justify-between">
              <ShieldCheckIcon
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <ArrowRightIcon
                className="size-3.5 text-muted-foreground transition-transform duration-150 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </div>
            <span className="font-heading text-base font-medium">Verify</span>
            <p className="text-xs text-muted-foreground">
              Verify PDF SHA-256 digests, Ed25519 seals, and audit chains.
            </p>
          </Link>
        </div>

        <Separator />

        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-sm font-semibold tracking-wider uppercase">
              Recent Activity
            </h2>
            <Button
              variant="ghost"
              size="xs"
              render={<Link href="/envelopes" />}
              nativeButton={false}
            >
              View All Envelopes
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </div>

          {recentEvents.length === 0 ? (
            <div className="border border-dashed border-border bg-card p-6 text-xs text-muted-foreground">
              No envelope activity yet. Create an envelope or convert a document
              from Docs to begin tracking events.
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-border border border-border bg-card">
              {recentEvents.map((ev) => (
                <Link
                  key={ev.id}
                  href={`/envelopes/${ev.envelope_id}`}
                  className="flex flex-wrap items-center justify-between gap-2 p-4 transition-colors [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Badge variant="outline" className="uppercase">
                      {ev.action}
                    </Badge>
                    <span className="truncate text-sm font-medium">
                      {ev.envelope_title}
                    </span>
                    <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                      {ev.actor_name}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[10px] text-muted-foreground tabular-nums">
                    <span>{shortHash(ev.pdf_sha256, 6, 4)}</span>
                    <time>
                      {new Date(ev.created_at)
                        .toISOString()
                        .slice(0, 16)
                        .replace("T", " ")}{" "}
                      UTC
                    </time>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: number }) {
  return (
    <Card size="sm">
      <CardHeader className="pb-1">
        <CardDescription className="text-[11px] font-semibold tracking-wider uppercase">
          {label}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <CardTitle className="font-heading text-2xl font-semibold tabular-nums">
          {value}
        </CardTitle>
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background">
          <Spinner className="size-6" />
        </div>
      }
    >
      <WorkspaceOverviewLoader />
    </Suspense>
  );
}

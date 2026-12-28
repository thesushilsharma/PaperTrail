import { desc, eq, inArray, or, sql } from "drizzle-orm";
import {
  ArrowRightIcon,
  FilePenLineIcon,
  HistoryIcon,
  SendIcon,
  ShieldCheckIcon,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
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
import { SuspenseReveal } from "@/components/view-transitions";
import { db } from "@/db";
import {
  docCollaborators,
  docs,
  envelopeSigners,
  envelopes,
  workspaceAuditEvents,
} from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { shortHash } from "@/lib/crypto";

async function WorkspaceOverviewLoader() {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    redirect("/auth/sign-in");
  }

  const userId = session.user.id;
  const normalizedEmail = (session.user.email ?? "").trim().toLowerCase();

  const [sharedEntries, userEnvelopes, userSigners, recentEvents] =
    await Promise.all([
      db
        .select({ doc_id: docCollaborators.doc_id })
        .from(docCollaborators)
        .where(
          normalizedEmail
            ? or(
                eq(docCollaborators.user_id, userId),
                sql`LOWER(${docCollaborators.email}) = ${normalizedEmail}`,
              )
            : eq(docCollaborators.user_id, userId),
        ),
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
        .select({ status: envelopeSigners.status })
        .from(envelopeSigners)
        .innerJoin(envelopes, eq(envelopes.id, envelopeSigners.envelope_id))
        .where(eq(envelopes.owner_id, userId)),
      db
        .select({
          id: workspaceAuditEvents.id,
          category: workspaceAuditEvents.category,
          resource_type: workspaceAuditEvents.resource_type,
          resource_id: workspaceAuditEvents.resource_id,
          resource_title: workspaceAuditEvents.resource_title,
          action: workspaceAuditEvents.action,
          outcome: workspaceAuditEvents.outcome,
          actor_name: workspaceAuditEvents.actor_name,
          sha256_after: workspaceAuditEvents.sha256_after,
          created_at: workspaceAuditEvents.created_at,
        })
        .from(workspaceAuditEvents)
        .where(eq(workspaceAuditEvents.owner_id, userId))
        .orderBy(
          desc(workspaceAuditEvents.sequence_number),
          desc(workspaceAuditEvents.created_at),
        )
        .limit(8),
    ]);

  const sharedDocIds = sharedEntries.map((e) => e.doc_id);
  const userDocs = await db
    .select({ id: docs.id })
    .from(docs)
    .where(
      sharedDocIds.length > 0
        ? or(eq(docs.owner_id, userId), inArray(docs.id, sharedDocIds))
        : eq(docs.owner_id, userId),
    )
    .limit(100);

  const sealedCount = userEnvelopes.filter((e) => Boolean(e.sealed_at)).length;
  const pendingSigners = userSigners.filter(
    (s) => s.status !== "signed",
  ).length;

  return (
    <SuspenseReveal>
      <div className="flex min-h-dvh flex-col bg-background text-foreground">
        <AppHeader
          contained
          authenticated
          actions={
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {session.user.name || session.user.email}
            </span>
          }
        />

        <main
          id="main-content"
          className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10"
        >
          <div className="flex flex-col gap-1.5">
            <h1 className="font-heading text-3xl font-semibold tracking-tight">
              Workspace Overview
            </h1>
            <p className="max-w-xl text-sm text-pretty text-muted-foreground">
              Manage drafts, signing envelopes, cryptographic verification, and
              your hash-chained audit trail from one place.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <MetricCard label="Envelopes" value={userEnvelopes.length} />
            <MetricCard label="Sealed" value={sealedCount} />
            <MetricCard label="Pending Signers" value={pendingSigners} />
            <MetricCard label="Documents" value={userDocs.length} />
          </div>

          <div className="grid grid-cols-1 gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
            <QuickTile
              href="/docs"
              icon={
                <FilePenLineIcon
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              }
              title="Docs"
              description="Draft Word files, share RBAC roles, and convert straight to PDF."
            />
            <QuickTile
              href="/envelopes"
              icon={
                <SendIcon
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              }
              title="Envelopes"
              description="Send signing links, track live status, and export certificates."
            />
            <QuickTile
              href="/audit"
              icon={
                <HistoryIcon
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              }
              title="Audit Log"
              description="Inspect PDF, Docs, and security events with CSV/JSON export."
            />
            <QuickTile
              href="/verify"
              icon={
                <ShieldCheckIcon
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              }
              title="Verify"
              description="Check SHA-256 digests and Ed25519 seals with zero upload."
            />
          </div>

          <Separator />

          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-heading text-sm font-semibold tracking-wider uppercase">
                Recent Workspace Activity
              </h2>
              <Button
                variant="ghost"
                size="xs"
                render={<Link href="/audit" />}
                nativeButton={false}
              >
                Full Audit Log
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            </div>

            {recentEvents.length === 0 ? (
              <div className="border border-dashed border-border bg-card p-6 text-xs text-muted-foreground">
                No workspace activity yet. Open Docs or create an envelope to
                start recording events.
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-border border border-border bg-card">
                {recentEvents.map((ev) => {
                  const href =
                    ev.resource_id && ev.resource_type === "envelope"
                      ? `/envelopes/${ev.resource_id}`
                      : ev.resource_id && ev.resource_type === "doc"
                        ? `/docs/${ev.resource_id}`
                        : "/audit";

                  return (
                    <Link
                      key={ev.id}
                      href={href}
                      transitionTypes={
                        ev.resource_id ? ["nav-forward"] : undefined
                      }
                      className="flex flex-wrap items-center justify-between gap-2 p-4 transition-colors duration-150 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge
                          variant={
                            ev.category === "security"
                              ? "destructive"
                              : ev.category === "doc"
                                ? "secondary"
                                : "outline"
                          }
                          className="uppercase"
                        >
                          {ev.category}
                        </Badge>
                        <Badge variant="outline" className="uppercase">
                          {ev.action.replaceAll("_", " ")}
                        </Badge>
                        <span className="truncate text-sm font-medium">
                          {ev.resource_title ?? ev.actor_name}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[10px] text-muted-foreground tabular-nums">
                        {ev.sha256_after && (
                          <span translate="no">
                            {shortHash(ev.sha256_after, 6, 4)}
                          </span>
                        )}
                        <time>
                          {new Date(ev.created_at)
                            .toISOString()
                            .slice(0, 16)
                            .replace("T", " ")}{" "}
                          UTC
                        </time>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      </div>
    </SuspenseReveal>
  );
}

function QuickTile({
  href,
  icon,
  title,
  description,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <Link
      href={href}
      className="group flex flex-col gap-1.5 bg-card p-5 transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.99] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40"
    >
      <div className="flex items-center justify-between">
        {icon}
        <ArrowRightIcon
          className="size-3.5 text-muted-foreground transition-transform duration-150 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </div>
      <span className="font-heading text-base font-medium">{title}</span>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {description}
      </p>
    </Link>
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

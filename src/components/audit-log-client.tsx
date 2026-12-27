"use client";

import {
  ChevronDownIcon,
  ChevronRightIcon,
  DownloadIcon,
  FileJsonIcon,
  RefreshCwIcon,
  SearchIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SignatureIcon,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import type {
  WorkspaceAuditCategory,
  WorkspaceAuditEventRow,
} from "@/db/schema";
import { shortHash } from "@/lib/crypto";
import { triggerBlobDownload } from "@/lib/pdf-export";

interface ChainStatus {
  valid: boolean;
  checkedCount: number;
  tipHash: string | null;
  brokenAtSequence: number | null;
}

interface AuditLogClientProps {
  initialEvents: WorkspaceAuditEventRow[];
  initialChain: ChainStatus;
}

type CategoryTab = "all" | WorkspaceAuditCategory;

function fmtUtc(value: Date | string): string {
  return `${new Date(value).toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

function formatActionLabel(action: string): string {
  return action.replaceAll("_", " ");
}

function csvCell(value: unknown): string {
  const s = String(value ?? "");
  return `"${s.replaceAll('"', '""')}"`;
}

export function AuditLogClient({
  initialEvents,
  initialChain,
}: AuditLogClientProps) {
  const [events, setEvents] = useState(initialEvents);
  const [chain, setChain] = useState(initialChain);
  const [category, setCategory] = useState<CategoryTab>("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const uniqueActions = useMemo(() => {
    const set = new Set<string>();
    for (const ev of events) {
      if (category === "all" || ev.category === category) {
        set.add(ev.action);
      }
    }
    return [...set].sort();
  }, [events, category]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (category !== "all" && ev.category !== category) return false;
      if (actionFilter !== "all" && ev.action !== actionFilter) return false;
      if (!q) return true;
      return (
        ev.action.toLowerCase().includes(q) ||
        ev.actor_name.toLowerCase().includes(q) ||
        ev.actor_email.toLowerCase().includes(q) ||
        (ev.resource_title ?? "").toLowerCase().includes(q) ||
        (ev.outcome ?? "").toLowerCase().includes(q) ||
        (ev.sha256_after ?? "").toLowerCase().includes(q) ||
        (ev.sha256_before ?? "").toLowerCase().includes(q)
      );
    });
  }, [events, category, actionFilter, search]);

  const counts = useMemo(
    () => ({
      total: events.length,
      envelope: events.filter((e) => e.category === "envelope").length,
      doc: events.filter((e) => e.category === "doc").length,
      security: events.filter((e) => e.category === "security").length,
    }),
    [events],
  );

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const res = await fetch("/api/audit?limit=300", { cache: "no-store" });
      if (!res.ok) {
        toast.add({ type: "error", title: "Could not refresh audit log" });
        return;
      }
      const data = (await res.json()) as {
        events: WorkspaceAuditEventRow[];
        chainVerification: ChainStatus;
      };
      setEvents(data.events);
      setChain(data.chainVerification);
      toast.add({ type: "success", title: "Audit log refreshed" });
    } catch {
      toast.add({ type: "error", title: "Network error" });
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  const handleExportJson = () => {
    const payload = {
      schema: "papertrail.workspace-audit/v1",
      exportedAtUtc: new Date().toISOString(),
      chainVerification: chain,
      eventCount: filtered.length,
      events: filtered,
    };
    triggerBlobDownload(
      JSON.stringify(payload, null, 2),
      `papertrail-audit-${new Date().toISOString().slice(0, 10)}.json`,
      "application/json",
    );
  };

  const handleExportCsv = () => {
    const header = [
      "sequence_number",
      "created_at_utc",
      "category",
      "action",
      "outcome",
      "resource_type",
      "resource_title",
      "resource_id",
      "actor_name",
      "actor_email",
      "ip_address",
      "sha256_before",
      "sha256_after",
      "entry_hash",
      "metadata",
    ];
    const rows = filtered.map((ev) => [
      ev.sequence_number,
      new Date(ev.created_at).toISOString(),
      ev.category,
      ev.action,
      ev.outcome ?? "",
      ev.resource_type,
      ev.resource_title ?? "",
      ev.resource_id ?? "",
      ev.actor_name,
      ev.actor_email,
      ev.ip_address ?? "",
      ev.sha256_before ?? "",
      ev.sha256_after ?? "",
      ev.entry_hash,
      ev.metadata ? JSON.stringify(ev.metadata) : "",
    ]);
    const csv = [header, ...rows]
      .map((line) => line.map(csvCell).join(","))
      .join("\n");
    triggerBlobDownload(
      csv,
      `papertrail-audit-${new Date().toISOString().slice(0, 10)}.csv`,
      "text/csv;charset=utf-8",
    );
  };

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
          <Badge variant="outline">Audit Log</Badge>
          <Badge
            variant={chain.valid ? "secondary" : "destructive"}
            className="hidden gap-1 sm:inline-flex"
          >
            {chain.valid ? (
              <ShieldCheckIcon className="size-3" aria-hidden="true" />
            ) : (
              <ShieldAlertIcon className="size-3" aria-hidden="true" />
            )}
            {chain.valid ? "Chain Intact" : "Chain Broken"}
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            render={<Link href="/dashboard" />}
            nativeButton={false}
          >
            Dashboard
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

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <h1 className="font-heading text-3xl font-semibold tracking-tight">
              Audit Log
            </h1>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Append-only, hash-chained record across PDF signing, Word
              collaboration sessions (view-only vs. edited), exports, and
              security denials.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRefreshing}
              onClick={() => void handleRefresh()}
            >
              {isRefreshing ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <RefreshCwIcon data-icon="inline-start" />
              )}
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
            >
              <DownloadIcon data-icon="inline-start" />
              CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportJson}
              disabled={filtered.length === 0}
            >
              <FileJsonIcon data-icon="inline-start" />
              JSON
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Total Events" value={counts.total} />
          <StatCard label="PDF & Signing" value={counts.envelope} />
          <StatCard label="Docs & Collab" value={counts.doc} />
          <StatCard label="Security & Checks" value={counts.security} />
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3">
          <Tabs
            value={category}
            onValueChange={(value) => {
              if (
                value === "all" ||
                value === "envelope" ||
                value === "doc" ||
                value === "security"
              ) {
                setCategory(value);
                setActionFilter("all");
              }
            }}
          >
            <TabsList>
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="envelope">PDF Sign</TabsTrigger>
              <TabsTrigger value="doc">Docs</TabsTrigger>
              <TabsTrigger value="security">Security</TabsTrigger>
            </TabsList>
          </Tabs>

          <Select
            value={actionFilter}
            onValueChange={(v) => setActionFilter(v ?? "all")}
          >
            <SelectTrigger className="w-52">
              <SelectValue placeholder="All actions" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">All actions</SelectItem>
                {uniqueActions.map((act) => (
                  <SelectItem key={act} value={act}>
                    {formatActionLabel(act)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          <div className="relative min-w-52 flex-1">
            <SearchIcon
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              aria-label="Search audit events"
              placeholder="Search title, actor, email, action, or hash…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 text-xs"
            />
          </div>
        </div>

        {/* Event Ledger */}
        {filtered.length === 0 ? (
          <Empty className="border border-dashed border-border bg-card py-14">
            <EmptyHeader>
              <EmptyTitle>No matching events</EmptyTitle>
              <EmptyDescription>
                Try clearing a filter, or create/open a document or envelope to
                record activity.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex flex-col divide-y divide-border border border-border bg-card">
            {filtered.map((ev) => {
              const isOpen = expandedId === ev.id;
              const resourceHref =
                ev.resource_id && ev.resource_type === "envelope"
                  ? `/envelopes/${ev.resource_id}`
                  : ev.resource_id && ev.resource_type === "doc"
                    ? `/docs/${ev.resource_id}`
                    : null;

              return (
                <div key={ev.id} className="flex flex-col">
                  <div className="flex flex-wrap items-start justify-between gap-3 p-4">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                          #{ev.sequence_number}
                        </span>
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
                          {formatActionLabel(ev.action)}
                        </Badge>
                        {ev.outcome && (
                          <Badge
                            variant={
                              ev.outcome === "denied"
                                ? "destructive"
                                : ev.outcome === "edited" ||
                                    ev.outcome === "authentic"
                                  ? "default"
                                  : "secondary"
                            }
                            className="uppercase"
                          >
                            {ev.outcome.replaceAll("_", " ")}
                          </Badge>
                        )}
                        {ev.resource_title &&
                          (resourceHref ? (
                            <Link
                              href={resourceHref}
                              className="truncate text-sm font-medium hover:underline"
                            >
                              {ev.resource_title}
                            </Link>
                          ) : (
                            <span className="truncate text-sm font-medium">
                              {ev.resource_title}
                            </span>
                          ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                        <span>
                          {ev.actor_name}
                          {ev.actor_email ? ` (${ev.actor_email})` : ""}
                        </span>
                        {ev.ip_address && <span>IP {ev.ip_address}</span>}
                        {ev.sha256_before && ev.sha256_after ? (
                          <span>
                            SHA {shortHash(ev.sha256_before, 6, 4)} →{" "}
                            {shortHash(ev.sha256_after, 6, 4)}
                          </span>
                        ) : ev.sha256_after ? (
                          <span>SHA {shortHash(ev.sha256_after, 6, 4)}</span>
                        ) : null}
                        <span>Entry {shortHash(ev.entry_hash, 6, 4)}</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <time className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {fmtUtc(ev.created_at)}
                      </time>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={isOpen ? "Hide details" : "Show details"}
                        onClick={() => setExpandedId(isOpen ? null : ev.id)}
                      >
                        {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
                      </Button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="border-t border-border bg-muted/30 px-4 py-3 font-mono text-[10px] text-muted-foreground">
                      <div className="flex flex-col gap-1">
                        <div>
                          <strong className="text-foreground">prev_hash</strong>
                          : {ev.prev_hash}
                        </div>
                        <div>
                          <strong className="text-foreground">
                            entry_hash
                          </strong>
                          : {ev.entry_hash}
                        </div>
                        {ev.user_agent && (
                          <div className="break-all">
                            <strong className="text-foreground">
                              user_agent
                            </strong>
                            : {ev.user_agent}
                          </div>
                        )}
                        {ev.metadata && (
                          <pre className="mt-1 overflow-x-auto border border-border bg-background p-2 text-[10px] text-foreground">
                            {JSON.stringify(ev.metadata, null, 2)}
                          </pre>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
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

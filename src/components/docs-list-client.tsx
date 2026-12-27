"use client";

import {
  ArrowRightIcon,
  FilePlusIcon,
  FileTextIcon,
  PlusIcon,
  SignatureIcon,
  Trash2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type { DocRow } from "@/db/schema";

export function DocsListClient({ initialDocs }: { initialDocs: DocRow[] }) {
  const router = useRouter();
  const [rows, setRows] = useState(initialDocs);
  const [isCreating, setIsCreating] = useState<"agreement" | "blank" | null>(
    null,
  );

  const handleCreate = async (template: "agreement" | "blank") => {
    setIsCreating(template);
    try {
      const res = await fetch("/api/docs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template }),
      });
      const payload = (await res.json()) as { doc?: DocRow; error?: string };
      if (!res.ok || !payload.doc) {
        toast.add({
          type: "error",
          title: "Could not create document",
          description: payload.error,
        });
        return;
      }
      router.push(`/docs/${payload.doc.id}`);
    } catch {
      toast.add({ type: "error", title: "Network error" });
    } finally {
      setIsCreating(null);
    }
  };

  const handleDelete = async (doc: DocRow) => {
    const res = await fetch(`/api/docs/${doc.id}`, { method: "DELETE" });
    if (res.ok) {
      setRows((prev) => prev.filter((item) => item.id !== doc.id));
      toast.add({ type: "info", title: `Deleted "${doc.title}"` });
    } else {
      toast.add({ type: "error", title: "Could not delete document" });
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-6">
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
          <Badge variant="outline">Phase 3 · Docs</Badge>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            render={<Link href="/" />}
            nativeButton={false}
          >
            Quick Sign
          </Button>
          <Button
            variant="outline"
            size="sm"
            render={<Link href="/dashboard" />}
            nativeButton={false}
          >
            Envelopes
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <h1 className="font-heading text-3xl font-semibold tracking-tight">
              Documents
            </h1>
            <p className="text-sm text-muted-foreground">
              Draft agreements with margin ruler, headers/footers, comments,
              track changes, and version snapshots—then convert straight to PDF
              for Phase 2 signing.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isCreating !== null}
              onClick={() => void handleCreate("blank")}
            >
              {isCreating === "blank" ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <FilePlusIcon data-icon="inline-start" />
              )}
              Blank Doc
            </Button>
            <Button
              type="button"
              disabled={isCreating !== null}
              onClick={() => void handleCreate("agreement")}
            >
              {isCreating === "agreement" ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <PlusIcon data-icon="inline-start" />
              )}
              Agreement Template
            </Button>
          </div>
        </div>

        {rows.length === 0 ? (
          <Empty className="border border-dashed border-border bg-card py-14">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileTextIcon />
              </EmptyMedia>
              <EmptyTitle>No documents yet</EmptyTitle>
              <EmptyDescription>
                Start from our Services &amp; NDA agreement template or a blank
                document.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                type="button"
                onClick={() => void handleCreate("agreement")}
              >
                <PlusIcon data-icon="inline-start" />
                Create Agreement Draft
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="flex flex-col gap-3">
            {rows.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-4 border border-border bg-card p-5 transition-colors hover:border-foreground/30"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/docs/${doc.id}`}
                      className="font-heading truncate text-lg font-medium hover:underline"
                    >
                      {doc.title}
                    </Link>
                    <Badge variant="outline" className="uppercase">
                      {doc.page_size}
                    </Badge>
                    {doc.track_changes_enabled && (
                      <Badge variant="secondary">Suggesting</Badge>
                    )}
                    {doc.last_envelope_id && (
                      <Link
                        href={`/dashboard/${doc.last_envelope_id}`}
                        className="text-[11px] font-medium text-foreground underline underline-offset-4"
                      >
                        Sent to Signing
                      </Link>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    Margins {doc.margin_left}px / {doc.margin_right}px · Updated{" "}
                    {new Date(doc.updated_at)
                      .toISOString()
                      .slice(0, 16)
                      .replace("T", " ")}{" "}
                    UTC
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    render={<Link href={`/docs/${doc.id}`} />}
                    nativeButton={false}
                  >
                    Open Editor
                    <ArrowRightIcon data-icon="inline-end" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${doc.title}`}
                    onClick={() => void handleDelete(doc)}
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

"use client";

import {
  ArrowRightIcon,
  FilePlusIcon,
  FileTextIcon,
  FileUpIcon,
  PlusIcon,
  SignatureIcon,
  Trash2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import type { DocRole, DocRow } from "@/db/schema";
import { formatBytes } from "@/lib/crypto";

export type DocListItem = DocRow & { access_role?: DocRole };

export function DocsListClient({
  initialDocs,
}: {
  initialDocs: DocListItem[];
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rows, setRows] = useState(initialDocs);
  const [isCreating, setIsCreating] = useState<
    "agreement" | "blank" | "upload" | null
  >(null);
  const [pendingDelete, setPendingDelete] = useState<DocRow | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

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

  const handleUploadDocx = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".docx")) {
      toast.add({
        type: "error",
        title: "Unsupported file type",
        description: "Please upload a Microsoft Word (.docx) file.",
      });
      return;
    }

    setIsCreating("upload");
    try {
      const formData = new FormData();
      formData.set("file", file);
      const res = await fetch("/api/docs", {
        method: "POST",
        body: formData,
      });
      const payload = (await res.json()) as { doc?: DocRow; error?: string };
      if (!res.ok || !payload.doc) {
        toast.add({
          type: "error",
          title: "Upload failed",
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
    setIsDeleting(true);
    const previous = rows;
    setRows((prev) => prev.filter((item) => item.id !== doc.id));
    setPendingDelete(null);
    try {
      const res = await fetch(`/api/docs/${doc.id}`, { method: "DELETE" });
      if (res.ok) {
        toast.add({ type: "info", title: `Deleted "${doc.title}"` });
      } else {
        setRows(previous);
        toast.add({ type: "error", title: "Could not delete document" });
      }
    } catch {
      setRows(previous);
      toast.add({ type: "error", title: "Network error" });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <input
        ref={fileInputRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        onChange={(e) => {
          const selected = e.target.files?.[0];
          if (selected) void handleUploadDocx(selected);
          e.target.value = "";
        }}
      />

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
          <Badge variant="outline">Docs</Badge>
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
            render={<Link href="/" />}
            nativeButton={false}
          >
            Quick Sign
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

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <h1 className="font-heading text-3xl font-semibold tracking-tight">
              Documents
            </h1>
            <p className="text-sm text-muted-foreground">
              Open real Word (.docx) files or start from a template. Track
              changes, add comments, save versions, and send straight to
              signing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isCreating !== null}
              onClick={() => fileInputRef.current?.click()}
            >
              {isCreating === "upload" ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <FileUpIcon data-icon="inline-start" />
              )}
              Upload .docx
            </Button>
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
                Upload an existing Microsoft Word (.docx) contract or start from
                our Agreement template.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <FileUpIcon data-icon="inline-start" />
                  Upload .docx
                </Button>
                <Button
                  type="button"
                  onClick={() => void handleCreate("agreement")}
                >
                  <PlusIcon data-icon="inline-start" />
                  New Agreement
                </Button>
              </div>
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
                    <Badge variant="outline">.docx</Badge>
                    {doc.access_role && doc.access_role !== "owner" && (
                      <Badge variant="secondary" className="uppercase">
                        {doc.access_role}
                      </Badge>
                    )}
                    {doc.last_envelope_id && (
                      <Link
                        href={`/envelopes/${doc.last_envelope_id}`}
                        className="text-[11px] font-medium text-foreground underline underline-offset-4"
                      >
                        Sent to Signing
                      </Link>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {doc.file_size > 0
                      ? `${formatBytes(doc.file_size)} · `
                      : ""}
                    Updated{" "}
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
                  {(!doc.access_role || doc.access_role === "owner") && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete ${doc.title}`}
                      onClick={() => setPendingDelete(doc)}
                    >
                      <Trash2Icon />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      <AlertDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Document?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes{" "}
              <strong className="text-foreground">
                {pendingDelete?.title}
              </strong>{" "}
              and its saved version snapshots. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isDeleting}
              onClick={() => {
                if (pendingDelete) void handleDelete(pendingDelete);
              }}
            >
              {isDeleting && <Spinner data-icon="inline-start" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

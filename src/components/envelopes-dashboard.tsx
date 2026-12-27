"use client";

import type { SealedLiveQuery } from "@neon/realtime/client";
import { useLiveQuery } from "@neon/realtime-react";
import {
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  FileTextIcon,
  LogOutIcon,
  PlusIcon,
  RadioIcon,
  SignatureIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type { EnvelopeRow, SignerRole } from "@/db/schema";
import { authClient } from "@/lib/auth/client";
import { formatBytes, shortHash } from "@/lib/crypto";
import { createSampleAgreementPdf } from "@/lib/sample-pdf";

interface SignerDraft {
  id: string;
  name: string;
  email: string;
  role: SignerRole;
}

interface GeneratedLink {
  signerId: string;
  name: string;
  email: string;
  role: string;
  signingUrl: string;
}

interface EnvelopesDashboardProps {
  userId: string;
  userName: string;
  userEmail: string;
  initialData: EnvelopeRow[];
  sealedQuery: SealedLiveQuery<EnvelopeRow>;
}

let dashboardSignedOut = false;

export function EnvelopesDashboard({
  userId,
  userName,
  userEmail,
  initialData,
  sealedQuery,
}: EnvelopesDashboardProps) {
  const [query] = useState(sealedQuery);
  const refreshQuery = useCallback(async () => {
    if (dashboardSignedOut) {
      throw new Error("Signed out");
    }
    const res = await fetch("/api/envelopes/live", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    if (res.status === 401) {
      dashboardSignedOut = true;
      window.location.reload();
      throw new Error("Signed out");
    }
    if (!res.ok) {
      throw new Error(`Could not refresh live query (${res.status})`);
    }
    return (await res.json()) as SealedLiveQuery<EnvelopeRow>;
  }, [userId]);

  const { data, status, utils } = useLiveQuery(query, {
    initialData,
    refreshQuery,
  });

  const rows = data ?? initialData;

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [signers, setSigners] = useState<SignerDraft[]>([
    { id: "s1", name: "", email: "", role: "signer" },
  ]);
  const [isCreating, setIsCreating] = useState(false);
  const [createdLinks, setCreatedLinks] = useState<{
    envelopeTitle: string;
    envelopeId: string;
    links: GeneratedLink[];
  } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<EnvelopeRow | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleSignOut = async () => {
    await authClient.signOut();
    window.location.assign("/auth/sign-in");
  };

  const handleAttachSample = async () => {
    const bytes = await createSampleAgreementPdf();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const sampleFile = new File([copy.buffer], "PaperTrail-Sample-NDA.pdf", {
      type: "application/pdf",
    });
    setPdfFile(sampleFile);
    if (!title.trim()) {
      setTitle("Mutual Non-Disclosure Agreement");
    }
  };

  const handleAddSignerRow = () => {
    setSigners((prev) => [
      ...prev,
      { id: crypto.randomUUID(), name: "", email: "", role: "signer" },
    ]);
  };

  const handleCreateEnvelope = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (!pdfFile) {
      toast.add({
        type: "warning",
        title: "Attach a PDF first",
        description: "Upload a PDF file or generate the sample NDA.",
      });
      return;
    }

    const validSigners = signers
      .filter((s) => s.name.trim() && s.email.trim())
      .map((s) => ({
        name: s.name.trim(),
        email: s.email.trim(),
        role: s.role,
      }));

    setIsCreating(true);
    try {
      const formData = new FormData();
      formData.set("file", pdfFile);
      formData.set(
        "title",
        title.trim() || pdfFile.name.replace(/\.pdf$/i, ""),
      );
      formData.set("signers", JSON.stringify(validSigners));

      const res = await fetch("/api/envelopes", {
        method: "POST",
        body: formData,
      });

      if (res.status === 401) {
        window.location.assign("/auth/sign-in");
        return;
      }

      const payload = (await res.json()) as {
        error?: string;
        envelope?: EnvelopeRow;
        signingLinks?: GeneratedLink[];
        txid?: string;
      };

      if (!res.ok || !payload.envelope) {
        toast.add({
          type: "error",
          title: "Could not create envelope",
          description: payload.error || "Please try again.",
        });
        return;
      }

      if (payload.txid) {
        void utils.awaitTxId(payload.txid, 8000).catch(() => {});
      }

      setCreateOpen(false);
      setTitle("");
      setPdfFile(null);
      setSigners([
        { id: crypto.randomUUID(), name: "", email: "", role: "signer" },
      ]);

      if (payload.signingLinks && payload.signingLinks.length > 0) {
        setCreatedLinks({
          envelopeTitle: payload.envelope.title,
          envelopeId: payload.envelope.id,
          links: payload.signingLinks,
        });
      }

      toast.add({
        type: "success",
        title: `Envelope "${payload.envelope.title}" created`,
      });
    } catch (error) {
      toast.add({
        type: "error",
        title: "Upload failed",
        description: error instanceof Error ? error.message : "Network error.",
      });
    } finally {
      setIsCreating(false);
    }
  };

  const handleDeleteEnvelope = async (envelope: EnvelopeRow) => {
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/envelopes/${envelope.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        toast.add({ type: "error", title: "Could not delete envelope" });
        return;
      }
      setPendingDelete(null);
      toast.add({ type: "info", title: `Deleted "${envelope.title}"` });
    } catch {
      toast.add({ type: "error", title: "Network error" });
    } finally {
      setIsDeleting(false);
    }
  };

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      window.setTimeout(() => setCopiedUrl(null), 1600);
      toast.add({ type: "success", title: "Signing link copied" });
    } catch {
      toast.add({ type: "error", title: "Clipboard unavailable" });
    }
  };

  const counts = {
    total: rows.length,
    sent: rows.filter((r) => r.status === "sent").length,
    completed: rows.filter((r) => r.status === "completed").length,
    draft: rows.filter((r) => r.status === "draft").length,
  };

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      {/* Header */}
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
          <Badge variant="outline">Envelopes</Badge>
          <Badge
            variant={status === "live" ? "secondary" : "outline"}
            aria-live="polite"
            className="hidden min-w-18 justify-center gap-1 sm:inline-flex"
          >
            <RadioIcon className="size-3" aria-hidden="true" />
            <span
              className={
                status !== "live" && status !== "error" ? "shimmer" : undefined
              }
            >
              {status === "live"
                ? "Live"
                : status === "error"
                  ? "Offline"
                  : "Syncing"}
            </span>
          </Badge>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-muted-foreground md:inline">
            {userName || userEmail}
          </span>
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
            variant="outline"
            size="sm"
            render={<Link href="/docs" />}
            nativeButton={false}
          >
            Docs
          </Button>
          <Button
            variant="outline"
            size="sm"
            render={<Link href="/" />}
            nativeButton={false}
          >
            Quick Sign
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void handleSignOut()}
          >
            <LogOutIcon data-icon="inline-start" />
            Sign Out
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-10">
        {/* Heading + CTA */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <h1 className="font-heading text-3xl font-semibold tracking-tight">
              Envelopes
            </h1>
            <p className="text-sm text-muted-foreground">
              Upload PDFs, share signing links, and track signer status and
              audit trails in real time.
            </p>
          </div>
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <PlusIcon data-icon="inline-start" />
            New Envelope
          </Button>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Total" value={counts.total} />
          <StatCard label="Draft" value={counts.draft} />
          <StatCard label="Sent" value={counts.sent} />
          <StatCard label="Completed" value={counts.completed} />
        </div>

        <Separator />

        {/* Envelope List */}
        {rows.length === 0 ? (
          <Empty className="border border-dashed border-border bg-card py-14">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileTextIcon />
              </EmptyMedia>
              <EmptyTitle>No envelopes yet</EmptyTitle>
              <EmptyDescription>
                Upload a PDF and add signers to generate shareable signing links
                with an immutable audit trail.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button type="button" onClick={() => setCreateOpen(true)}>
                <PlusIcon data-icon="inline-start" />
                Create First Envelope
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="flex flex-col gap-3">
            {rows.map((envelope) => (
              <div
                key={envelope.id}
                className="flex flex-wrap items-center justify-between gap-4 border border-border bg-card p-5 transition-colors hover:border-foreground/30"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/envelopes/${envelope.id}`}
                      className="font-heading truncate text-lg font-medium text-foreground hover:underline"
                    >
                      {envelope.title}
                    </Link>
                    <StatusBadge status={envelope.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                    <span className="truncate">{envelope.file_name}</span>
                    <span>·</span>
                    <span>{envelope.page_count}p</span>
                    <span>·</span>
                    <span>{formatBytes(envelope.file_size)}</span>
                    <span>·</span>
                    <span>
                      SHA-256{" "}
                      {shortHash(
                        envelope.signed_sha256 ?? envelope.original_sha256,
                        8,
                        6,
                      )}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    render={<Link href={`/envelopes/${envelope.id}`} />}
                    nativeButton={false}
                  >
                    Manage
                    <ArrowRightIcon data-icon="inline-end" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${envelope.title}`}
                    onClick={() => setPendingDelete(envelope)}
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* New Envelope Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>New Signing Envelope</DialogTitle>
            <DialogDescription>
              Your PDF is stored privately and hashed server-side. Raw signing
              links are shown once after creation.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => void handleCreateEnvelope(e)}
            className="flex flex-col gap-5"
          >
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="env-title">Envelope Title</FieldLabel>
                <Input
                  id="env-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Mutual Non-Disclosure Agreement"
                />
              </Field>

              <Field>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor="env-file">PDF Document</FieldLabel>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => void handleAttachSample()}
                  >
                    Use Sample NDA
                  </Button>
                </div>
                <Input
                  id="env-file"
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => {
                    const selected = e.target.files?.[0] ?? null;
                    setPdfFile(selected);
                    if (selected && !title.trim()) {
                      setTitle(selected.name.replace(/\.pdf$/i, ""));
                    }
                  }}
                />
                {pdfFile && (
                  <Attachment
                    className="w-full"
                    size="sm"
                    state={isCreating ? "uploading" : "done"}
                  >
                    <AttachmentMedia variant="icon">
                      {isCreating ? <Spinner /> : <FileTextIcon />}
                    </AttachmentMedia>
                    <AttachmentContent>
                      <AttachmentTitle>{pdfFile.name}</AttachmentTitle>
                      <AttachmentDescription className="font-mono tabular-nums">
                        {isCreating
                          ? "Uploading & computing SHA-256…"
                          : `PDF · ${formatBytes(pdfFile.size)}`}
                      </AttachmentDescription>
                    </AttachmentContent>
                    <AttachmentActions>
                      <AttachmentAction
                        disabled={isCreating}
                        aria-label={`Remove ${pdfFile.name}`}
                        onClick={() => setPdfFile(null)}
                      >
                        <XIcon />
                      </AttachmentAction>
                    </AttachmentActions>
                  </Attachment>
                )}
              </Field>
            </FieldGroup>

            <Separator />

            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Recipients (Optional)
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={handleAddSignerRow}
                >
                  <PlusIcon data-icon="inline-start" />
                  Add Recipient
                </Button>
              </div>

              <div className="flex flex-col gap-2">
                {signers.map((signer, index) => (
                  <div
                    key={signer.id}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto_auto]"
                  >
                    <Input
                      aria-label={`Signer ${index + 1} name`}
                      placeholder="Full name"
                      value={signer.name}
                      onChange={(e) =>
                        setSigners((prev) =>
                          prev.map((item) =>
                            item.id === signer.id
                              ? { ...item, name: e.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                    <Input
                      aria-label={`Signer ${index + 1} email`}
                      type="email"
                      placeholder="email@domain.com"
                      value={signer.email}
                      onChange={(e) =>
                        setSigners((prev) =>
                          prev.map((item) =>
                            item.id === signer.id
                              ? { ...item, email: e.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                    <Select
                      value={signer.role}
                      onValueChange={(value) => {
                        if (!value) return;
                        setSigners((prev) =>
                          prev.map((item) =>
                            item.id === signer.id
                              ? { ...item, role: value as SignerRole }
                              : item,
                          ),
                        );
                      }}
                    >
                      <SelectTrigger
                        aria-label={`Signer ${index + 1} role`}
                        className="w-28"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value="signer">Signer</SelectItem>
                          <SelectItem value="reviewer">Reviewer</SelectItem>
                          <SelectItem value="editor">Editor</SelectItem>
                          <SelectItem value="viewer">Viewer</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={signers.length === 1}
                      aria-label="Remove recipient"
                      onClick={() =>
                        setSigners((prev) =>
                          prev.filter((item) => item.id !== signer.id),
                        )
                      }
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isCreating}>
                {isCreating && <Spinner data-icon="inline-start" />}
                Create Envelope
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* One-time Shareable Signing Links Dialog */}
      <Dialog
        open={Boolean(createdLinks)}
        onOpenChange={(open) => !open && setCreatedLinks(null)}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Shareable Signing Links</DialogTitle>
            <DialogDescription>
              Copy these links now—only SHA-256 token hashes are stored in
              Postgres. You can rotate any link later from the envelope page.
            </DialogDescription>
          </DialogHeader>

          {createdLinks && (
            <div className="flex flex-col gap-3">
              <Alert>
                <AlertTitle>{createdLinks.envelopeTitle}</AlertTitle>
                <AlertDescription>
                  Share each recipient&apos;s unique URL directly. Opening the
                  link logs a <code className="font-mono text-xs">viewed</code>{" "}
                  audit event automatically.
                </AlertDescription>
              </Alert>

              {createdLinks.links.map((link) => (
                <div
                  key={link.signerId}
                  className="flex flex-col gap-2 border border-border bg-muted/40 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-xs font-semibold">
                        {link.name}
                      </span>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {link.email} · {link.role}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void copyLink(link.signingUrl)}
                      >
                        {copiedUrl === link.signingUrl ? (
                          <CheckIcon data-icon="inline-start" />
                        ) : (
                          <CopyIcon data-icon="inline-start" />
                        )}
                        Copy
                      </Button>
                      <Button
                        size="xs"
                        render={
                          // biome-ignore lint/a11y/useAnchorContent: Base UI injects Button children into render element
                          <a
                            href={link.signingUrl}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Open signing link for ${link.name}`}
                          />
                        }
                        nativeButton={false}
                      >
                        Open
                      </Button>
                    </div>
                  </div>
                  <code className="break-all font-mono text-[10px] text-muted-foreground">
                    {link.signingUrl}
                  </code>
                </div>
              ))}
            </div>
          )}

          <DialogFooter>
            {createdLinks && (
              <Button
                variant="outline"
                render={<Link href={`/envelopes/${createdLinks.envelopeId}`} />}
                nativeButton={false}
              >
                View Audit Trail
              </Button>
            )}
            <Button type="button" onClick={() => setCreatedLinks(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Envelope?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes{" "}
              <strong className="text-foreground">
                {pendingDelete?.title}
              </strong>
              , its signing links, stored PDFs, and audit trail events. This
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isDeleting}
              onClick={() => {
                if (pendingDelete) void handleDeleteEnvelope(pendingDelete);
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

export function StatusBadge({ status }: { status: string }) {
  if (status === "completed" || status === "signed") {
    return <Badge variant="default">{status}</Badge>;
  }
  if (status === "sent" || status === "viewed") {
    return <Badge variant="secondary">{status}</Badge>;
  }
  return <Badge variant="outline">{status}</Badge>;
}

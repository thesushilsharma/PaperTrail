"use client";

import type { SealedLiveQuery } from "@neon/realtime/client";
import { useLiveQuery } from "@neon/realtime-react";
import {
  ArrowLeftIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  KeyRoundIcon,
  LinkIcon,
  PlusIcon,
  RadioIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SignatureIcon,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useState, ViewTransition } from "react";
import { StatusBadge } from "@/components/envelopes-dashboard";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import type { AuditEventRow, EnvelopeRow, SignerRole } from "@/db/schema";
import { formatBytes, shortHash } from "@/lib/crypto";
import type { AuditChainVerification } from "@/lib/crypto-seal";
import { getRoleSummaryList } from "@/lib/rbac";

export type SafeSignerRow = {
  id: string;
  envelope_id: string;
  name: string;
  email: string;
  role: SignerRole;
  status: "pending" | "viewed" | "signed";
  expires_at?: Date | null;
  viewed_at: Date | null;
  signed_at: Date | null;
  created_at: Date;
};

interface EnvelopeDetailClientProps {
  userId: string;
  envelope: EnvelopeRow;
  originalUrl: string | null;
  signedUrl: string | null;
  initialSigners: SafeSignerRow[];
  signersSealed: SealedLiveQuery<SafeSignerRow>;
  initialAudit: AuditEventRow[];
  auditSealed: SealedLiveQuery<AuditEventRow>;
  initialChainVerification: AuditChainVerification;
  initialSealVerification: { sealed: boolean; valid: boolean; reason?: string };
}

let detailSignedOut = false;

export function EnvelopeDetailClient({
  userId,
  envelope,
  originalUrl,
  signedUrl,
  initialSigners,
  signersSealed,
  initialAudit,
  auditSealed,
  initialChainVerification,
  initialSealVerification,
}: EnvelopeDetailClientProps) {
  const [sQuery] = useState(signersSealed);
  const [aQuery] = useState(auditSealed);

  const fetchSealedPair = useCallback(async () => {
    if (detailSignedOut) {
      throw new Error("Signed out");
    }
    const res = await fetch(`/api/envelopes/${envelope.id}/live`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    if (res.status === 401) {
      detailSignedOut = true;
      window.location.reload();
      throw new Error("Signed out");
    }
    if (!res.ok) throw new Error(`Refresh failed (${res.status})`);
    return (await res.json()) as {
      signersSealed: SealedLiveQuery<SafeSignerRow>;
      auditSealed: SealedLiveQuery<AuditEventRow>;
    };
  }, [envelope.id, userId]);

  const refreshSigners = useCallback(
    async () => (await fetchSealedPair()).signersSealed,
    [fetchSealedPair],
  );
  const refreshAudit = useCallback(
    async () => (await fetchSealedPair()).auditSealed,
    [fetchSealedPair],
  );

  const signersLive = useLiveQuery(sQuery, {
    initialData: initialSigners,
    refreshQuery: refreshSigners,
  });
  const auditLive = useLiveQuery(aQuery, {
    initialData: initialAudit,
    refreshQuery: refreshAudit,
  });

  const signers = signersLive.data ?? initialSigners;
  const auditEvents = auditLive.data ?? initialAudit;
  const latestSha256 = envelope.signed_sha256 ?? envelope.original_sha256;
  const roleSummaries = getRoleSummaryList();

  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<SignerRole>("signer");
  const [isSending, setIsSending] = useState(false);
  const [revealedLink, setRevealedLink] = useState<{
    name: string;
    email: string;
    signingUrl: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
      toast.add({ type: "success", title: "Copied to clipboard" });
    } catch {
      toast.add({ type: "error", title: "Clipboard unavailable" });
    }
  };

  const handleAddSigner = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSending(true);
    try {
      const res = await fetch(`/api/envelopes/${envelope.id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "add_signer",
          name: name.trim(),
          email: email.trim(),
          role,
        }),
      });
      const payload = (await res.json()) as {
        error?: string;
        signingLink?: { name: string; email: string; signingUrl: string };
        txid?: string;
      };
      if (!res.ok || !payload.signingLink) {
        toast.add({
          type: "error",
          title: "Could not add recipient",
          description: payload.error || "Please check the fields.",
        });
        return;
      }
      if (payload.txid) {
        void signersLive.utils.awaitTxId(payload.txid, 8000).catch(() => {});
      }
      setAddOpen(false);
      setName("");
      setEmail("");
      setRevealedLink(payload.signingLink);
    } catch {
      toast.add({ type: "error", title: "Network error" });
    } finally {
      setIsSending(false);
    }
  };

  const handleRotateLink = async (signerId: string) => {
    try {
      const res = await fetch(`/api/envelopes/${envelope.id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "rotate_link", signerId }),
      });
      const payload = (await res.json()) as {
        error?: string;
        signingLink?: { name: string; email: string; signingUrl: string };
      };
      if (!res.ok || !payload.signingLink) {
        toast.add({
          type: "error",
          title: "Could not rotate link",
          description: payload.error,
        });
        return;
      }
      setRevealedLink(payload.signingLink);
      toast.add({ type: "success", title: "New signing link generated" });
    } catch {
      toast.add({ type: "error", title: "Network error" });
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4 pt-[env(safe-area-inset-top,0px)] sm:px-6">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            render={<Link href="/envelopes" transitionTypes={["nav-back"]} />}
            nativeButton={false}
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Envelopes
          </Button>
          <Separator orientation="vertical" className="h-5" />
          <Link
            href="/"
            className="hidden items-center gap-1.5 text-foreground sm:inline-flex"
          >
            <SignatureIcon className="size-4" aria-hidden="true" />
            <span className="font-heading text-base font-semibold">
              PaperTrail
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <Badge
            variant={auditLive.status === "live" ? "secondary" : "outline"}
            aria-live="polite"
            className="min-w-24 justify-center"
          >
            <RadioIcon className="mr-1 size-3" aria-hidden="true" />
            <span
              className={auditLive.status !== "live" ? "shimmer" : undefined}
            >
              {auditLive.status === "live" ? "Live Audit" : "Syncing"}
            </span>
          </Badge>
          <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
            <PlusIcon data-icon="inline-start" />
            Add Signer
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-6 py-10">
        {/* Title & Status */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <ViewTransition
                name={`envelope-title-${envelope.id}`}
                share="text-morph"
                default="none"
              >
                <h1 className="font-heading text-3xl font-semibold tracking-tight">
                  {envelope.title}
                </h1>
              </ViewTransition>
              <StatusBadge status={envelope.status} />
            </div>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {envelope.file_name} · {envelope.page_count} pages ·{" "}
              {formatBytes(envelope.file_size)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              render={
                <Link
                  href={`/verify?sha256=${encodeURIComponent(latestSha256)}`}
                />
              }
              nativeButton={false}
            >
              <ShieldCheckIcon data-icon="inline-start" />
              Verify
            </Button>
            <Button
              variant="outline"
              size="sm"
              render={
                // biome-ignore lint/a11y/useAnchorContent: Base UI injects Button children into render element
                <a
                  href={`/api/envelopes/${envelope.id}/certificate`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Download audit certificate PDF"
                />
              }
              nativeButton={false}
            >
              <ShieldCheckIcon data-icon="inline-start" />
              Certificate PDF
            </Button>
            {originalUrl && (
              <Button
                variant="outline"
                size="sm"
                render={
                  // biome-ignore lint/a11y/useAnchorContent: Base UI injects Button children into render element
                  <a
                    href={originalUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Download original PDF"
                  />
                }
                nativeButton={false}
              >
                <DownloadIcon data-icon="inline-start" />
                Original PDF
              </Button>
            )}
            {signedUrl && (
              <Button
                size="sm"
                render={
                  // biome-ignore lint/a11y/useAnchorContent: Base UI injects Button children into render element
                  <a
                    href={signedUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Download signed PDF"
                  />
                }
                nativeButton={false}
              >
                <DownloadIcon data-icon="inline-start" />
                Signed PDF
              </Button>
            )}
          </div>
        </div>

        {/* Integrity Card */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheckIcon className="size-4" aria-hidden="true" />
              <CardTitle className="font-heading text-sm tracking-wider uppercase">
                Cryptographic Fingerprints (SHA-256)
              </CardTitle>
            </div>
            <CardDescription>
              Computed server-side over the raw PDF bytes stored privately for
              this envelope.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Original
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    void copyText(envelope.original_sha256, "orig")
                  }
                >
                  {copiedKey === "orig" ? (
                    <CheckIcon data-icon="inline-start" />
                  ) : (
                    <CopyIcon data-icon="inline-start" />
                  )}
                  Copy
                </Button>
              </div>
              <code className="break-all border border-border bg-muted/40 p-2 font-mono text-[11px] tabular-nums">
                {envelope.original_sha256}
              </code>
            </div>

            {envelope.signed_sha256 && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Latest Signed Version
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() =>
                      void copyText(envelope.signed_sha256 ?? "", "signed")
                    }
                  >
                    {copiedKey === "signed" ? (
                      <CheckIcon data-icon="inline-start" />
                    ) : (
                      <CopyIcon data-icon="inline-start" />
                    )}
                    Copy
                  </Button>
                </div>
                <code className="break-all border border-border bg-muted/40 p-2 font-mono text-[11px] tabular-nums">
                  {envelope.signed_sha256}
                </code>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Seal & Audit Chain Summary */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRoundIcon className="size-4" aria-hidden="true" />
                  <CardTitle className="font-heading text-sm tracking-wider uppercase">
                    Ed25519 Cryptographic Seal
                  </CardTitle>
                </div>
                <Badge
                  variant={
                    !initialSealVerification.sealed
                      ? "outline"
                      : initialSealVerification.valid
                        ? "default"
                        : "destructive"
                  }
                >
                  {!initialSealVerification.sealed
                    ? "Pending"
                    : initialSealVerification.valid
                      ? "Valid"
                      : "Invalid"}
                </Badge>
              </div>
              <CardDescription>
                Asymmetric seal over document hashes, signers, and audit tip.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Key ID</span>
                <span className="font-mono">
                  {envelope.seal_key_id ?? "Awaiting completion"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Sealed At</span>
                <span className="font-mono tabular-nums">
                  {envelope.sealed_at
                    ? `${new Date(envelope.sealed_at).toISOString().slice(0, 19).replace("T", " ")} UTC`
                    : "—"}
                </span>
              </div>
              {envelope.seal_signature && (
                <code className="break-all border border-border bg-muted/40 p-2 font-mono text-[10px]">
                  {envelope.seal_signature.slice(0, 28)}…
                  {envelope.seal_signature.slice(-12)}
                </code>
              )}
              <a
                href="/.well-known/papertrail-keys.json"
                target="_blank"
                rel="noreferrer"
                className="inline-flex w-fit items-center gap-1 pt-0.5 text-[11px] font-medium underline underline-offset-4 hover:text-muted-foreground"
              >
                Public Key Registry
                <ExternalLinkIcon className="size-3" aria-hidden="true" />
              </a>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <LinkIcon className="size-4" aria-hidden="true" />
                  <CardTitle className="font-heading text-sm tracking-wider uppercase">
                    Audit Chain Integrity
                  </CardTitle>
                </div>
                <Badge
                  variant={
                    initialChainVerification.valid ? "default" : "destructive"
                  }
                >
                  {initialChainVerification.valid ? (
                    <ShieldCheckIcon className="mr-1 size-3" />
                  ) : (
                    <ShieldAlertIcon className="mr-1 size-3" />
                  )}
                  {initialChainVerification.valid ? "Intact" : "Tampered"}
                </Badge>
              </div>
              <CardDescription>
                Hash-chained append-only ledger protected by database update
                guards.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Linked Entries</span>
                <span className="font-mono tabular-nums">
                  {initialChainVerification.checkedCount} verified
                  {initialChainVerification.legacyUnchainedCount > 0
                    ? ` (${initialChainVerification.legacyUnchainedCount} legacy)`
                    : ""}
                </span>
              </div>
              {initialChainVerification.tipHash && (
                <code className="break-all border border-border bg-muted/40 p-2 font-mono text-[10px]">
                  Tip {shortHash(initialChainVerification.tipHash, 14, 12)}
                </code>
              )}
              <Link
                href={`/verify?sha256=${encodeURIComponent(latestSha256)}`}
                className="inline-flex w-fit items-center gap-1 pt-0.5 text-[11px] font-medium underline underline-offset-4 hover:text-muted-foreground"
              >
                Open Public Verification
                <ExternalLinkIcon className="size-3" aria-hidden="true" />
              </Link>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Recipients & Status */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-heading text-base font-semibold tracking-wider uppercase">
                Recipients
              </h2>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {signers.length}
              </span>
            </div>

            {signers.length === 0 ? (
              <div className="border border-dashed border-border bg-card p-6 text-xs text-muted-foreground">
                No signers yet. Add a recipient to transition this envelope from
                Draft to Sent.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {signers.map((signer) => (
                  <div
                    key={signer.id}
                    className="flex items-center justify-between gap-3 border border-border bg-card p-4"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">
                          {signer.name}
                        </span>
                        <StatusBadge status={signer.status} />
                      </div>
                      <span className="truncate text-xs text-muted-foreground">
                        {signer.email} · {signer.role}
                      </span>
                      {signer.expires_at && (
                        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                          Expires{" "}
                          {new Date(signer.expires_at)
                            .toISOString()
                            .slice(0, 10)}
                        </span>
                      )}
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void handleRotateLink(signer.id)}
                    >
                      <RefreshCwIcon data-icon="inline-start" />
                      New Link
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Immutable Audit Trail */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-heading text-base font-semibold tracking-wider uppercase">
                Audit Trail
              </h2>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {auditEvents.length} events
              </span>
            </div>

            <div className="flex flex-col divide-y divide-border border border-border bg-card">
              {auditEvents.map((ev) => (
                <div key={ev.id} className="flex flex-col gap-1 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        #{ev.sequence_number}
                      </span>
                      <Badge variant="outline" className="uppercase">
                        {ev.action}
                      </Badge>
                      <span className="truncate text-xs font-medium">
                        {ev.actor_name}
                      </span>
                    </div>
                    <time className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                      {new Date(ev.created_at)
                        .toISOString()
                        .replace("T", " ")
                        .slice(0, 19)}{" "}
                      UTC
                    </time>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 font-mono text-[10px] text-muted-foreground tabular-nums">
                    <span>{ev.actor_email}</span>
                    <span>SHA {shortHash(ev.pdf_sha256, 8, 6)}</span>
                    {ev.entry_hash && (
                      <span>Entry {shortHash(ev.entry_hash, 6, 4)}</span>
                    )}
                    {ev.ip_address && <span>IP {ev.ip_address}</span>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Signer RBAC Matrix */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="font-heading text-sm tracking-wider uppercase">
              Role-Based Access Control
            </CardTitle>
            <CardDescription>
              Permissions enforced server-side on every signing and envelope
              action.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {roleSummaries.map((item) => (
              <div
                key={item.role}
                className="flex flex-col gap-1 border border-border bg-muted/25 p-3"
              >
                <span className="text-xs font-semibold tracking-wider uppercase">
                  {item.label}
                </span>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {item.description}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      </main>

      {/* Add Signer Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Recipient</DialogTitle>
            <DialogDescription>
              Generates a unique token-based signing URL and logs a{" "}
              <code className="font-mono text-xs">sent</code> event.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => void handleAddSigner(e)}
            className="flex flex-col gap-4"
          >
            <FieldGroup className="gap-3">
              <Field>
                <FieldLabel htmlFor="add-name">Full Name</FieldLabel>
                <Input
                  id="add-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jordan Lee"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="add-email">Email</FieldLabel>
                <Input
                  id="add-email"
                  type="email"
                  autoComplete="email"
                  spellCheck={false}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="jordan@acme.com…"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="add-role">Role</FieldLabel>
                <Select
                  value={role}
                  onValueChange={(value) => {
                    if (value) setRole(value as SignerRole);
                  }}
                >
                  <SelectTrigger id="add-role" className="w-full">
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
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSending}>
                {isSending && <Spinner data-icon="inline-start" />}
                Generate Link
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Revealed Link Dialog */}
      <Dialog
        open={Boolean(revealedLink)}
        onOpenChange={(open) => !open && setRevealedLink(null)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Signing Link Ready</DialogTitle>
            <DialogDescription>
              Copy and send this URL to {revealedLink?.name}. Any previous link
              for this recipient is now revoked.
            </DialogDescription>
          </DialogHeader>
          {revealedLink && (
            <Alert>
              <AlertTitle>{revealedLink.email}</AlertTitle>
              <AlertDescription className="flex flex-col gap-2 pt-1">
                <code className="break-all font-mono text-[11px]">
                  {revealedLink.signingUrl}
                </code>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      void copyText(revealedLink.signingUrl, "revealed")
                    }
                  >
                    <CopyIcon data-icon="inline-start" />
                    Copy URL
                  </Button>
                  <Button
                    size="xs"
                    render={
                      // biome-ignore lint/a11y/useAnchorContent: Base UI injects Button children into render element
                      <a
                        href={revealedLink.signingUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Open signing view"
                      />
                    }
                    nativeButton={false}
                  >
                    Open Signing View
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" onClick={() => setRevealedLink(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

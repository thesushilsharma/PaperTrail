"use client";

import {
  CheckCircle2Icon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  FileTextIcon,
  FileUpIcon,
  KeyRoundIcon,
  LinkIcon,
  LockIcon,
  SearchIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SignatureIcon,
  XCircleIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Input } from "@/components/ui/input";
import { Marker, MarkerContent } from "@/components/ui/marker";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type { SignerRole } from "@/db/schema";
import { computeSha256, formatBytes, shortHash } from "@/lib/crypto";
import { RBAC_ROLES } from "@/lib/rbac";
import { cn } from "@/lib/utils";

interface VerifyResponse {
  found: boolean;
  authentic: boolean;
  matchType: "signed_final" | "original_unsigned" | "unknown";
  queriedSha256: string;
  inputMode: "sha256" | "file";
  message?: string;
  document?: {
    id: string;
    title: string;
    fileName: string;
    pageCount: number;
    status: string;
    originalSha256: string;
    signedSha256: string | null;
    createdAt: string;
    completedAt: string | null;
    sealedAt: string | null;
  };
  seal?: {
    sealed: boolean;
    valid: boolean;
    reason?: string;
    algorithm: string | null;
    keyId: string | null;
    signaturePreview: string | null;
    signature: string | null;
    sealedAt: string | null;
    manifestVersion: string | null;
    auditChainTipHash: string | null;
  };
  chain?: {
    valid: boolean;
    checkedCount: number;
    tipHash: string | null;
    legacyUnchainedCount: number;
    brokenAtSequence: number | null;
  };
  signers?: Array<{
    id: string;
    name: string;
    maskedEmail: string;
    role: SignerRole;
    status: "pending" | "viewed" | "signed";
    viewedAt: string | null;
    signedAt: string | null;
    expiresAt: string | null;
  }>;
  timeline?: Array<{
    id: string;
    sequenceNumber: number;
    action: string;
    actorName: string;
    maskedActorEmail: string;
    pdfSha256: string;
    prevHash: string | null;
    entryHash: string | null;
    createdAt: string;
  }>;
  error?: string;
}

function fmtUtc(value: string | null | undefined): string {
  if (!value) return "—";
  return `${new Date(value).toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

const HEX_64 = /^[0-9a-f]{64}$/i;

export function VerifyDocsClient() {
  const searchParams = useSearchParams();
  const initialHash = (searchParams.get("sha256") ?? "").trim().toLowerCase();

  const [hashInput, setHashInput] = useState(initialHash);
  const [localFile, setLocalFile] = useState<{
    name: string;
    size: number;
    sha256: string;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [result, setResult] = useState<VerifyResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoVerifiedRef = useRef<string | null>(null);

  const verifyByHash = useCallback(async (rawHash: string) => {
    const clean = rawHash.trim().toLowerCase();
    if (!HEX_64.test(clean)) {
      setErrorMessage(
        "Enter a valid 64-character hexadecimal SHA-256 fingerprint.",
      );
      setResult(null);
      return;
    }

    setErrorMessage(null);
    setIsVerifying(true);
    try {
      const res = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sha256: clean }),
      });
      const data = (await res.json()) as VerifyResponse;
      if (!res.ok) {
        setErrorMessage(data.error || "Verification request failed.");
        setResult(null);
        return;
      }
      setResult(data);
    } catch {
      setErrorMessage("Network error while verifying document digest.");
    } finally {
      setIsVerifying(false);
    }
  }, []);

  useEffect(() => {
    if (HEX_64.test(initialHash) && autoVerifiedRef.current !== initialHash) {
      autoVerifiedRef.current = initialHash;
      setHashInput(initialHash);
      void verifyByHash(initialHash);
    }
  }, [initialHash, verifyByHash]);

  const handleLocalFile = async (file: File) => {
    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      toast.add({
        type: "error",
        title: "Unsupported file type",
        description: "Please drop or select a PDF (.pdf) document.",
      });
      return;
    }

    setErrorMessage(null);
    setIsVerifying(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const sha256 = (await computeSha256(bytes)).toLowerCase();
      setLocalFile({ name: file.name, size: file.size, sha256 });
      setHashInput(sha256);
      await verifyByHash(sha256);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not read local PDF file.",
      );
      setIsVerifying(false);
    }
  };

  const copyValue = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
      toast.add({ type: "success", title: "Copied to clipboard" });
    } catch {
      toast.add({ type: "error", title: "Clipboard unavailable" });
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const selected = e.target.files?.[0];
          if (selected) void handleLocalFile(selected);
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
          <Badge variant="outline">Verify</Badge>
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
            render={<Link href="/" />}
            nativeButton={false}
          >
            Quick Sign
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

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-6 py-10">
        {/* Intro */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2 text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
            <ShieldCheckIcon className="size-3.5" aria-hidden="true" />
            <span>Cryptographic Document Verification</span>
          </div>
          <h1 className="font-heading text-3xl font-semibold tracking-tight">
            Verify Document Genuineness
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Drop a PDF to compute its SHA-256 fingerprint locally inside your
            browser—no document bytes are uploaded—or paste a digest from an
            audit certificate to check its Ed25519 seal and hash-chained
            history.
          </p>
        </div>

        {/* Input Zone */}
        <Card>
          <CardContent className="flex flex-col gap-5 pt-6">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void handleLocalFile(dropped);
              }}
              className={cn(
                "flex w-full cursor-pointer flex-col items-center justify-center gap-2 border border-dashed p-8 text-center transition-colors",
                isDragging
                  ? "border-foreground bg-muted/60"
                  : "border-border bg-muted/25 hover:border-foreground/50 hover:bg-muted/40",
              )}
            >
              <FileUpIcon
                className="size-6 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="text-sm font-medium">
                Drop a PDF here to verify locally, or click to browse
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <LockIcon className="size-3" aria-hidden="true" />
                Zero-upload check · Only the SHA-256 digest is sent
              </span>
            </button>

            {localFile && (
              <Attachment
                className="w-full"
                size="sm"
                state={
                  isVerifying
                    ? "processing"
                    : errorMessage
                      ? "error"
                      : result
                        ? result.found && result.authentic
                          ? "done"
                          : "error"
                        : "idle"
                }
              >
                <AttachmentMedia variant="icon">
                  {isVerifying ? <Spinner /> : <FileTextIcon />}
                </AttachmentMedia>
                <AttachmentContent>
                  <AttachmentTitle>{localFile.name}</AttachmentTitle>
                  <AttachmentDescription className="font-mono tabular-nums">
                    {isVerifying
                      ? "Computing SHA-256 & checking record…"
                      : `PDF · ${formatBytes(localFile.size)} · SHA-256 ${shortHash(localFile.sha256, 8, 6)}`}
                  </AttachmentDescription>
                </AttachmentContent>
                <AttachmentActions>
                  <AttachmentAction
                    disabled={isVerifying}
                    aria-label={`Clear ${localFile.name}`}
                    onClick={() => {
                      setLocalFile(null);
                      setHashInput("");
                      setResult(null);
                      setErrorMessage(null);
                    }}
                  >
                    <XIcon />
                  </AttachmentAction>
                </AttachmentActions>
              </Attachment>
            )}

            <Marker variant="separator">
              <MarkerContent>Or paste SHA-256 hash</MarkerContent>
            </Marker>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setLocalFile(null);
                void verifyByHash(hashInput);
              }}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <Input
                aria-label="SHA-256 document hash"
                placeholder="64-character hex SHA-256 fingerprint…"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
                value={hashInput}
                onChange={(e) => setHashInput(e.target.value)}
                className="font-mono text-xs tabular-nums"
              />
              <Button type="submit" disabled={isVerifying} className="shrink-0">
                {isVerifying ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <SearchIcon data-icon="inline-start" />
                )}
                Verify Hash
              </Button>
            </form>

            {errorMessage && (
              <Alert variant="destructive">
                <XCircleIcon />
                <AlertTitle>Invalid Input</AlertTitle>
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>

        {/* Verdict */}
        {result && (
          <div className="flex flex-col gap-6">
            {!result.found ? (
              <Alert variant="destructive">
                <ShieldAlertIcon />
                <AlertTitle>Unverified — No Matching Record Found</AlertTitle>
                <AlertDescription className="flex flex-col gap-2">
                  <span>{result.message}</span>
                  <code className="break-all font-mono text-[11px] tabular-nums">
                    Checked: {result.queriedSha256}
                  </code>
                </AlertDescription>
              </Alert>
            ) : result.authentic ? (
              <Alert className="border-foreground/40 bg-card">
                <CheckCircle2Icon className="text-foreground" />
                <AlertTitle className="flex flex-wrap items-center gap-2">
                  <span>
                    {result.matchType === "signed_final"
                      ? "Authentic & Verified — Final Signed Copy"
                      : "Authentic — Original Source Copy"}
                  </span>
                  <Badge variant="default">Verified</Badge>
                </AlertTitle>
                <AlertDescription className="flex flex-col gap-1">
                  <span>
                    {result.matchType === "signed_final"
                      ? "This file matches the exact final signed bytes sealed in PaperTrail. Its Ed25519 signature and hash-chained audit trail both verify."
                      : result.document?.signedSha256
                        ? "This file matches the original unsigned PDF submitted before signing. A newer signed & sealed version exists for this envelope."
                        : "This file matches the registered original PDF and its audit trail is intact."}
                  </span>
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="destructive">
                <ShieldAlertIcon />
                <AlertTitle>Integrity Warning — Verification Failed</AlertTitle>
                <AlertDescription>
                  A matching envelope record was located, but{" "}
                  {result.chain && !result.chain.valid
                    ? `the audit trail hash chain is broken at sequence #${result.chain.brokenAtSequence}`
                    : (result.seal?.reason ??
                      "the cryptographic seal signature did not verify")}
                  .
                </AlertDescription>
              </Alert>
            )}

            {result.found && result.document && (
              <>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Ed25519 Seal Card */}
                  <Card>
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <KeyRoundIcon className="size-4" aria-hidden="true" />
                          <CardTitle className="font-heading text-sm tracking-wider uppercase">
                            Ed25519 Seal
                          </CardTitle>
                        </div>
                        <Badge
                          variant={
                            !result.seal?.sealed
                              ? "outline"
                              : result.seal.valid
                                ? "default"
                                : "destructive"
                          }
                        >
                          {!result.seal?.sealed
                            ? "Pending"
                            : result.seal.valid
                              ? "Valid"
                              : "Invalid"}
                        </Badge>
                      </div>
                      <CardDescription>
                        Asymmetric signature over canonical document hashes,
                        signers, and audit tip.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Algorithm</span>
                        <span className="font-mono">
                          {result.seal?.algorithm ?? "Ed25519"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Key ID</span>
                        <span className="font-mono">
                          {result.seal?.keyId ?? "—"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Sealed At</span>
                        <span className="font-mono tabular-nums">
                          {fmtUtc(result.seal?.sealedAt)}
                        </span>
                      </div>
                      {result.seal?.signaturePreview && (
                        <div className="flex flex-col gap-1 pt-1">
                          <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            Signature
                          </span>
                          <code className="break-all border border-border bg-muted/40 p-2 font-mono text-[10px]">
                            {result.seal.signaturePreview}
                          </code>
                        </div>
                      )}
                      <div className="pt-1">
                        <a
                          href="/.well-known/papertrail-keys.json"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium underline underline-offset-4 hover:text-muted-foreground"
                        >
                          Public Key Registry
                          <ExternalLinkIcon
                            className="size-3"
                            aria-hidden="true"
                          />
                        </a>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Audit Chain Card */}
                  <Card>
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <LinkIcon className="size-4" aria-hidden="true" />
                          <CardTitle className="font-heading text-sm tracking-wider uppercase">
                            Audit Hash Chain
                          </CardTitle>
                        </div>
                        <Badge
                          variant={
                            result.chain?.valid ? "default" : "destructive"
                          }
                        >
                          {result.chain?.valid ? "Intact" : "Broken"}
                        </Badge>
                      </div>
                      <CardDescription>
                        Every event links its SHA-256 entry hash to the previous
                        event from genesis.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">
                          Verified Entries
                        </span>
                        <span className="font-mono tabular-nums">
                          {result.chain?.checkedCount ?? 0} linked
                          {(result.chain?.legacyUnchainedCount ?? 0) > 0
                            ? ` (${result.chain?.legacyUnchainedCount} legacy)`
                            : ""}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Envelope</span>
                        <span className="font-mono">
                          {result.document.id.slice(0, 8)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Pages</span>
                        <span className="font-mono tabular-nums">
                          {result.document.pageCount}
                        </span>
                      </div>
                      {result.chain?.tipHash && (
                        <div className="flex flex-col gap-1 pt-1">
                          <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            Chain Tip Hash
                          </span>
                          <code className="break-all border border-border bg-muted/40 p-2 font-mono text-[10px]">
                            {shortHash(result.chain.tipHash, 14, 12)}
                          </code>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>

                {/* Document Hashes */}
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="font-heading text-sm tracking-wider uppercase">
                      {result.document.title}
                    </CardTitle>
                    <CardDescription className="font-mono text-[11px]">
                      {result.document.fileName} · Status:{" "}
                      {result.document.status.toUpperCase()}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            Original SHA-256
                          </span>
                          {result.matchType === "original_unsigned" && (
                            <Badge variant="secondary">Matched</Badge>
                          )}
                        </div>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() =>
                            void copyValue(
                              result.document?.originalSha256 ?? "",
                              "orig",
                            )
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
                        {result.document.originalSha256}
                      </code>
                    </div>

                    {result.document.signedSha256 && (
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                              Final Signed SHA-256
                            </span>
                            {result.matchType === "signed_final" && (
                              <Badge variant="default">Matched</Badge>
                            )}
                          </div>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() =>
                              void copyValue(
                                result.document?.signedSha256 ?? "",
                                "signed",
                              )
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
                          {result.document.signedSha256}
                        </code>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Signers & Timeline */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <section className="flex flex-col gap-3">
                    <h2 className="font-heading text-sm font-semibold tracking-wider uppercase">
                      Participants & Roles ({result.signers?.length ?? 0})
                    </h2>
                    <div className="flex flex-col gap-2">
                      {(result.signers ?? []).map((signer) => {
                        const roleDef = RBAC_ROLES[signer.role];
                        return (
                          <div
                            key={signer.id}
                            className="flex flex-col gap-1.5 border border-border bg-card p-4"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-medium">
                                {signer.name}
                              </span>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <Badge variant="outline" className="uppercase">
                                  {roleDef?.label ?? signer.role}
                                </Badge>
                                <Badge
                                  variant={
                                    signer.status === "signed"
                                      ? "default"
                                      : signer.status === "viewed"
                                        ? "secondary"
                                        : "outline"
                                  }
                                >
                                  {signer.status}
                                </Badge>
                              </div>
                            </div>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {signer.maskedEmail}
                            </span>
                            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                              {signer.signedAt
                                ? `Signed ${fmtUtc(signer.signedAt)}`
                                : signer.viewedAt
                                  ? `Viewed ${fmtUtc(signer.viewedAt)}`
                                  : "Awaiting action"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <section className="flex flex-col gap-3">
                    <h2 className="font-heading text-sm font-semibold tracking-wider uppercase">
                      Event Timeline ({result.timeline?.length ?? 0})
                    </h2>
                    <div className="flex flex-col divide-y divide-border border border-border bg-card">
                      {(result.timeline ?? []).map((ev) => (
                        <div key={ev.id} className="flex flex-col gap-1 p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                #{ev.sequenceNumber}
                              </span>
                              <Badge variant="outline" className="uppercase">
                                {ev.action}
                              </Badge>
                              <span className="truncate text-xs font-medium">
                                {ev.actorName}
                              </span>
                            </div>
                            <time className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                              {fmtUtc(ev.createdAt)}
                            </time>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 font-mono text-[10px] text-muted-foreground tabular-nums">
                            <span>{ev.maskedActorEmail}</span>
                            <span>PDF {shortHash(ev.pdfSha256, 6, 4)}</span>
                            {ev.entryHash && (
                              <span>Entry {shortHash(ev.entryHash, 6, 4)}</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

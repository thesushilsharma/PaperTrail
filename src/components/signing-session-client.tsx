"use client";

import {
  CalendarIcon,
  CheckCircle2Icon,
  DownloadIcon,
  PenToolIcon,
  SendIcon,
  ShieldCheckIcon,
  SignatureIcon,
  StampIcon,
  Trash2Icon,
  TypeIcon,
} from "lucide-react";
import Link from "next/link";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useCallback, useEffect, useState } from "react";
import { PdfPageCanvas } from "@/components/pdf-page-canvas";
import { SignatureDialog } from "@/components/signature-dialog";
import { StampDialog } from "@/components/stamp-dialog";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type { SignerRole } from "@/db/schema";
import { computeSha256, shortHash } from "@/lib/crypto";
import { flattenAndExportPdf, triggerBlobDownload } from "@/lib/pdf-export";
import { openPdfDocument } from "@/lib/pdf-viewer";
import { canSubmitSigningAction, RBAC_ROLES } from "@/lib/rbac";
import type {
  FieldKind,
  LoadedDocument,
  PlacedField,
  SavedAsset,
} from "@/lib/types";

interface SignSessionPayload {
  signer: {
    id: string;
    name: string;
    email: string;
    role: SignerRole;
    status: "pending" | "viewed" | "signed";
    signedAt: string | null;
    expiresAt?: string | null;
  };
  envelope: {
    id: string;
    title: string;
    fileName: string;
    pageCount: number;
    status: string;
    originalSha256: string;
    latestSha256: string;
    ownerEmail: string;
  };
  pdfUrl: string;
}

export function SigningSessionClient({ token }: { token: string }) {
  const [meta, setMeta] = useState<SignSessionPayload | null>(null);
  const [doc, setDoc] = useState<LoadedDocument | null>(null);
  const [pdfProxy, setPdfProxy] = useState<PDFDocumentProxy | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [assets, setAssets] = useState<SavedAsset[]>([]);
  const [fields, setFields] = useState<PlacedField[]>([]);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [pendingAsset, setPendingAsset] = useState<
    | { kind: "signature" | "initials" | "stamp"; asset: SavedAsset }
    | { kind: "date" | "text"; text: string; label: string }
    | null
  >(null);
  const [sigDialogKind, setSigDialogKind] = useState<
    "signature" | "initials" | null
  >(null);
  const [stampDialogOpen, setStampDialogOpen] = useState(false);
  const [completed, setCompleted] = useState<{
    signedSha256: string;
    signedBytes: Uint8Array;
    fileName: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (pdfProxy) {
        void pdfProxy.loadingTask.destroy();
      }
    };
  }, [pdfProxy]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch(`/api/sign/${encodeURIComponent(token)}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as SignSessionPayload & {
          error?: string;
        };
        if (!res.ok) {
          if (active) setLoadError(data.error || "Invalid signing link.");
          return;
        }
        if (!active) return;
        setMeta(data);

        const pdfRes = await fetch(data.pdfUrl, { cache: "no-store" });
        if (!pdfRes.ok) {
          if (active) setLoadError("Could not download PDF document.");
          return;
        }
        const bytes = new Uint8Array(await pdfRes.arrayBuffer());
        const [{ pdf, pages }, sha256] = await Promise.all([
          openPdfDocument(bytes),
          computeSha256(bytes),
        ]);
        if (!active) {
          void pdf.loadingTask.destroy();
          return;
        }
        setPdfProxy(pdf);
        setDoc({
          fileName: data.envelope.fileName,
          fileSize: bytes.byteLength,
          bytes,
          sha256,
          pageCount: pages.length,
          pages,
          loadedAt: new Date().toISOString(),
        });
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : "Failed to load signing link.",
          );
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [token]);

  const handleQuickTool = (kind: FieldKind) => {
    if (kind === "signature" || kind === "initials") {
      const existing = assets.find((a) => a.kind === kind);
      if (existing) {
        setPendingAsset({ kind, asset: existing });
      } else {
        setSigDialogKind(kind);
      }
      return;
    }
    if (kind === "stamp") {
      const existing = assets.find((a) => a.kind === "stamp");
      if (existing) {
        setPendingAsset({ kind: "stamp", asset: existing });
      } else {
        setStampDialogOpen(true);
      }
      return;
    }
    if (kind === "date") {
      setPendingAsset({
        kind: "date",
        text: new Date().toLocaleDateString("en-US", {
          year: "numeric",
          month: "short",
          day: "numeric",
        }),
        label: "Date Signed",
      });
      return;
    }
    setPendingAsset({
      kind: "text",
      text: meta?.signer.name || "Signer",
      label: "Printed Name",
    });
  };

  const handlePlaceAt = useCallback(
    (pageNumber: number, normX: number, normY: number) => {
      if (!pendingAsset || !doc) return;
      const pageMeta = doc.pages[pageNumber - 1];
      if (!pageMeta) return;
      const pageAspect = pageMeta.width / Math.max(1, pageMeta.height);

      let field: PlacedField;
      if ("asset" in pendingAsset) {
        const aspect = Math.max(
          0.25,
          Math.min(8, pendingAsset.asset.aspectRatio || 3),
        );
        const width =
          pendingAsset.kind === "signature"
            ? 0.26
            : pendingAsset.kind === "initials"
              ? 0.1
              : 0.22;
        const height = Math.min(0.22, (width * pageAspect) / aspect);
        field = {
          id: crypto.randomUUID(),
          kind: pendingAsset.kind,
          pageNumber,
          x: Math.max(0, Math.min(1 - width, normX - width / 2)),
          y: Math.max(0, Math.min(1 - height, normY - height / 2)),
          width,
          height,
          imageDataUrl: pendingAsset.asset.dataUrl,
          aspectRatio: aspect,
          label: pendingAsset.asset.label,
        };
      } else {
        const width = pendingAsset.kind === "date" ? 0.18 : 0.24;
        const height = 0.036;
        field = {
          id: crypto.randomUUID(),
          kind: pendingAsset.kind,
          pageNumber,
          x: Math.max(0, Math.min(1 - width, normX - width / 2)),
          y: Math.max(0, Math.min(1 - height, normY - height / 2)),
          width,
          height,
          text: pendingAsset.text,
          color: "#1a1a1a",
          label: pendingAsset.label,
        };
      }

      setFields((prev) => [...prev, field]);
      setSelectedFieldId(field.id);
      setPendingAsset(null);
    },
    [pendingAsset, doc],
  );

  const handleSubmit = async () => {
    if (!doc || !meta) return;
    if (fields.length === 0) {
      toast.add({
        type: "warning",
        title: "Place at least one field",
        description:
          "Add your signature, initials, stamp, or date before signing.",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const exported = await flattenAndExportPdf(doc, fields);
      const bufferCopy = new Uint8Array(exported.bytes.byteLength);
      bufferCopy.set(exported.bytes);
      const signedFile = new File([bufferCopy.buffer], exported.fileName, {
        type: "application/pdf",
      });

      const formData = new FormData();
      formData.set("file", signedFile);
      formData.set("fieldCount", String(fields.length));

      const res = await fetch(`/api/sign/${encodeURIComponent(token)}`, {
        method: "POST",
        body: formData,
      });
      const payload = (await res.json()) as {
        error?: string;
        signedSha256?: string;
      };
      if (!res.ok || !payload.signedSha256) {
        toast.add({
          type: "error",
          title: "Submission failed",
          description: payload.error || "Please try again.",
        });
        return;
      }

      setCompleted({
        signedSha256: payload.signedSha256,
        signedBytes: exported.bytes,
        fileName: exported.fileName,
      });
      toast.add({ type: "success", title: "Document signed & sealed!" });
    } catch (error) {
      toast.add({
        type: "error",
        title: "Could not submit signature",
        description: error instanceof Error ? error.message : "Unknown error.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background">
        <Spinner className="size-6" />
        <p className="shimmer text-xs tracking-wider text-muted-foreground uppercase">
          Loading signing envelope…
        </p>
      </div>
    );
  }

  if (loadError || !meta) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="font-heading text-lg uppercase">
              Signing Link Unavailable
            </CardTitle>
            <CardDescription>{loadError || "Link not found."}</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  if (completed || meta.signer.status === "signed") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background p-6">
        <Card className="w-full max-w-lg">
          <CardHeader>
            <div className="flex items-center gap-2">
              <CheckCircle2Icon className="size-5 text-foreground" />
              <CardTitle className="font-heading text-xl uppercase">
                Document Signed
              </CardTitle>
            </div>
            <CardDescription>
              {meta.envelope.title} — recorded in the immutable audit trail for{" "}
              {meta.signer.email}.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Alert>
              <ShieldCheckIcon />
              <AlertTitle>Verified SHA-256</AlertTitle>
              <AlertDescription>
                <code className="break-all font-mono text-[11px] tabular-nums">
                  {completed?.signedSha256 ?? meta.envelope.latestSha256}
                </code>
              </AlertDescription>
            </Alert>
            {completed && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  onClick={() =>
                    triggerBlobDownload(
                      completed.signedBytes,
                      completed.fileName,
                      "application/pdf",
                    )
                  }
                >
                  <DownloadIcon data-icon="inline-start" />
                  Download Your Copy
                </Button>
                <Button
                  variant="outline"
                  render={
                    <Link
                      href={`/verify?sha256=${encodeURIComponent(completed.signedSha256)}`}
                    />
                  }
                  nativeButton={false}
                >
                  <ShieldCheckIcon data-icon="inline-start" />
                  Verify Document
                </Button>
              </div>
            )}
            {!completed && (
              <Button
                variant="outline"
                render={
                  <Link
                    href={`/verify?sha256=${encodeURIComponent(meta.envelope.latestSha256)}`}
                  />
                }
                nativeButton={false}
              >
                <ShieldCheckIcon data-icon="inline-start" />
                Verify Document
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const placementLabel = pendingAsset
    ? "asset" in pendingAsset
      ? pendingAsset.asset.label
      : pendingAsset.label
    : null;

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex min-h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 pt-[env(safe-area-inset-top,0px)]">
        <div className="flex min-w-0 items-center gap-3">
          <SignatureIcon className="size-5 shrink-0" aria-hidden="true" />
          <div className="flex min-w-0 flex-col">
            <span className="font-heading truncate text-base font-semibold">
              {meta.envelope.title}
            </span>
            <span className="truncate font-mono text-[10px] text-muted-foreground tabular-nums">
              Signing as {meta.signer.name} ({meta.signer.email}) ·{" "}
              {shortHash(meta.envelope.latestSha256, 8, 6)}
            </span>
          </div>
        </div>

        <Button
          type="button"
          size="sm"
          disabled={
            isSubmitting ||
            !canSubmitSigningAction(meta.signer.role) ||
            fields.length === 0
          }
          onClick={() => void handleSubmit()}
        >
          {isSubmitting ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <SendIcon data-icon="inline-start" />
          )}
          {meta.signer.role === "reviewer"
            ? "Approve & Submit"
            : "Sign & Submit"}
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-muted/60">
          {placementLabel && (
            <div className="sticky top-0 z-30 flex items-center justify-between bg-primary px-4 py-2 text-xs text-primary-foreground">
              <span>Click anywhere on a page to place {placementLabel}.</span>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={() => setPendingAsset(null)}
              >
                Cancel
              </Button>
            </div>
          )}
          <div className="flex flex-col items-center gap-8 px-6 py-8">
            {doc &&
              pdfProxy &&
              doc.pages.map((pageMeta) => (
                <PdfPageCanvas
                  key={pageMeta.pageNumber}
                  pdf={pdfProxy}
                  pageNumber={pageMeta.pageNumber}
                  baseWidth={pageMeta.width}
                  baseHeight={pageMeta.height}
                  zoom={1}
                  fields={fields.filter(
                    (f) => f.pageNumber === pageMeta.pageNumber,
                  )}
                  selectedFieldId={selectedFieldId}
                  placementLabel={placementLabel}
                  onSelectField={setSelectedFieldId}
                  onPlaceAt={handlePlaceAt}
                  onUpdateField={(id, patch) =>
                    setFields((prev) =>
                      prev.map((item) =>
                        item.id === id ? { ...item, ...patch } : item,
                      ),
                    )
                  }
                  onDeleteField={(id) => {
                    setFields((prev) => prev.filter((item) => item.id !== id));
                    if (selectedFieldId === id) setSelectedFieldId(null);
                  }}
                  onDuplicateField={(id) =>
                    setFields((prev) => {
                      const src = prev.find((i) => i.id === id);
                      if (!src) return prev;
                      return [
                        ...prev,
                        {
                          ...src,
                          id: crypto.randomUUID(),
                          x: Math.min(1 - src.width, src.x + 0.025),
                          y: Math.min(1 - src.height, src.y + 0.025),
                        },
                      ];
                    })
                  }
                />
              ))}
          </div>
        </main>

        <aside className="flex max-h-[42dvh] w-full shrink-0 flex-col border-t border-border bg-card md:max-h-none md:w-68 md:border-t-0 md:border-l">
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-5 p-4">
              <section className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Your Signing Tools
                  </h2>
                  <Badge variant="outline" className="uppercase">
                    {meta.signer.role}
                  </Badge>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="justify-start"
                  onClick={() => handleQuickTool("signature")}
                >
                  <PenToolIcon data-icon="inline-start" />
                  Signature
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="justify-start"
                  onClick={() => handleQuickTool("initials")}
                >
                  <SignatureIcon data-icon="inline-start" />
                  Initials
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="justify-start"
                  onClick={() => handleQuickTool("stamp")}
                >
                  <StampIcon data-icon="inline-start" />
                  Stamp
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="justify-start"
                  onClick={() => handleQuickTool("date")}
                >
                  <CalendarIcon data-icon="inline-start" />
                  Date
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="justify-start"
                  onClick={() => handleQuickTool("text")}
                >
                  <TypeIcon data-icon="inline-start" />
                  Printed Name
                </Button>
              </section>

              <Separator />

              <section className="flex flex-col gap-2">
                <h2 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Placed ({fields.length})
                </h2>
                {fields.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Place your signature or stamp on the document, then click
                    Sign & Submit.
                  </p>
                ) : (
                  fields.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 border border-border px-2.5 py-2 text-xs"
                    >
                      <span className="truncate">
                        {f.label} · P.{f.pageNumber}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove ${f.label}`}
                        onClick={() =>
                          setFields((prev) => prev.filter((x) => x.id !== f.id))
                        }
                      >
                        <Trash2Icon />
                      </Button>
                    </div>
                  ))
                )}
              </section>

              <Separator />

              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Role:{" "}
                <strong className="text-foreground">
                  {RBAC_ROLES[meta.signer.role]?.label ?? meta.signer.role}
                </strong>{" "}
                — {RBAC_ROLES[meta.signer.role]?.description}
                {meta.signer.expiresAt && (
                  <>
                    {" "}
                    Link expires{" "}
                    <span className="font-mono">
                      {new Date(meta.signer.expiresAt)
                        .toISOString()
                        .slice(0, 10)}
                    </span>
                    .
                  </>
                )}
              </p>

              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Requested by{" "}
                <strong className="text-foreground">
                  {meta.envelope.ownerEmail}
                </strong>
                . Submitting records your action, IP address, timestamp, and the
                flattened PDF&apos;s SHA-256 checksum on the hash-chained audit
                trail.
              </p>
            </div>
          </ScrollArea>
        </aside>
      </div>

      <SignatureDialog
        open={sigDialogKind !== null}
        onOpenChange={(open) => {
          if (!open) setSigDialogKind(null);
        }}
        kind={sigDialogKind ?? "signature"}
        onSave={(asset) => {
          setAssets((prev) => [asset, ...prev]);
          setPendingAsset({
            kind: asset.kind as "signature" | "initials",
            asset,
          });
        }}
      />

      <StampDialog
        open={stampDialogOpen}
        onOpenChange={setStampDialogOpen}
        onSave={(asset) => {
          setAssets((prev) => [asset, ...prev]);
          setPendingAsset({ kind: "stamp", asset });
        }}
      />
    </div>
  );
}

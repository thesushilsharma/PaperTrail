"use client";

import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  FileJsonIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { formatBytes } from "@/lib/crypto";
import { triggerBlobDownload } from "@/lib/pdf-export";
import type { SignedExportResult } from "@/lib/types";

interface SignedResultDialogProps {
  result: SignedExportResult | null;
  onClose: () => void;
}

export function SignedResultDialog({
  result,
  onClose,
}: SignedResultDialogProps) {
  const [copiedKey, setCopiedKey] = useState<"orig" | "signed" | null>(null);
  const [isGeneratingCert, setIsGeneratingCert] = useState(false);

  if (!result) return null;

  const copyHash = async (value: string, key: "orig" | "signed") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
      toast.add({
        type: "success",
        title: "SHA-256 hash copied",
      });
    } catch {
      toast.add({
        type: "error",
        title: "Clipboard unavailable",
      });
    }
  };

  const handleDownloadPdf = () => {
    triggerBlobDownload(result.bytes, result.fileName, "application/pdf");
  };

  const handleDownloadReceipt = () => {
    const receipt = {
      schema: "papertrail.receipt/v1",
      mode: "client-only",
      fileName: result.fileName,
      fileSizeBytes: result.fileSize,
      pageCount: result.pageCount,
      fieldCount: result.fieldCount,
      signedAtUtc: result.signedAt,
      originalSha256: result.originalSha256,
      signedSha256: result.signedSha256,
      fields: result.fieldsSummary,
    };
    const receiptName = `${result.fileName.replace(/\.pdf$/i, "")}.sha256.json`;
    triggerBlobDownload(
      JSON.stringify(receipt, null, 2),
      receiptName,
      "application/json",
    );
  };

  const handleDownloadCertificate = async () => {
    setIsGeneratingCert(true);
    try {
      const { generateLocalCertificatePdf } = await import(
        "@/lib/local-certificate"
      );
      const certBytes = await generateLocalCertificatePdf(result);
      const certName = `${result.fileName.replace(/\.pdf$/i, "")}-certificate.pdf`;
      triggerBlobDownload(certBytes, certName, "application/pdf");
      toast.add({
        type: "success",
        title: "Local certificate PDF downloaded",
      });
    } catch (error) {
      toast.add({
        type: "error",
        title: "Could not generate certificate",
        description:
          error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsGeneratingCert(false);
    }
  };

  return (
    <Dialog open={Boolean(result)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <ShieldCheckIcon className="size-5 text-foreground" />
            <DialogTitle>Signed PDF Ready</DialogTitle>
          </div>
          <DialogDescription>
            Fields have been flattened directly onto the PDF content stream in
            your browser. Save both the PDF and the SHA-256 receipt for
            verification.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="tabular-nums">
              {result.fieldCount} field{result.fieldCount === 1 ? "" : "s"}{" "}
              flattened
            </Badge>
            <Badge variant="outline" className="tabular-nums">
              {result.pageCount} page{result.pageCount === 1 ? "" : "s"}
            </Badge>
            <Badge variant="outline" className="tabular-nums">
              {formatBytes(result.fileSize)}
            </Badge>
          </div>

          <div className="flex flex-col gap-3 border border-border bg-muted/40 p-4">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Original PDF SHA-256
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void copyHash(result.originalSha256, "orig")}
                >
                  {copiedKey === "orig" ? (
                    <CheckIcon data-icon="inline-start" />
                  ) : (
                    <CopyIcon data-icon="inline-start" />
                  )}
                  Copy
                </Button>
              </div>
              <code className="break-all font-mono text-[11px] leading-relaxed text-foreground tabular-nums">
                {result.originalSha256}
              </code>
            </div>

            <Separator />

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Signed PDF SHA-256
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void copyHash(result.signedSha256, "signed")}
                >
                  {copiedKey === "signed" ? (
                    <CheckIcon data-icon="inline-start" />
                  ) : (
                    <CopyIcon data-icon="inline-start" />
                  )}
                  Copy
                </Button>
              </div>
              <code className="break-all font-mono text-[11px] leading-relaxed text-foreground tabular-nums">
                {result.signedSha256}
              </code>
            </div>
          </div>

          <Alert>
            <AlertTitle>Local Client-Side Integrity</AlertTitle>
            <AlertDescription>
              This file was signed locally with zero upload. Need shareable
              signing links or an audit certificate? Create an envelope from the
              Envelopes dashboard.
            </AlertDescription>
          </Alert>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={handleDownloadReceipt}
          >
            <FileJsonIcon data-icon="inline-start" />
            Receipt (.json)
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isGeneratingCert}
            onClick={() => void handleDownloadCertificate()}
          >
            {isGeneratingCert ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <ShieldCheckIcon data-icon="inline-start" />
            )}
            Certificate PDF
          </Button>
          <Button type="button" onClick={handleDownloadPdf}>
            <DownloadIcon data-icon="inline-start" />
            Download Signed PDF
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

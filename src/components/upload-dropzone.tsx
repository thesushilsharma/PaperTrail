"use client";

import {
  ArrowRightIcon,
  FilePenLineIcon,
  FileTextIcon,
  FileUpIcon,
  LockIcon,
  SendIcon,
  ShieldCheckIcon,
} from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface UploadDropzoneProps {
  isLoading: boolean;
  onFileSelected: (file: File) => void;
  onLoadSample: () => void;
}

export function UploadDropzone({
  isLoading,
  onFileSelected,
  onLoadSample,
}: UploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  };

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex w-full max-w-3xl flex-col gap-6 sm:gap-8">
        {/* Clean Editorial Hero */}
        <div className="flex flex-col items-center gap-2 text-center">
          <h1 className="font-heading max-w-2xl text-3xl leading-[1.12] font-semibold tracking-tight text-foreground sm:text-4xl lg:text-[2.75rem]">
            Draft, sign, and seal documents.
          </h1>
          <p className="max-w-lg text-sm leading-relaxed text-muted-foreground">
            Drop a PDF below to sign privately in your browser—or manage
            multi-party envelopes and drafts across your workspace.
          </p>
        </div>

        {/* Upload Dropzone */}
        <section
          aria-label="PDF file dropzone"
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDragging) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            if (e.currentTarget === e.target) setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={cn(
            "flex flex-col items-center gap-4 border border-dashed bg-card px-6 py-8 text-center transition-[border-color,background-color] duration-150 ease-[var(--ease-out)] sm:gap-5 sm:px-8 sm:py-11",
            isDragging
              ? "border-primary bg-muted/60"
              : "border-border [@media(hover:hover)_and_(pointer:fine)]:hover:border-foreground/40",
          )}
        >
          <div className="flex size-11 items-center justify-center border border-border bg-muted/50 text-foreground">
            {isLoading ? (
              <Spinner />
            ) : (
              <FileUpIcon className="size-5" aria-hidden="true" />
            )}
          </div>

          <div className="flex flex-col gap-1">
            <p
              className={cn(
                "font-heading text-xl font-medium text-foreground",
                isLoading && "shimmer",
              )}
            >
              {isLoading ? "Opening PDF…" : "Drop a PDF to sign"}
            </p>
            <p className="inline-flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <LockIcon className="size-3" aria-hidden="true" />
              Processed locally · Never uploaded · SHA-256 verified
            </p>
          </div>

          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFileSelected(file);
              e.target.value = "";
            }}
          />

          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button
              type="button"
              size="lg"
              disabled={isLoading}
              onClick={() => inputRef.current?.click()}
            >
              <FileUpIcon data-icon="inline-start" />
              Choose PDF
            </Button>
            <Button
              type="button"
              size="lg"
              variant="outline"
              disabled={isLoading}
              onClick={onLoadSample}
            >
              <FileTextIcon data-icon="inline-start" />
              Try Sample NDA
            </Button>
          </div>
        </section>

        {/* Quiet 3-Column Feature Navigation */}
        <div className="grid grid-cols-1 gap-px border border-border bg-border sm:grid-cols-3">
          <Link
            href="/verify"
            className="group flex flex-col gap-1.5 bg-card p-4 text-left transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.99] sm:p-5 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40"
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
            <span className="font-heading text-base font-medium text-foreground">
              Verify
            </span>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Check SHA-256 digests, Ed25519 seals, and audit chain integrity.
            </p>
          </Link>

          <Link
            href="/envelopes"
            className="group flex flex-col gap-1.5 bg-card p-4 text-left transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.99] sm:p-5 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40"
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
            <span className="font-heading text-base font-medium text-foreground">
              Envelopes
            </span>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Send signing links, track live status, and export audit
              certificates.
            </p>
          </Link>

          <Link
            href="/docs"
            className="group flex flex-col gap-1.5 bg-card p-4 text-left transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.99] sm:p-5 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted/40"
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
            <span className="font-heading text-base font-medium text-foreground">
              Docs
            </span>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Draft with margins, comments, redlines, and convert straight to
              PDF.
            </p>
          </Link>
        </div>
      </div>
    </div>
  );
}

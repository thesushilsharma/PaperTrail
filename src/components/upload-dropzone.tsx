"use client";

import {
  FileTextIcon,
  FileUpIcon,
  LockIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from "lucide-react";
import { useRef, useState } from "react";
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

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  };

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-12">
      <div className="flex w-full max-w-4xl flex-col gap-10">
        {/* Editorial Hero */}
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="flex items-center gap-2">
            <Badge variant="secondary">Phase 1 · Live</Badge>
            <Badge variant="outline">Client-First PDF Signing</Badge>
          </div>
          <h1 className="font-heading max-w-2xl text-4xl leading-tight font-semibold tracking-tight text-foreground sm:text-5xl">
            Sign, stamp, and seal PDFs without leaving your browser.
          </h1>
          <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            Render pages with{" "}
            <code className="font-mono text-xs text-foreground">
              pdfjs-dist
            </code>
            , place signatures, initials, rubber stamps, and dates, flatten
            directly with{" "}
            <code className="font-mono text-xs text-foreground">pdf-lib</code>,
            and download with verifiable SHA-256 checksums.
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
            "flex flex-col items-center gap-6 border border-dashed bg-card px-8 py-14 text-center transition-colors",
            isDragging
              ? "border-primary bg-muted/60"
              : "border-border hover:border-foreground/40",
          )}
        >
          <div className="flex size-14 items-center justify-center border border-border bg-muted/60 text-foreground">
            {isLoading ? (
              <Spinner />
            ) : (
              <FileUpIcon className="size-6" aria-hidden="true" />
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <p className="font-heading text-xl font-medium text-foreground">
              {isLoading ? "Opening PDF locally…" : "Drop a PDF file to begin"}
            </p>
            <p className="text-xs tracking-wider text-muted-foreground uppercase">
              Nothing leaves your device · Instant SHA-256 fingerprint on load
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

          <div className="flex flex-wrap items-center justify-center gap-6 pt-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <LockIcon className="size-3.5" aria-hidden="true" />
              Zero server uploads
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheckIcon className="size-3.5" aria-hidden="true" />
              Original + signed SHA-256
            </span>
            <span className="inline-flex items-center gap-1.5">
              <SparklesIcon className="size-3.5" aria-hidden="true" />
              Flattened with pdf-lib
            </span>
          </div>
        </section>

        <Separator />

        {/* Phase Roadmap */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="font-heading text-sm tracking-wider uppercase">
                  Phase 1 · Active
                </CardTitle>
                <Badge variant="default">Client-First</Badge>
              </div>
              <CardDescription>
                PDF upload, pdfjs-dist viewer, draw/type/upload signatures,
                initials, stamps, dates, pdf-lib flatten & SHA-256 receipt.
              </CardDescription>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="font-heading text-sm tracking-wider uppercase">
                  Phase 2 · Planned
                </CardTitle>
                <Badge variant="outline">Backend</Badge>
              </div>
              <CardDescription>
                Neon Postgres + Drizzle + Auth + S3 storage, shareable signing
                links, Draft → Sent → Signed tracking, and immutable audit log.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-0 text-[11px] text-muted-foreground">
              Data model stays ready for multi-party signer roles & audit
              events.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="font-heading text-sm tracking-wider uppercase">
                  Phase 3 · Planned
                </CardTitle>
                <Badge variant="outline">Authoring</Badge>
              </div>
              <CardDescription>
                Rich docs editor with comments, track changes, versions, margin
                ruler, and headers/footers converting straight to Phase 2 PDFs.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-0 text-[11px] text-muted-foreground">
              Grounded in the <code className="font-mono">.agents/docs</code>{" "}
              prototype.
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

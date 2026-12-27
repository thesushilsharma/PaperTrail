"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { renderPdfPageToCanvas } from "@/lib/pdf-viewer";
import { cn } from "@/lib/utils";

interface PdfThumbnailsProps {
  pdf: PDFDocumentProxy;
  pageCount: number;
  activePage: number;
  fieldCountsByPage: Record<number, number>;
  onSelectPage: (pageNumber: number) => void;
}

export function PdfThumbnails({
  pdf,
  pageCount,
  activePage,
  fieldCountsByPage,
  onSelectPage,
}: PdfThumbnailsProps) {
  return (
    <aside className="hidden w-44 shrink-0 flex-col border-r border-border bg-card lg:flex">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3">
        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Pages
        </span>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
          {pageCount}
        </span>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-3 p-3">
          {Array.from({ length: pageCount }, (_, i) => i + 1).map(
            (pageNumber) => (
              <ThumbnailItem
                key={pageNumber}
                pdf={pdf}
                pageNumber={pageNumber}
                isActive={activePage === pageNumber}
                fieldCount={fieldCountsByPage[pageNumber] ?? 0}
                onSelect={() => onSelectPage(pageNumber)}
              />
            ),
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}

function ThumbnailItem({
  pdf,
  pageNumber,
  isActive,
  fieldCount,
  onSelect,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  isActive: boolean;
  fieldCount: number;
  onSelect: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    let cancelRender: (() => void) | null = null;

    async function draw() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const targetWidth = 132;
        const scale = targetWidth / Math.max(1, baseViewport.width);
        const task = await renderPdfPageToCanvas(page, canvas, scale);
        cancelRender = task.cancel;
      } catch {
        // Ignore canceled renders during page switches/unmount
      }
    }

    void draw();
    return () => {
      cancelled = true;
      cancelRender?.();
    };
  }, [pdf, pageNumber]);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "group flex flex-col gap-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      <div
        className={cn(
          "relative w-full overflow-hidden border bg-white shadow-xs transition-colors",
          isActive
            ? "border-primary ring-2 ring-primary/20"
            : "border-border group-hover:border-foreground/40",
        )}
      >
        <canvas ref={canvasRef} className="block h-auto w-full" />
        {fieldCount > 0 && (
          <Badge
            variant="default"
            className="absolute top-1.5 right-1.5 h-4 px-1.5 font-mono text-[10px] tabular-nums"
          >
            {fieldCount}
          </Badge>
        )}
      </div>
      <div className="flex items-center justify-between px-0.5">
        <span
          className={cn(
            "font-mono text-[10px] tabular-nums",
            isActive
              ? "font-semibold text-foreground"
              : "text-muted-foreground",
          )}
        >
          Page {pageNumber}
        </span>
      </div>
    </button>
  );
}

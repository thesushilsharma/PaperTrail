"use client";

import { CopyIcon, GripHorizontalIcon, Trash2Icon } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { renderPdfPageToCanvas } from "@/lib/pdf-viewer";
import type { PlacedField } from "@/lib/types";
import { cn } from "@/lib/utils";

interface PdfPageCanvasProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  baseWidth: number;
  baseHeight: number;
  zoom: number;
  fields: PlacedField[];
  selectedFieldId: string | null;
  placementLabel: string | null;
  onSelectField: (fieldId: string | null) => void;
  onPlaceAt: (pageNumber: number, normX: number, normY: number) => void;
  onUpdateField: (fieldId: string, patch: Partial<PlacedField>) => void;
  onDeleteField: (fieldId: string) => void;
  onDuplicateField: (fieldId: string) => void;
  onVisible?: (pageNumber: number) => void;
}

type InteractionState =
  | {
      mode: "drag";
      fieldId: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      width: number;
      height: number;
    }
  | {
      mode: "resize";
      fieldId: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      aspectRatio?: number;
      isText: boolean;
    };

export function PdfPageCanvas({
  pdf,
  pageNumber,
  baseWidth,
  baseHeight,
  zoom,
  fields,
  selectedFieldId,
  placementLabel,
  onSelectField,
  onPlaceAt,
  onUpdateField,
  onDeleteField,
  onDuplicateField,
  onVisible,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const interactionRef = useRef<InteractionState | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [isRendered, setIsRendered] = useState(false);

  useEffect(() => {
    if (editingTextId) {
      editInputRef.current?.focus();
    }
  }, [editingTextId]);

  const displayWidth = Math.round(baseWidth * zoom);
  const displayHeight = Math.round(baseHeight * zoom);

  // Track which page is currently scrolled into view
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || !onVisible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.35) {
            onVisible(pageNumber);
          }
        }
      },
      { threshold: [0.35, 0.6] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageNumber, onVisible]);

  // Render PDF page via pdfjs-dist whenever pdf/page/zoom changes
  useEffect(() => {
    let cancelled = false;
    let cancelRender: (() => void) | null = null;
    setIsRendered(false);

    async function render() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const result = await renderPdfPageToCanvas(page, canvas, zoom);
        cancelRender = result.cancel;
        if (!cancelled) setIsRendered(true);
      } catch {
        // Ignore cancelled render tasks during rapid zoom changes
      }
    }

    void render();
    return () => {
      cancelled = true;
      cancelRender?.();
    };
  }, [pdf, pageNumber, zoom]);

  const handleSurfaceClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (
      event.target !== event.currentTarget &&
      event.target !== canvasRef.current
    ) {
      return;
    }
    if (placementLabel) {
      const rect = event.currentTarget.getBoundingClientRect();
      const normX = Math.max(
        0,
        Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)),
      );
      const normY = Math.max(
        0,
        Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height)),
      );
      onPlaceAt(pageNumber, normX, normY);
    } else {
      onSelectField(null);
      setEditingTextId(null);
    }
  };

  const startDrag = (
    event: React.PointerEvent<HTMLElement>,
    field: PlacedField,
  ) => {
    if (editingTextId === field.id) return;
    event.stopPropagation();
    onSelectField(field.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    interactionRef.current = {
      mode: "drag",
      fieldId: field.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origX: field.x,
      origY: field.y,
      width: field.width,
      height: field.height,
    };
  };

  const startResize = (
    event: React.PointerEvent<HTMLButtonElement>,
    field: PlacedField,
  ) => {
    event.stopPropagation();
    onSelectField(field.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    interactionRef.current = {
      mode: "resize",
      fieldId: field.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origX: field.x,
      origY: field.y,
      origW: field.width,
      origH: field.height,
      aspectRatio: field.aspectRatio,
      isText: field.kind === "date" || field.kind === "text",
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const active = interactionRef.current;
    const container = wrapperRef.current;
    if (!active || !container) return;

    const rect = container.getBoundingClientRect();
    const dx = (event.clientX - active.startClientX) / Math.max(1, rect.width);
    const dy = (event.clientY - active.startClientY) / Math.max(1, rect.height);

    if (active.mode === "drag") {
      const nextX = clamp(active.origX + dx, 0, 1 - active.width);
      const nextY = clamp(active.origY + dy, 0, 1 - active.height);
      onUpdateField(active.fieldId, { x: nextX, y: nextY });
      return;
    }

    // Resize mode
    const minW = 0.04;
    let nextW = clamp(active.origW + dx, minW, 1 - active.origX);
    let nextH = active.origH + dy;

    if (!active.isText && active.aspectRatio && active.aspectRatio > 0) {
      const pxWidth = nextW * rect.width;
      const pxHeight = pxWidth / active.aspectRatio;
      nextH = pxHeight / Math.max(1, rect.height);
      if (active.origY + nextH > 1) {
        nextH = 1 - active.origY;
        const clampedPxW = nextH * rect.height * active.aspectRatio;
        nextW = clampedPxW / Math.max(1, rect.width);
      }
    } else {
      nextH = clamp(nextH, 0.024, 1 - active.origY);
    }

    onUpdateField(active.fieldId, { width: nextW, height: nextH });
  };

  const endInteraction = (event: React.PointerEvent<HTMLElement>) => {
    if (!interactionRef.current) return;
    interactionRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Already released
    }
  };

  return (
    <div
      id={`pdf-page-${pageNumber}`}
      className="flex flex-col items-center gap-2"
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: PDF page surface receives pointer placement clicks */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Keyboard placement/nudging is handled globally */}
      <div
        ref={wrapperRef}
        onClick={handleSurfaceClick}
        style={{ width: displayWidth, height: displayHeight }}
        className={cn(
          "relative shrink-0 bg-white shadow-md ring-1 ring-black/10 select-none",
          placementLabel && "cursor-crosshair ring-2 ring-primary/40",
        )}
      >
        <canvas
          ref={canvasRef}
          className={cn(
            "block size-full transition-opacity duration-150",
            isRendered ? "opacity-100" : "opacity-60",
          )}
        />

        {/* Placement Mode Cue */}
        {placementLabel && (
          <div className="pointer-events-none absolute top-3 left-3 border border-primary/30 bg-background/95 px-2.5 py-1 text-[10px] font-semibold tracking-wider text-foreground uppercase shadow-xs">
            Click anywhere to place {placementLabel}
          </div>
        )}

        {/* Placed Fields Layer */}
        {fields.map((field) => {
          const isSelected = field.id === selectedFieldId;
          const isTextField = field.kind === "date" || field.kind === "text";
          const fieldPxHeight = field.height * displayHeight;
          const fontSizePx = clamp(fieldPxHeight * 0.56, 9, 28);

          return (
            <fieldset
              key={field.id}
              aria-label={`${field.label} on page ${pageNumber}`}
              style={{
                left: `${field.x * 100}%`,
                top: `${field.y * 100}%`,
                width: `${field.width * 100}%`,
                height: `${field.height * 100}%`,
              }}
              onPointerDown={(e) => startDrag(e, field)}
              onPointerMove={handlePointerMove}
              onPointerUp={endInteraction}
              onPointerCancel={endInteraction}
              onDoubleClick={(e) => {
                if (isTextField) {
                  e.stopPropagation();
                  setEditingTextId(field.id);
                }
              }}
              className={cn(
                "group/field absolute m-0 flex min-w-0 items-center p-0 touch-none transition-shadow",
                isSelected
                  ? "z-20 border border-primary bg-primary/[0.03] shadow-sm ring-1 ring-primary/25 cursor-grab active:cursor-grabbing"
                  : "z-10 border border-transparent hover:border-foreground/40 hover:bg-muted/20 cursor-grab",
              )}
            >
              {/* Selected Field Floating Toolbar */}
              {isSelected && (
                <div
                  className="absolute -top-8 left-0 flex items-center gap-0.5 border border-primary bg-background px-1 py-0.5 shadow-sm"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <GripHorizontalIcon
                    className="mx-1 size-3 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="max-w-28 truncate pr-1 text-[10px] font-semibold tracking-wider text-foreground uppercase">
                    {field.kind}
                  </span>
                  <button
                    type="button"
                    aria-label="Duplicate field"
                    onClick={() => onDuplicateField(field.id)}
                    className="inline-flex size-5 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <CopyIcon className="size-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete field"
                    onClick={() => onDeleteField(field.id)}
                    className="inline-flex size-5 items-center justify-center text-destructive hover:bg-destructive/10"
                  >
                    <Trash2Icon className="size-3" />
                  </button>
                </div>
              )}

              {/* Field Body */}
              {isTextField ? (
                editingTextId === field.id ? (
                  <input
                    ref={editInputRef}
                    type="text"
                    value={field.text ?? ""}
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      onUpdateField(field.id, { text: e.target.value })
                    }
                    onBlur={() => setEditingTextId(null)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === "Escape") {
                        setEditingTextId(null);
                      }
                    }}
                    style={{
                      fontSize: `${fontSizePx}px`,
                      color: field.color ?? "#1a1a1a",
                    }}
                    className="size-full bg-white/95 px-1.5 font-sans outline-none"
                  />
                ) : (
                  <div
                    style={{
                      fontSize: `${fontSizePx}px`,
                      color: field.color ?? "#1a1a1a",
                    }}
                    className="flex size-full items-center overflow-hidden px-1.5 font-sans whitespace-nowrap"
                  >
                    {field.text || "Double-click to edit"}
                  </div>
                )
              ) : (
                field.imageDataUrl && (
                  // biome-ignore lint/performance/noImgElement: Client-side data URL preview
                  <img
                    src={field.imageDataUrl}
                    alt={field.label}
                    draggable={false}
                    className="pointer-events-none size-full object-contain"
                  />
                )
              )}

              {/* Resize Handle (bottom-right) */}
              {isSelected && (
                <button
                  type="button"
                  aria-label="Resize field"
                  onPointerDown={(e) => startResize(e, field)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={endInteraction}
                  onPointerCancel={endInteraction}
                  className="absolute -right-1.5 -bottom-1.5 size-3.5 cursor-nwse-resize border border-primary-foreground bg-primary shadow-xs"
                />
              )}
            </fieldset>
          );
        })}
      </div>

      <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase tabular-nums">
        Page {pageNumber}
      </span>
    </div>
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

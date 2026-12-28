"use client";

import {
  CalendarIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  FileUpIcon,
  MinusIcon,
  PenToolIcon,
  PlusIcon,
  RotateCcwIcon,
  ShieldCheckIcon,
  SignatureIcon,
  StampIcon,
  Trash2Icon,
  TypeIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppHeader } from "@/components/app-header";
import { PdfPageCanvas } from "@/components/pdf-page-canvas";
import { PdfThumbnails } from "@/components/pdf-thumbnails";
import { SignatureDialog } from "@/components/signature-dialog";
import { SignedResultDialog } from "@/components/signed-result-dialog";
import { StampDialog } from "@/components/stamp-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { Kbd } from "@/components/ui/kbd";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { UploadDropzone } from "@/components/upload-dropzone";
import { computeSha256, formatBytes, shortHash } from "@/lib/crypto";
import { flattenAndExportPdf } from "@/lib/pdf-export";
import { openPdfDocument } from "@/lib/pdf-viewer";
import { createSampleAgreementPdf } from "@/lib/sample-pdf";
import type {
  FieldKind,
  LoadedDocument,
  PlacedField,
  SavedAsset,
  SignedExportResult,
} from "@/lib/types";
import { cn } from "@/lib/utils";

type PendingPlacement =
  | { kind: "signature" | "initials" | "stamp"; asset: SavedAsset }
  | { kind: "date" | "text"; text: string; label: string };

const ZOOM_STEPS = [0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];

export function PaperTrailWorkbench() {
  const [doc, setDoc] = useState<LoadedDocument | null>(null);
  const [pdfProxy, setPdfProxy] = useState<PDFDocumentProxy | null>(null);
  const [isOpeningPdf, setIsOpeningPdf] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [activePage, setActivePage] = useState(1);
  const [assets, setAssets] = useState<SavedAsset[]>([]);
  const [fields, setFields] = useState<PlacedField[]>([]);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [pendingPlacement, setPendingPlacement] =
    useState<PendingPlacement | null>(null);

  const [sigDialogKind, setSigDialogKind] = useState<
    "signature" | "initials" | null
  >(null);
  const [stampDialogOpen, setStampDialogOpen] = useState(false);
  const [signedResult, setSignedResult] = useState<SignedExportResult | null>(
    null,
  );
  const [copiedDocHash, setCopiedDocHash] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const deskScrollRef = useRef<HTMLDivElement | null>(null);

  // Destroy previous PDF.js document proxy cleanly on replace/unmount
  useEffect(() => {
    return () => {
      if (pdfProxy) {
        void pdfProxy.loadingTask.destroy();
      }
    };
  }, [pdfProxy]);

  const loadPdfBytes = useCallback(
    async (bytes: Uint8Array, fileName: string) => {
      setIsOpeningPdf(true);
      try {
        const [{ pdf, pages }, sha256] = await Promise.all([
          openPdfDocument(bytes),
          computeSha256(bytes),
        ]);

        // Fit width comfortably on first open
        const containerW =
          deskScrollRef.current?.clientWidth ?? window.innerWidth - 480;
        const firstPageW = pages[0]?.width ?? 612;
        const idealZoom = Math.min(
          1.35,
          Math.max(0.65, Math.max(360, containerW - 64) / firstPageW),
        );

        setPdfProxy(pdf);
        setDoc({
          fileName,
          fileSize: bytes.byteLength,
          bytes,
          sha256,
          pageCount: pages.length,
          pages,
          loadedAt: new Date().toISOString(),
        });
        setZoom(Number(idealZoom.toFixed(2)));
        setActivePage(1);
        setFields([]);
        setSelectedFieldId(null);
        setPendingPlacement(null);
        setSignedResult(null);

        toast.add({
          type: "success",
          title: `Loaded ${fileName}`,
          description: `${pages.length} page${pages.length === 1 ? "" : "s"} · SHA-256 ${shortHash(sha256, 8, 6)}`,
        });
      } catch (error) {
        toast.add({
          type: "error",
          title: "Could not open PDF",
          description:
            error instanceof Error
              ? error.message
              : "Make sure the file is a valid, unencrypted PDF.",
        });
      } finally {
        setIsOpeningPdf(false);
      }
    },
    [],
  );

  const handleFileSelected = useCallback(
    async (file: File) => {
      if (
        file.type !== "application/pdf" &&
        !file.name.toLowerCase().endsWith(".pdf")
      ) {
        toast.add({
          type: "error",
          title: "Unsupported file type",
          description: "Please upload a PDF (.pdf) document.",
        });
        return;
      }
      const buffer = await file.arrayBuffer();
      await loadPdfBytes(new Uint8Array(buffer), file.name);
    },
    [loadPdfBytes],
  );

  const handleLoadSample = useCallback(async () => {
    setIsOpeningPdf(true);
    try {
      const sampleBytes = await createSampleAgreementPdf();
      await loadPdfBytes(sampleBytes, "PaperTrail-Sample-NDA.pdf");
    } catch {
      setIsOpeningPdf(false);
      toast.add({
        type: "error",
        title: "Could not generate sample PDF",
      });
    }
  }, [loadPdfBytes]);

  const handleResetDocument = () => {
    setDoc(null);
    setPdfProxy(null);
    setFields([]);
    setSelectedFieldId(null);
    setPendingPlacement(null);
    setSignedResult(null);
  };

  const handleAssetSaved = (asset: SavedAsset) => {
    setAssets((prev) => [asset, ...prev]);
    setPendingPlacement({ kind: asset.kind, asset });
    toast.add({
      type: "info",
      title: `${asset.label} ready`,
      description: "Click anywhere on a PDF page to place it.",
    });
  };

  const handleRemoveAsset = (assetId: string) => {
    setAssets((prev) => prev.filter((a) => a.id !== assetId));
    setPendingPlacement((prev) =>
      prev && "asset" in prev && prev.asset.id === assetId ? null : prev,
    );
  };

  const handleQuickTool = (kind: FieldKind) => {
    if (kind === "signature" || kind === "initials") {
      const existing = assets.find((a) => a.kind === kind);
      if (existing) {
        setPendingPlacement({ kind, asset: existing });
      } else {
        setSigDialogKind(kind);
      }
      return;
    }

    if (kind === "stamp") {
      const existing = assets.find((a) => a.kind === "stamp");
      if (existing) {
        setPendingPlacement({ kind: "stamp", asset: existing });
      } else {
        setStampDialogOpen(true);
      }
      return;
    }

    if (kind === "date") {
      const today = new Date().toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
      setPendingPlacement({ kind: "date", text: today, label: "Date Signed" });
      return;
    }

    setPendingPlacement({
      kind: "text",
      text: "Full Name",
      label: "Text Note",
    });
  };

  const handlePlaceAt = useCallback(
    (pageNumber: number, normX: number, normY: number) => {
      if (!pendingPlacement || !doc) return;
      const pageMeta = doc.pages[pageNumber - 1];
      if (!pageMeta) return;
      const pageAspect = pageMeta.width / Math.max(1, pageMeta.height);

      let width = 0.24;
      let height = 0.06;
      let field: PlacedField;

      if ("asset" in pendingPlacement) {
        const { asset } = pendingPlacement;
        const aspect = Math.max(0.25, Math.min(8, asset.aspectRatio || 3));
        width =
          asset.kind === "signature"
            ? 0.26
            : asset.kind === "initials"
              ? 0.1
              : 0.22;
        height = (width * pageAspect) / aspect;
        // Clamp unusually tall assets
        if (height > 0.22) {
          height = 0.22;
          width = (height * aspect) / pageAspect;
        }
        field = {
          id: crypto.randomUUID(),
          kind: asset.kind,
          pageNumber,
          x: clamp(normX - width / 2, 0, 1 - width),
          y: clamp(normY - height / 2, 0, 1 - height),
          width,
          height,
          imageDataUrl: asset.dataUrl,
          aspectRatio: aspect,
          label: asset.label,
        };
      } else {
        width = pendingPlacement.kind === "date" ? 0.18 : 0.24;
        height = 0.036;
        field = {
          id: crypto.randomUUID(),
          kind: pendingPlacement.kind,
          pageNumber,
          x: clamp(normX - width / 2, 0, 1 - width),
          y: clamp(normY - height / 2, 0, 1 - height),
          width,
          height,
          text: pendingPlacement.text,
          color: "#1a1a1a",
          label: pendingPlacement.label,
        };
      }

      setFields((prev) => [...prev, field]);
      setSelectedFieldId(field.id);
      setPendingPlacement(null);
    },
    [pendingPlacement, doc],
  );

  const handleUpdateField = useCallback(
    (fieldId: string, patch: Partial<PlacedField>) => {
      setFields((prev) =>
        prev.map((item) =>
          item.id === fieldId ? { ...item, ...patch } : item,
        ),
      );
    },
    [],
  );

  const handleDeleteField = useCallback((fieldId: string) => {
    setFields((prev) => prev.filter((item) => item.id !== fieldId));
    setSelectedFieldId((prev) => (prev === fieldId ? null : prev));
  }, []);

  const handleDuplicateField = useCallback((fieldId: string) => {
    setFields((prev) => {
      const source = prev.find((item) => item.id === fieldId);
      if (!source) return prev;
      const copy: PlacedField = {
        ...source,
        id: crypto.randomUUID(),
        x: clamp(source.x + 0.025, 0, 1 - source.width),
        y: clamp(source.y + 0.025, 0, 1 - source.height),
      };
      setSelectedFieldId(copy.id);
      return [...prev, copy];
    });
  }, []);

  const scrollToPage = useCallback((pageNumber: number) => {
    setActivePage(pageNumber);
    const el = document.getElementById(`pdf-page-${pageNumber}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const handleFitWidth = () => {
    if (!doc) return;
    const containerW = deskScrollRef.current?.clientWidth ?? 800;
    const pageW =
      doc.pages[activePage - 1]?.width ?? doc.pages[0]?.width ?? 612;
    const next = clamp((containerW - 64) / pageW, 0.5, 2);
    setZoom(Number(next.toFixed(2)));
  };

  const handleStepZoom = (direction: -1 | 1) => {
    if (direction === 1) {
      const next = ZOOM_STEPS.find((s) => s > zoom + 0.01) ?? 2;
      setZoom(next);
    } else {
      const next =
        [...ZOOM_STEPS].reverse().find((s) => s < zoom - 0.01) ?? 0.5;
      setZoom(next);
    }
  };

  // Keyboard shortcuts for field placement & nudging
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      const isTyping =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        (event.target as HTMLElement | null)?.isContentEditable;

      if (event.key === "Escape") {
        if (pendingPlacement) {
          setPendingPlacement(null);
        } else if (selectedFieldId) {
          setSelectedFieldId(null);
        }
        return;
      }

      if (isTyping || !selectedFieldId) return;

      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        handleDeleteField(selectedFieldId);
        return;
      }

      const step = event.shiftKey ? 0.02 : 0.005;
      if (
        event.key === "ArrowUp" ||
        event.key === "ArrowDown" ||
        event.key === "ArrowLeft" ||
        event.key === "ArrowRight"
      ) {
        event.preventDefault();
        setFields((prev) =>
          prev.map((item) => {
            if (item.id !== selectedFieldId) return item;
            let dx = 0;
            let dy = 0;
            if (event.key === "ArrowLeft") dx = -step;
            if (event.key === "ArrowRight") dx = step;
            if (event.key === "ArrowUp") dy = -step;
            if (event.key === "ArrowDown") dy = step;
            return {
              ...item,
              x: clamp(item.x + dx, 0, 1 - item.width),
              y: clamp(item.y + dy, 0, 1 - item.height),
            };
          }),
        );
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingPlacement, selectedFieldId, handleDeleteField]);

  const handleExport = async () => {
    if (!doc) return;
    if (fields.length === 0) {
      toast.add({
        type: "warning",
        title: "No fields placed yet",
        description:
          "Place a signature, initials, stamp, date, or text field before exporting.",
      });
      return;
    }

    setIsExporting(true);
    try {
      const result = await flattenAndExportPdf(doc, fields);
      setSignedResult(result);
    } catch (error) {
      toast.add({
        type: "error",
        title: "Export failed",
        description:
          error instanceof Error ? error.message : "Unable to flatten PDF.",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyDocHash = async () => {
    if (!doc) return;
    try {
      await navigator.clipboard.writeText(doc.sha256);
      setCopiedDocHash(true);
      window.setTimeout(() => setCopiedDocHash(false), 1500);
      toast.add({ type: "success", title: "Original SHA-256 copied" });
    } catch {
      toast.add({ type: "error", title: "Clipboard unavailable" });
    }
  };

  const fieldCountsByPage = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const f of fields) {
      counts[f.pageNumber] = (counts[f.pageNumber] ?? 0) + 1;
    }
    return counts;
  }, [fields]);

  const selectedField = useMemo(
    () => fields.find((f) => f.id === selectedFieldId) ?? null,
    [fields, selectedFieldId],
  );

  const placementLabel = pendingPlacement
    ? "asset" in pendingPlacement
      ? pendingPlacement.asset.label
      : pendingPlacement.label
    : null;

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      {/* Hidden input for replacing active PDF */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFileSelected(file);
          e.target.value = "";
        }}
      />

      {/* Top Application Header */}
      {!doc || !pdfProxy ? (
        <AppHeader contained />
      ) : (
        <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4 pt-[env(safe-area-inset-top,0px)]">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={handleResetDocument}
              className="flex shrink-0 items-center gap-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <SignatureIcon
                className="size-5 text-foreground"
                aria-hidden="true"
              />
              <span className="font-heading text-lg font-semibold tracking-tight">
                PaperTrail
              </span>
            </button>

            {doc && (
              <>
                <Separator
                  orientation="vertical"
                  className="hidden h-5 md:block"
                />
                <div className="hidden min-w-0 flex-col md:flex">
                  <span className="truncate text-xs font-medium text-foreground">
                    {doc.fileName}
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                    {doc.pageCount}p · {formatBytes(doc.fileSize)} ·{" "}
                    {shortHash(doc.sha256, 8, 6)}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Center Zoom & Page Controls */}
          {doc && (
            <div className="hidden items-center gap-1 border border-border bg-background p-0.5 sm:flex">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => handleStepZoom(-1)}
                      disabled={zoom <= 0.5}
                      aria-label="Zoom out"
                    />
                  }
                >
                  <MinusIcon />
                </TooltipTrigger>
                <TooltipContent>Zoom out</TooltipContent>
              </Tooltip>
              <span className="w-12 text-center font-mono text-[11px] font-medium tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => handleStepZoom(1)}
                      disabled={zoom >= 2}
                      aria-label="Zoom in"
                    />
                  }
                >
                  <PlusIcon />
                </TooltipTrigger>
                <TooltipContent>Zoom in</TooltipContent>
              </Tooltip>
              <Separator orientation="vertical" className="mx-0.5 h-4" />
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={handleFitWidth}
                className="px-2 text-[10px]"
              >
                Fit
              </Button>
            </div>
          )}

          {/* Right Primary Actions */}
          <div className="flex shrink-0 items-center gap-2">
            {doc ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <FileUpIcon data-icon="inline-start" />
                  <span className="hidden sm:inline">Replace PDF</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isExporting || fields.length === 0}
                  onClick={() => void handleExport()}
                >
                  {isExporting ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <DownloadIcon data-icon="inline-start" />
                  )}
                  Flatten & Download
                  {fields.length > 0 && (
                    <span className="ml-0.5 font-mono text-[10px] opacity-80 tabular-nums">
                      ({fields.length})
                    </span>
                  )}
                </Button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  render={<Link href="/dashboard" />}
                  nativeButton={false}
                >
                  Dashboard
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  render={<Link href="/verify" />}
                  nativeButton={false}
                >
                  Verify
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  render={<Link href="/docs" />}
                  nativeButton={false}
                >
                  Docs
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  render={<Link href="/envelopes" />}
                  nativeButton={false}
                >
                  Envelopes
                </Button>
              </div>
            )}
          </div>
        </header>
      )}

      {/* Main Content */}
      {!doc || !pdfProxy ? (
        <main
          id="main-content"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-background"
        >
          <UploadDropzone
            isLoading={isOpeningPdf}
            onFileSelected={(file) => void handleFileSelected(file)}
            onLoadSample={() => void handleLoadSample()}
          />
        </main>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
          {/* Left Page Thumbnails Rail */}
          <PdfThumbnails
            pdf={pdfProxy}
            pageCount={doc.pageCount}
            activePage={activePage}
            fieldCountsByPage={fieldCountsByPage}
            onSelectPage={scrollToPage}
          />

          {/* Center Scrollable PDF Desk */}
          <main
            ref={deskScrollRef}
            className="flex min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-muted/60"
          >
            {/* Active placement banner */}
            {placementLabel && (
              <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-primary/20 bg-primary px-4 py-2 text-primary-foreground">
                <span className="text-xs font-medium tracking-wide">
                  Placement mode active — click on any page to drop{" "}
                  <strong className="font-semibold">{placementLabel}</strong>.
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => setPendingPlacement(null)}
                >
                  <XIcon data-icon="inline-start" />
                  Cancel
                </Button>
              </div>
            )}

            <div className="flex flex-col items-center gap-8 px-6 py-8">
              {doc.pages.map((pageMeta) => (
                <PdfPageCanvas
                  key={pageMeta.pageNumber}
                  pdf={pdfProxy}
                  pageNumber={pageMeta.pageNumber}
                  baseWidth={pageMeta.width}
                  baseHeight={pageMeta.height}
                  zoom={zoom}
                  fields={fields.filter(
                    (f) => f.pageNumber === pageMeta.pageNumber,
                  )}
                  selectedFieldId={selectedFieldId}
                  placementLabel={placementLabel}
                  onSelectField={setSelectedFieldId}
                  onPlaceAt={handlePlaceAt}
                  onUpdateField={handleUpdateField}
                  onDeleteField={handleDeleteField}
                  onDuplicateField={handleDuplicateField}
                  onVisible={setActivePage}
                />
              ))}
            </div>
          </main>

          {/* Right Tools & Integrity Inspector */}
          <aside className="flex max-h-[42dvh] w-full shrink-0 flex-col border-t border-border bg-card md:max-h-none md:w-72 md:border-t-0 md:border-l">
            <ScrollArea className="min-h-0 flex-1">
              <div className="flex flex-col gap-5 p-4">
                {/* Place Fields Palette */}
                <section className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Place Fields
                    </h2>
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      P.{activePage}/{doc.pageCount}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <ToolButton
                      icon={PenToolIcon}
                      label="Signature"
                      active={pendingPlacement?.kind === "signature"}
                      onClick={() => handleQuickTool("signature")}
                    />
                    <ToolButton
                      icon={SignatureIcon}
                      label="Initials"
                      active={pendingPlacement?.kind === "initials"}
                      onClick={() => handleQuickTool("initials")}
                    />
                    <ToolButton
                      icon={StampIcon}
                      label="Stamp"
                      active={pendingPlacement?.kind === "stamp"}
                      onClick={() => handleQuickTool("stamp")}
                    />
                    <ToolButton
                      icon={CalendarIcon}
                      label="Date"
                      active={pendingPlacement?.kind === "date"}
                      onClick={() => handleQuickTool("date")}
                    />
                  </div>
                  <ToolButton
                    icon={TypeIcon}
                    label="Text Field"
                    active={pendingPlacement?.kind === "text"}
                    onClick={() => handleQuickTool("text")}
                    className="w-full"
                  />

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setSigDialogKind("signature")}
                    >
                      <PlusIcon data-icon="inline-start" />
                      New Sig
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setSigDialogKind("initials")}
                    >
                      <PlusIcon data-icon="inline-start" />
                      New Initials
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setStampDialogOpen(true)}
                    >
                      <PlusIcon data-icon="inline-start" />
                      New Stamp
                    </Button>
                  </div>
                </section>

                <Separator />

                {/* Selected Field Quick Edit (for Date / Text) */}
                {selectedField &&
                  (selectedField.kind === "date" ||
                    selectedField.kind === "text") && (
                    <>
                      <section className="flex flex-col gap-2">
                        <h2 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                          Edit {selectedField.kind}
                        </h2>
                        <Input
                          value={selectedField.text ?? ""}
                          onChange={(e) =>
                            handleUpdateField(selectedField.id, {
                              text: e.target.value,
                            })
                          }
                          className="h-9 text-xs"
                        />
                        <ToggleGroup
                          value={
                            selectedField.color ? [selectedField.color] : []
                          }
                          onValueChange={(values) => {
                            const next = values[0];
                            if (next) {
                              handleUpdateField(selectedField.id, {
                                color: next,
                              });
                            }
                          }}
                          spacing={1}
                        >
                          {["#1a1a1a", "#1e3a8a", "#991b1b", "#14532d"].map(
                            (hex) => (
                              <ToggleGroupItem
                                key={hex}
                                value={hex}
                                aria-label={`Text color ${hex}`}
                                className="size-8 p-0"
                              >
                                <span
                                  className="size-4 border border-black/15"
                                  style={{ backgroundColor: hex }}
                                />
                              </ToggleGroupItem>
                            ),
                          )}
                        </ToggleGroup>
                      </section>
                      <Separator />
                    </>
                  )}

                {/* Saved Assets Library */}
                <section className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Saved Assets
                    </h2>
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {assets.length}
                    </span>
                  </div>

                  {assets.length === 0 ? (
                    <p className="border border-dashed border-border p-3 text-xs leading-relaxed text-muted-foreground">
                      Create a signature, initials, or stamp above to reuse it
                      across pages.
                    </p>
                  ) : (
                    <ItemGroup className="gap-2">
                      {assets.map((asset) => {
                        const isArmed =
                          pendingPlacement &&
                          "asset" in pendingPlacement &&
                          pendingPlacement.asset.id === asset.id;
                        return (
                          <Item
                            key={asset.id}
                            variant="outline"
                            size="xs"
                            className={cn(
                              "flex-nowrap bg-background transition-[border-color,background-color] duration-150 ease-[var(--ease-out)]",
                              isArmed
                                ? "border-primary ring-1 ring-primary/30"
                                : "hover:border-foreground/40",
                            )}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setPendingPlacement({
                                  kind: asset.kind,
                                  asset,
                                })
                              }
                              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                            >
                              <div className="flex h-9 w-14 shrink-0 items-center justify-center border border-border bg-white p-1">
                                {/* biome-ignore lint/performance/noImgElement: Client-side data URL preview */}
                                <img
                                  src={asset.dataUrl}
                                  alt={asset.label}
                                  className="max-h-full max-w-full object-contain"
                                />
                              </div>
                              <ItemContent className="min-w-0">
                                <ItemTitle className="w-full truncate normal-case">
                                  {asset.label}
                                </ItemTitle>
                                <ItemDescription className="text-[10px] tracking-wider uppercase">
                                  {isArmed ? "Click page…" : asset.kind}
                                </ItemDescription>
                              </ItemContent>
                            </button>
                            <ItemActions>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={`Remove ${asset.label}`}
                                onClick={() => handleRemoveAsset(asset.id)}
                              >
                                <Trash2Icon />
                              </Button>
                            </ItemActions>
                          </Item>
                        );
                      })}
                    </ItemGroup>
                  )}
                </section>

                <Separator />

                {/* Placed Fields Inspector */}
                <section className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      Placed Fields
                    </h2>
                    {fields.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          setFields([]);
                          setSelectedFieldId(null);
                        }}
                      >
                        <RotateCcwIcon data-icon="inline-start" />
                        Clear
                      </Button>
                    )}
                  </div>

                  {fields.length === 0 ? (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      No fields placed yet. Pick a tool above and click anywhere
                      on the PDF.
                    </p>
                  ) : (
                    <ItemGroup className="gap-1.5">
                      {fields.map((field) => {
                        const isSelected = field.id === selectedFieldId;
                        return (
                          <Item
                            key={field.id}
                            variant={isSelected ? "muted" : "outline"}
                            size="xs"
                            className={cn(
                              "flex-nowrap transition-[border-color,background-color] duration-150 ease-[var(--ease-out)]",
                              isSelected
                                ? "border-primary"
                                : "bg-background hover:border-foreground/30",
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedFieldId(field.id);
                                scrollToPage(field.pageNumber);
                              }}
                              className="flex min-w-0 flex-1 text-left"
                            >
                              <ItemContent className="min-w-0">
                                <ItemTitle className="w-full truncate normal-case">
                                  {field.kind === "text" ||
                                  field.kind === "date"
                                    ? field.text || field.label
                                    : field.label}
                                </ItemTitle>
                                <ItemDescription className="font-mono text-[10px] uppercase tabular-nums">
                                  {field.kind} · Page {field.pageNumber}
                                </ItemDescription>
                              </ItemContent>
                            </button>
                            <ItemActions>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={`Delete ${field.label}`}
                                onClick={() => handleDeleteField(field.id)}
                              >
                                <Trash2Icon />
                              </Button>
                            </ItemActions>
                          </Item>
                        );
                      })}
                    </ItemGroup>
                  )}
                </section>

                <Separator />

                {/* Document Integrity Hash */}
                <section className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ShieldCheckIcon
                        className="size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <h2 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Original SHA-256
                      </h2>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => void handleCopyDocHash()}
                    >
                      {copiedDocHash ? (
                        <CheckIcon data-icon="inline-start" />
                      ) : (
                        <CopyIcon data-icon="inline-start" />
                      )}
                      Copy
                    </Button>
                  </div>
                  <code className="break-all border border-border bg-muted/40 p-2 font-mono text-[10px] leading-relaxed text-muted-foreground tabular-nums">
                    {doc.sha256}
                  </code>
                  <p className="text-[10px] leading-relaxed text-muted-foreground">
                    Export computes a second SHA-256 over the flattened PDF so
                    any alteration after signing is immediately detectable.
                  </p>
                </section>
              </div>
            </ScrollArea>

            {/* Footer Shortcuts Hint */}
            <div className="hidden shrink-0 flex-wrap items-center gap-1.5 border-t border-border bg-muted/40 px-4 py-2 text-[10px] tracking-wide text-muted-foreground md:flex">
              <Kbd>Arrows</Kbd>
              <span>nudge</span>
              <span>·</span>
              <Kbd>Del</Kbd>
              <span>remove</span>
              <span>·</span>
              <Kbd>Esc</Kbd>
              <span>cancel</span>
            </div>
          </aside>
        </div>
      )}

      {/* Dialogs */}
      <SignatureDialog
        open={sigDialogKind !== null}
        onOpenChange={(open) => {
          if (!open) setSigDialogKind(null);
        }}
        kind={sigDialogKind ?? "signature"}
        onSave={handleAssetSaved}
      />

      <StampDialog
        open={stampDialogOpen}
        onOpenChange={setStampDialogOpen}
        onSave={handleAssetSaved}
      />

      <SignedResultDialog
        result={signedResult}
        onClose={() => setSignedResult(null)}
      />
    </div>
  );
}

function ToolButton({
  icon: Icon,
  label,
  active,
  onClick,
  className,
}: {
  icon: React.ComponentType<{ className?: string; "data-icon"?: string }>;
  label: string;
  active?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <Button
      type="button"
      variant={active ? "default" : "outline"}
      size="sm"
      onClick={onClick}
      className={cn("justify-start px-3", className)}
    >
      <Icon data-icon="inline-start" />
      <span className="truncate">{label}</span>
    </Button>
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

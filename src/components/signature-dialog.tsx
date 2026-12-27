"use client";

import {
  EraserIcon,
  ImageUpIcon,
  PenToolIcon,
  TypeIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  processUploadedImage,
  renderTypedSignatureToPng,
  trimCanvasToPng,
} from "@/lib/image-utils";
import type { InkColor, SavedAsset, SignatureFontId } from "@/lib/types";

const INK_OPTIONS: Array<{ value: InkColor; label: string; swatch: string }> = [
  { value: "#1a1a1a", label: "Obsidian", swatch: "#1a1a1a" },
  { value: "#1e3a8a", label: "Navy Ink", swatch: "#1e3a8a" },
  { value: "#991b1b", label: "Crimson", swatch: "#991b1b" },
  { value: "#14532d", label: "Forest", swatch: "#14532d" },
];

const FONT_OPTIONS: Array<{
  id: SignatureFontId;
  label: string;
  cssVar: string;
}> = [
  {
    id: "great-vibes",
    label: "Classic",
    cssVar: "var(--font-sig-great-vibes), cursive",
  },
  {
    id: "dancing",
    label: "Script",
    cssVar: "var(--font-sig-dancing), cursive",
  },
  { id: "caveat", label: "Natural", cssVar: "var(--font-sig-caveat), cursive" },
  { id: "serif", label: "Editorial", cssVar: "var(--font-heading), serif" },
];

interface SignatureDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: "signature" | "initials";
  onSave: (asset: SavedAsset) => void;
}

export function SignatureDialog({
  open,
  onOpenChange,
  kind,
  onSave,
}: SignatureDialogProps) {
  const isInitials = kind === "initials";
  const [tab, setTab] = useState<"draw" | "type" | "upload">("draw");
  const [inkColor, setInkColor] = useState<InkColor>("#1e3a8a");
  const [strokeWidth, setStrokeWidth] = useState<number>(3);
  const [typedText, setTypedText] = useState<string>(
    isInitials ? "S.S." : "Sushil Sharma",
  );
  const [fontId, setFontId] = useState<SignatureFontId>("great-vibes");
  const [hasDrawn, setHasDrawn] = useState(false);
  const [uploadPreview, setUploadPreview] = useState<{
    dataUrl: string;
    aspectRatio: number;
    fileName: string;
  } | null>(null);
  const [removeBg, setRemoveBg] = useState(true);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [isProcessingUpload, setIsProcessingUpload] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const fontSampleRefs = useRef<Record<string, HTMLSpanElement | null>>({});

  // Reset placeholder value when switching between Signature and Initials
  useEffect(() => {
    if (open) {
      setTypedText(isInitials ? "A.B." : "Alex Rivera");
      setHasDrawn(false);
      setUploadPreview(null);
      setUploadedFile(null);
    }
  }, [open, isInitials]);

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  }, []);

  const getCanvasPoint = (
    event: React.PointerEvent<HTMLCanvasElement>,
  ): { x: number; y: number } => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const canvas = event.currentTarget;
    canvas.setPointerCapture(event.pointerId);
    const point = getCanvasPoint(event);
    isDrawingRef.current = true;
    lastPointRef.current = point;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = inkColor;
    ctx.beginPath();
    ctx.arc(point.x, point.y, strokeWidth * 0.85, 0, Math.PI * 2);
    ctx.fill();
    setHasDrawn(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !lastPointRef.current) return;
    event.preventDefault();
    const canvas = event.currentTarget;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const point = getCanvasPoint(event);
    const prev = lastPointRef.current;
    const midX = (prev.x + point.x) / 2;
    const midY = (prev.y + point.y) / 2;

    ctx.strokeStyle = inkColor;
    ctx.lineWidth = strokeWidth * 1.75;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    ctx.stroke();

    lastPointRef.current = point;
    setHasDrawn(true);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer already released
    }
  };

  const handleUploadChange = async (file: File | null, knockOut: boolean) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.add({
        type: "error",
        title: "Unsupported image format",
        description: "Upload a PNG, JPEG, or WebP image file.",
      });
      return;
    }
    setIsProcessingUpload(true);
    try {
      const processed = await processUploadedImage(file, {
        removeWhiteBackground: knockOut,
      });
      setUploadedFile(file);
      setUploadPreview({
        ...processed,
        fileName: file.name,
      });
    } catch (error) {
      toast.add({
        type: "error",
        title: "Could not read image",
        description:
          error instanceof Error
            ? error.message
            : "Try a different image file.",
      });
    } finally {
      setIsProcessingUpload(false);
    }
  };

  const handleSave = async () => {
    let result: { dataUrl: string; aspectRatio: number } | null = null;
    let label = isInitials ? "Initials" : "Signature";

    if (tab === "draw") {
      if (!canvasRef.current || !hasDrawn) {
        toast.add({
          type: "warning",
          title: "Nothing drawn yet",
          description: `Draw your ${isInitials ? "initials" : "signature"} on the pad before saving.`,
        });
        return;
      }
      result = trimCanvasToPng(canvasRef.current, 14);
      label = isInitials ? "Drawn Initials" : "Drawn Signature";
    } else if (tab === "type") {
      const clean = typedText.trim();
      if (!clean) {
        toast.add({
          type: "warning",
          title: "Text required",
          description: `Enter your ${isInitials ? "initials" : "full name"} to generate.`,
        });
        return;
      }
      await document.fonts.ready;
      const sampleEl = fontSampleRefs.current[fontId];
      const computedFamily = sampleEl
        ? window.getComputedStyle(sampleEl).fontFamily
        : "cursive";
      result = renderTypedSignatureToPng(clean, computedFamily, inkColor);
      label = isInitials ? `Initials (${clean})` : `Signature (${clean})`;
    } else {
      if (!uploadPreview) {
        toast.add({
          type: "warning",
          title: "No image uploaded",
          description: "Choose a PNG, JPEG, or WebP image to continue.",
        });
        return;
      }
      result = {
        dataUrl: uploadPreview.dataUrl,
        aspectRatio: uploadPreview.aspectRatio,
      };
      label = uploadPreview.fileName.replace(/\.[^.]+$/, "");
    }

    if (!result) {
      toast.add({
        type: "error",
        title: "Empty output",
        description: "Could not detect any ink to save. Try again.",
      });
      return;
    }

    onSave({
      id: crypto.randomUUID(),
      kind,
      label,
      dataUrl: result.dataUrl,
      aspectRatio: result.aspectRatio,
      createdAt: new Date().toISOString(),
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {isInitials ? "Create Initials" : "Create Signature"}
          </DialogTitle>
          <DialogDescription>
            Draw on the pad, type in a script font, or upload a transparent or
            white-background image. Saved locally in your session.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (value === "draw" || value === "type" || value === "upload") {
              setTab(value);
            }
          }}
        >
          <TabsList className="w-full">
            <TabsTrigger value="draw">
              <PenToolIcon data-icon="inline-start" />
              Draw
            </TabsTrigger>
            <TabsTrigger value="type">
              <TypeIcon data-icon="inline-start" />
              Type
            </TabsTrigger>
            <TabsTrigger value="upload">
              <ImageUpIcon data-icon="inline-start" />
              Upload
            </TabsTrigger>
          </TabsList>

          <TabsContent value="draw" className="pt-4">
            <div className="flex flex-col gap-4">
              <div className="relative border border-border bg-white">
                <canvas
                  ref={canvasRef}
                  width={isInitials ? 420 : 760}
                  height={isInitials ? 240 : 240}
                  className="block h-44 w-full touch-none cursor-crosshair"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                />
                <div className="pointer-events-none absolute inset-x-8 bottom-8 border-b border-dashed border-border" />
                {!hasDrawn && (
                  <p className="pointer-events-none absolute inset-x-0 bottom-12 text-center text-xs tracking-wider text-muted-foreground uppercase">
                    {isInitials ? "Sign initials here" : "Sign above the line"}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Ink
                  </span>
                  <ToggleGroup
                    value={[inkColor]}
                    onValueChange={(values) => {
                      const next = values[0] as InkColor | undefined;
                      if (next) setInkColor(next);
                    }}
                    spacing={1}
                  >
                    {INK_OPTIONS.map((option) => (
                      <ToggleGroupItem
                        key={option.value}
                        value={option.value}
                        aria-label={option.label}
                        className="size-8 p-0"
                      >
                        <span
                          className="size-4 border border-black/15"
                          style={{ backgroundColor: option.swatch }}
                        />
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>

                <div className="flex items-center gap-2">
                  <ToggleGroup
                    value={[String(strokeWidth)]}
                    onValueChange={(values) => {
                      const next = Number(values[0]);
                      if (Number.isFinite(next) && next > 0) {
                        setStrokeWidth(next);
                      }
                    }}
                    spacing={1}
                  >
                    {[2, 3, 4.5].map((weight, idx) => (
                      <ToggleGroupItem
                        key={weight}
                        value={String(weight)}
                        size="sm"
                        className="px-2.5 text-[11px]"
                      >
                        {idx === 0 ? "Fine" : idx === 1 ? "Med" : "Bold"}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={clearCanvas}
                    disabled={!hasDrawn}
                  >
                    <EraserIcon data-icon="inline-start" />
                    Clear
                  </Button>
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="type" className="pt-4">
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="sig-typed-input">
                  {isInitials ? "Initials" : "Full Name"}
                </FieldLabel>
                <Input
                  id="sig-typed-input"
                  value={typedText}
                  onChange={(e) => setTypedText(e.target.value)}
                  placeholder={isInitials ? "A.B." : "Alex Rivera"}
                  maxLength={isInitials ? 8 : 48}
                />
              </Field>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Ink Color
                </span>
                <ToggleGroup
                  value={[inkColor]}
                  onValueChange={(values) => {
                    const next = values[0] as InkColor | undefined;
                    if (next) setInkColor(next);
                  }}
                  spacing={1}
                >
                  {INK_OPTIONS.map((option) => (
                    <ToggleGroupItem
                      key={option.value}
                      value={option.value}
                      aria-label={option.label}
                      className="size-8 p-0"
                    >
                      <span
                        className="size-4 border border-black/15"
                        style={{ backgroundColor: option.swatch }}
                      />
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {FONT_OPTIONS.map((font) => {
                  const selected = fontId === font.id;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      onClick={() => setFontId(font.id)}
                      className={`flex min-h-20 flex-col items-center justify-center border bg-white px-3 py-2 text-center transition-colors ${
                        selected
                          ? "border-primary ring-2 ring-ring/40"
                          : "border-border hover:border-foreground/40"
                      }`}
                    >
                      <span
                        ref={(el) => {
                          fontSampleRefs.current[font.id] = el;
                        }}
                        className="truncate max-w-full text-3xl leading-none"
                        style={{
                          fontFamily: font.cssVar,
                          color: inkColor,
                        }}
                      >
                        {typedText.trim() ||
                          (isInitials ? "A.B." : "Alex Rivera")}
                      </span>
                      <span className="mt-2 text-[10px] font-semibold tracking-widest text-muted-foreground uppercase">
                        {font.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </FieldGroup>
          </TabsContent>

          <TabsContent value="upload" className="pt-4">
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="sig-upload-input">
                  Signature Image (PNG, JPEG, WebP)
                </FieldLabel>
                <Input
                  id="sig-upload-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    void handleUploadChange(file, removeBg);
                  }}
                />
                <FieldDescription>
                  Images stay strictly inside your browser and are trimmed
                  automatically.
                </FieldDescription>
              </Field>

              <Field orientation="horizontal">
                <Checkbox
                  id="sig-remove-bg"
                  checked={removeBg}
                  onCheckedChange={(checked) => {
                    const next = Boolean(checked);
                    setRemoveBg(next);
                    if (uploadedFile) {
                      void handleUploadChange(uploadedFile, next);
                    }
                  }}
                />
                <FieldLabel
                  htmlFor="sig-remove-bg"
                  className="font-normal text-muted-foreground"
                >
                  Remove light / white paper background
                </FieldLabel>
              </Field>

              {uploadPreview && (
                <Attachment
                  className="w-full"
                  size="sm"
                  state={isProcessingUpload ? "processing" : "done"}
                >
                  <AttachmentMedia variant="image">
                    {isProcessingUpload ? (
                      <Spinner />
                    ) : (
                      /* biome-ignore lint/performance/noImgElement: Client-side data URL thumbnail */
                      <img
                        src={uploadPreview.dataUrl}
                        alt={uploadPreview.fileName}
                      />
                    )}
                  </AttachmentMedia>
                  <AttachmentContent>
                    <AttachmentTitle>{uploadPreview.fileName}</AttachmentTitle>
                    <AttachmentDescription>
                      {isProcessingUpload
                        ? "Processing image…"
                        : uploadedFile
                          ? `${(uploadedFile.size / 1024).toFixed(1)} KB · ${removeBg ? "Background removed" : "Original background"}`
                          : "Ready to place"}
                    </AttachmentDescription>
                  </AttachmentContent>
                  <AttachmentActions>
                    <AttachmentAction
                      disabled={isProcessingUpload}
                      aria-label={`Remove ${uploadPreview.fileName}`}
                      onClick={() => {
                        setUploadPreview(null);
                        setUploadedFile(null);
                      }}
                    >
                      <XIcon />
                    </AttachmentAction>
                  </AttachmentActions>
                </Attachment>
              )}

              {uploadPreview ? (
                <div className="flex h-36 items-center justify-center border border-border bg-[repeating-conic-gradient(var(--muted)_0%_25%,transparent_0%_50%)_0_0/16px_16px] p-4">
                  {/* biome-ignore lint/performance/noImgElement: Client-side data URL preview */}
                  <img
                    src={uploadPreview.dataUrl}
                    alt="Uploaded signature preview"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              ) : (
                <div className="flex h-36 items-center justify-center border border-dashed border-border bg-muted/40 text-xs tracking-wider text-muted-foreground uppercase">
                  <span className={isProcessingUpload ? "shimmer" : undefined}>
                    {isProcessingUpload ? "Processing image…" : "Preview area"}
                  </span>
                </div>
              )}
            </FieldGroup>
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" onClick={() => void handleSave()}>
            Save & Place {isInitials ? "Initials" : "Signature"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

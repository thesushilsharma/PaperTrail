"use client";

import { ImageUpIcon, StampIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { processUploadedImage } from "@/lib/image-utils";
import { renderStampToDataUrl, STAMP_PRESETS } from "@/lib/stamp-presets";
import type { InkColor, SavedAsset } from "@/lib/types";

const STAMP_INKS: Array<{ value: InkColor; label: string }> = [
  { value: "#14532d", label: "Forest" },
  { value: "#1e3a8a", label: "Navy" },
  { value: "#991b1b", label: "Crimson" },
  { value: "#1a1a1a", label: "Charcoal" },
];

interface StampDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (asset: SavedAsset) => void;
}

export function StampDialog({ open, onOpenChange, onSave }: StampDialogProps) {
  const [tab, setTab] = useState<"preset" | "upload">("preset");
  const [label, setLabel] = useState("APPROVED");
  const [sublabel, setSublabel] = useState("AUTHORIZED");
  const [color, setColor] = useState<InkColor>("#14532d");
  const [style, setStyle] = useState<"rectangular" | "badge">("rectangular");
  const [includeDate, setIncludeDate] = useState(true);
  const [dateText, setDateText] = useState("");
  const [uploadPreview, setUploadPreview] = useState<{
    dataUrl: string;
    aspectRatio: number;
    fileName: string;
  } | null>(null);
  const [removeBg, setRemoveBg] = useState(true);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);

  useEffect(() => {
    if (open) {
      setDateText(new Date().toISOString().slice(0, 10));
    }
  }, [open]);

  const preview = useMemo(() => {
    if (!open || typeof document === "undefined") return null;
    try {
      return renderStampToDataUrl({
        label,
        sublabel,
        color,
        includeDate,
        dateText,
        style,
      });
    } catch {
      return null;
    }
  }, [open, label, sublabel, color, includeDate, dateText, style]);

  const handleUploadChange = async (file: File | null, knockOut: boolean) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.add({
        type: "error",
        title: "Unsupported image format",
        description: "Upload a PNG, JPEG, or WebP seal or stamp image.",
      });
      return;
    }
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
        title: "Could not read stamp image",
        description:
          error instanceof Error ? error.message : "Try another image.",
      });
    }
  };

  const handleSave = () => {
    if (tab === "preset") {
      const rendered = renderStampToDataUrl({
        label,
        sublabel,
        color,
        includeDate,
        dateText,
        style,
      });
      onSave({
        id: crypto.randomUUID(),
        kind: "stamp",
        label: `${label.trim().toUpperCase() || "STAMP"} Stamp`,
        dataUrl: rendered.dataUrl,
        aspectRatio: rendered.aspectRatio,
        createdAt: new Date().toISOString(),
      });
      onOpenChange(false);
      return;
    }

    if (!uploadPreview) {
      toast.add({
        type: "warning",
        title: "No stamp uploaded",
        description: "Upload an image file for your custom stamp.",
      });
      return;
    }

    onSave({
      id: crypto.randomUUID(),
      kind: "stamp",
      label: uploadPreview.fileName.replace(/\.[^.]+$/, ""),
      dataUrl: uploadPreview.dataUrl,
      aspectRatio: uploadPreview.aspectRatio,
      createdAt: new Date().toISOString(),
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Create Stamp</DialogTitle>
          <DialogDescription>
            Pick a classic rubber stamp preset or upload your company seal as an
            image.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (value === "preset" || value === "upload") setTab(value);
          }}
        >
          <TabsList className="w-full">
            <TabsTrigger value="preset">
              <StampIcon data-icon="inline-start" />
              Preset / Custom
            </TabsTrigger>
            <TabsTrigger value="upload">
              <ImageUpIcon data-icon="inline-start" />
              Upload Seal
            </TabsTrigger>
          </TabsList>

          <TabsContent value="preset" className="pt-4">
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-1.5">
                {STAMP_PRESETS.map((preset) => (
                  <Button
                    key={preset.id}
                    type="button"
                    size="xs"
                    variant={label === preset.label ? "default" : "outline"}
                    onClick={() => {
                      setLabel(preset.label);
                      setSublabel(preset.sublabel);
                      setColor(preset.color);
                    }}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>

              <div className="flex h-36 items-center justify-center border border-border bg-white p-4">
                {preview ? (
                  /* biome-ignore lint/performance/noImgElement: Client-side data URL preview */
                  <img
                    src={preview.dataUrl}
                    alt="Stamp preview"
                    className="max-h-24 w-auto object-contain"
                  />
                ) : null}
              </div>

              <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="stamp-label">Headline</FieldLabel>
                  <Input
                    id="stamp-label"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    maxLength={24}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="stamp-sublabel">Sublabel</FieldLabel>
                  <Input
                    id="stamp-sublabel"
                    value={sublabel}
                    onChange={(e) => setSublabel(e.target.value)}
                    maxLength={28}
                  />
                </Field>
              </FieldGroup>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Ink
                  </span>
                  <ToggleGroup
                    value={[color]}
                    onValueChange={(values) => {
                      const next = values[0] as InkColor | undefined;
                      if (next) setColor(next);
                    }}
                    spacing={1}
                  >
                    {STAMP_INKS.map((option) => (
                      <ToggleGroupItem
                        key={option.value}
                        value={option.value}
                        aria-label={option.label}
                        className="size-8 p-0"
                      >
                        <span
                          className="size-4 border border-black/15"
                          style={{ backgroundColor: option.value }}
                        />
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>

                <ToggleGroup
                  value={[style]}
                  onValueChange={(values) => {
                    const next = values[0];
                    if (next === "rectangular" || next === "badge") {
                      setStyle(next);
                    }
                  }}
                  spacing={1}
                >
                  <ToggleGroupItem value="rectangular" size="sm">
                    Classic
                  </ToggleGroupItem>
                  <ToggleGroupItem value="badge" size="sm">
                    Rounded
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Field orientation="horizontal" className="w-auto">
                  <Checkbox
                    id="stamp-include-date"
                    checked={includeDate}
                    onCheckedChange={(checked) =>
                      setIncludeDate(Boolean(checked))
                    }
                  />
                  <FieldLabel
                    htmlFor="stamp-include-date"
                    className="font-normal text-muted-foreground"
                  >
                    Include date line
                  </FieldLabel>
                </Field>
                {includeDate && (
                  <Input
                    aria-label="Stamp date"
                    value={dateText}
                    onChange={(e) => setDateText(e.target.value)}
                    className="h-8 w-36 font-mono text-xs tabular-nums"
                  />
                )}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="upload" className="pt-4">
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="stamp-upload-input">
                  Company Seal / Stamp Image
                </FieldLabel>
                <Input
                  id="stamp-upload-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    void handleUploadChange(file, removeBg);
                  }}
                />
                <FieldDescription>
                  PNG with transparency works best; JPEG seals can remove white
                  backgrounds automatically.
                </FieldDescription>
              </Field>

              <Field orientation="horizontal">
                <Checkbox
                  id="stamp-remove-bg"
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
                  htmlFor="stamp-remove-bg"
                  className="font-normal text-muted-foreground"
                >
                  Remove light / white background
                </FieldLabel>
              </Field>

              {uploadPreview && (
                <Attachment className="w-full" size="sm" state="done">
                  <AttachmentMedia variant="image">
                    {/* biome-ignore lint/performance/noImgElement: Client-side data URL thumbnail */}
                    <img
                      src={uploadPreview.dataUrl}
                      alt={uploadPreview.fileName}
                    />
                  </AttachmentMedia>
                  <AttachmentContent>
                    <AttachmentTitle>{uploadPreview.fileName}</AttachmentTitle>
                    <AttachmentDescription>
                      {uploadedFile
                        ? `${(uploadedFile.size / 1024).toFixed(1)} KB · ${removeBg ? "Background removed" : "Original background"}`
                        : "Ready to place"}
                    </AttachmentDescription>
                  </AttachmentContent>
                  <AttachmentActions>
                    <AttachmentAction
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
                    alt="Uploaded stamp preview"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              ) : (
                <div className="flex h-36 items-center justify-center border border-dashed border-border bg-muted/40 text-xs tracking-wider text-muted-foreground uppercase">
                  Stamp preview area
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
          <Button type="button" onClick={handleSave}>
            Save & Place Stamp
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

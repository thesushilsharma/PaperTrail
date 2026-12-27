"use client";

import "open-docx-editor/style.css";
import {
  ArrowLeftIcon,
  DownloadIcon,
  HistoryIcon,
  SaveIcon,
  SendIcon,
  SignatureIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type DocxEditorApi, mountDocxEditor } from "open-docx-editor";
import { exportPdf } from "open-docx-editor/pdf";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type { DocRow, DocVersionRow } from "@/db/schema";

interface DocEditorClientProps {
  initialDoc: DocRow;
  initialVersions: DocVersionRow[];
  authorName: string;
}

function toDocxFileName(title: string): string {
  const clean = title.replace(/[^\w\s-]/g, "").trim() || "document";
  return `${clean.replace(/\s+/g, "-")}.docx`;
}

export function DocEditorClient({
  initialDoc,
  initialVersions,
  authorName,
}: DocEditorClientProps) {
  const router = useRouter();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<DocxEditorApi | null>(null);

  const [title, setTitle] = useState(initialDoc.title);
  const [isLoadingFile, setIsLoadingFile] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<DocVersionRow[]>(initialVersions);
  const [snapshotLabel, setSnapshotLabel] = useState("");
  const [isSnapshotting, setIsSnapshotting] = useState(false);

  const titleRef = useRef(title);
  titleRef.current = title;

  const sessionStartRef = useRef<number>(0);
  const hasEditedRef = useRef(false);
  const saveCountRef = useRef(0);
  const beaconSentRef = useRef(false);

  const emitSessionClosed = useCallback(() => {
    if (beaconSentRef.current || sessionStartRef.current === 0) return;
    beaconSentRef.current = true;
    const durationSec = Math.max(
      0,
      Math.round((Date.now() - sessionStartRef.current) / 1000),
    );
    const payload = JSON.stringify({
      event: "doc_session_closed",
      outcome: hasEditedRef.current ? "edited" : "view_only",
      durationSec,
      saveCount: saveCountRef.current,
    });
    const url = `/api/docs/${initialDoc.id}/event`;
    if (typeof navigator !== "undefined" && navigator.sendBeacon) {
      const blob = new Blob([payload], { type: "application/json" });
      navigator.sendBeacon(url, blob);
    } else {
      void fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  }, [initialDoc.id]);

  useEffect(() => {
    sessionStartRef.current = Date.now();
    beaconSentRef.current = false;
    const onPageHide = () => emitSessionClosed();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      emitSessionClosed();
    };
  }, [emitSessionClosed]);

  const saveDocxBytesToServer = useCallback(
    async (bytes: Uint8Array) => {
      setIsSaving(true);
      try {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const res = await fetch(`/api/docs/${initialDoc.id}/file`, {
          method: "PUT",
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          },
          body: copy.buffer,
        });
        if (!res.ok) {
          const msg = await res.text().catch(() => `HTTP ${res.status}`);
          throw new Error(`Could not save document: ${msg}`);
        }
        setIsDirty(false);
        saveCountRef.current += 1;
        hasEditedRef.current = true;
        toast.add({ type: "success", title: "Saved .docx" });
      } finally {
        setIsSaving(false);
      }
    },
    [initialDoc.id],
  );

  // Mount open-docx-editor once on the client and load the stored .docx bytes
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    let cancelled = false;
    const editor = mountDocxEditor(el, {
      fileName: toDocxFileName(titleRef.current),
      author: authorName,
      zoom: "fitWidth",
      pdf: exportPdf,
      onChange: () => {
        if (!cancelled) {
          hasEditedRef.current = true;
          setIsDirty(true);
        }
      },
      onSaveFile: async (bytes) => {
        await saveDocxBytesToServer(bytes);
      },
      onError: (err) => {
        toast.add({
          type: "error",
          title: "Editor error",
          description:
            err instanceof Error ? err.message : "Could not process document.",
        });
      },
    });
    editorRef.current = editor;

    async function loadFile() {
      setIsLoadingFile(true);
      try {
        const res = await fetch(`/api/docs/${initialDoc.id}/file`, {
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error(`Failed to fetch document (${res.status})`);
        }
        const bytes = await res.arrayBuffer();
        if (cancelled) return;
        await editor.open(bytes, toDocxFileName(titleRef.current));
        if (!cancelled) {
          setIsDirty(false);
          setIsLoadingFile(false);
        }
      } catch (err) {
        if (!cancelled) {
          setIsLoadingFile(false);
          toast.add({
            type: "error",
            title: "Could not open .docx",
            description:
              err instanceof Error ? err.message : "Please try again.",
          });
        }
      }
    }

    void loadFile();

    return () => {
      cancelled = true;
      editor.destroy();
      editorRef.current = null;
    };
  }, [initialDoc.id, authorName, saveDocxBytesToServer]);

  const handleRename = async (nextTitle: string) => {
    setTitle(nextTitle);
    const trimmed = nextTitle.trim();
    if (!trimmed) return;
    await fetch(`/api/docs/${initialDoc.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: trimmed }),
    });
  };

  const handleSaveNow = async () => {
    const editor = editorRef.current;
    if (!editor) return;
    try {
      await editor.requestSave();
    } catch (err) {
      toast.add({
        type: "error",
        title: "Save failed",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    }
  };

  const handleDownloadDocx = () => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.download(toDocxFileName(title));
    void fetch(`/api/docs/${initialDoc.id}/event`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "doc_exported_docx" }),
    }).catch(() => {});
  };

  const handleDownloadPdf = async () => {
    const editor = editorRef.current;
    if (!editor) return;
    setIsExporting(true);
    try {
      const pdfName = toDocxFileName(title).replace(/\.docx$/i, ".pdf");
      await editor.downloadPdf(pdfName);
      void fetch(`/api/docs/${initialDoc.id}/event`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "doc_exported_pdf" }),
      }).catch(() => {});
      toast.add({ type: "success", title: "PDF exported" });
    } catch (err) {
      toast.add({
        type: "error",
        title: "PDF export failed",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleSendToSign = async () => {
    const editor = editorRef.current;
    if (!editor) return;
    setIsExporting(true);
    try {
      // Save latest .docx edits first
      if (editor.dirty) {
        await editor.requestSave();
      }

      const pdfBytes = await editor.exportPdf();
      const copy = new Uint8Array(pdfBytes.byteLength);
      copy.set(pdfBytes);
      const pdfName = toDocxFileName(title).replace(/\.docx$/i, ".pdf");
      const file = new File([copy.buffer], pdfName, {
        type: "application/pdf",
      });

      const formData = new FormData();
      formData.set("file", file);

      const res = await fetch(`/api/docs/${initialDoc.id}/convert`, {
        method: "POST",
        body: formData,
      });
      const payload = (await res.json()) as {
        envelopeId?: string;
        error?: string;
      };
      if (!res.ok || !payload.envelopeId) {
        toast.add({
          type: "error",
          title: "Could not create envelope",
          description: payload.error || "Please try again.",
        });
        return;
      }

      toast.add({
        type: "success",
        title: "Converted to PDF",
        description: "Opening signing envelope…",
      });
      router.push(`/envelopes/${payload.envelopeId}`);
    } catch (err) {
      toast.add({
        type: "error",
        title: "Hand-off failed",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleCreateSnapshot = async () => {
    const editor = editorRef.current;
    if (!editor) return;
    setIsSnapshotting(true);
    try {
      const bytes = editor.save();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const formData = new FormData();
      if (snapshotLabel.trim()) formData.set("label", snapshotLabel.trim());
      formData.set(
        "file",
        new File([copy.buffer], toDocxFileName(title), {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        }),
      );

      const res = await fetch(`/api/docs/${initialDoc.id}/versions`, {
        method: "POST",
        body: formData,
      });
      const payload = (await res.json()) as {
        version?: DocVersionRow;
        error?: string;
      };
      if (!res.ok || !payload.version) {
        toast.add({
          type: "error",
          title: "Could not save snapshot",
          description: payload.error,
        });
        return;
      }
      setVersions((prev) => [payload.version as DocVersionRow, ...prev]);
      setSnapshotLabel("");
      setIsDirty(false);
      toast.add({
        type: "success",
        title: `Saved v${payload.version.version_number}`,
      });
    } finally {
      setIsSnapshotting(false);
    }
  };

  const handleRestoreSnapshot = async (version: DocVersionRow) => {
    const editor = editorRef.current;
    if (!editor) return;
    const res = await fetch(`/api/docs/${initialDoc.id}/versions`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ versionId: version.id }),
    });
    if (!res.ok) {
      toast.add({ type: "error", title: "Could not restore version" });
      return;
    }
    const fileRes = await fetch(`/api/docs/${initialDoc.id}/file`, {
      cache: "no-store",
    });
    if (fileRes.ok) {
      await editor.open(await fileRes.arrayBuffer(), toDocxFileName(title));
      setIsDirty(false);
      setVersionsOpen(false);
      toast.add({
        type: "info",
        title: `Restored v${version.version_number} (${version.label})`,
      });
    }
  };

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      {/* PaperTrail Top Bar */}
      <header className="flex min-h-13 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-3 pt-[env(safe-area-inset-top,0px)] sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <Button
            variant="ghost"
            size="sm"
            render={<Link href="/docs" />}
            nativeButton={false}
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Docs
          </Button>
          <Separator orientation="vertical" className="h-5" />
          <SignatureIcon
            className="hidden size-4 shrink-0 sm:block"
            aria-hidden="true"
          />
          <Input
            aria-label="Document title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={(e) => void handleRename(e.target.value)}
            className="h-8 w-44 border-transparent bg-transparent px-2 text-sm font-semibold hover:border-border focus-visible:border-ring sm:w-64"
          />
          <Badge
            variant={isDirty ? "secondary" : "outline"}
            aria-live="polite"
            className="hidden min-w-18 justify-center sm:inline-flex"
          >
            <span className={isSaving ? "shimmer" : undefined}>
              {isSaving ? "Saving…" : isDirty ? "Unsaved" : "Saved"}
            </span>
          </Badge>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setVersionsOpen(true)}
          >
            <HistoryIcon data-icon="inline-start" />
            <span className="hidden md:inline">Versions</span>
            <span className="font-mono text-[10px] opacity-75 tabular-nums">
              ({versions.length})
            </span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSaving || isLoadingFile}
            onClick={() => void handleSaveNow()}
          >
            {isSaving ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <SaveIcon data-icon="inline-start" />
            )}
            <span className="hidden sm:inline">Save</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoadingFile}
            onClick={handleDownloadDocx}
          >
            <DownloadIcon data-icon="inline-start" />
            <span className="hidden sm:inline">.docx</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isExporting || isLoadingFile}
            onClick={() => void handleDownloadPdf()}
          >
            <DownloadIcon data-icon="inline-start" />
            <span className="hidden sm:inline">PDF</span>
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={isExporting || isLoadingFile}
            onClick={() => void handleSendToSign()}
          >
            {isExporting ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <SendIcon data-icon="inline-start" />
            )}
            Send to Sign
          </Button>
        </div>
      </header>

      {/* open-docx-editor Host */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {isLoadingFile && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-background/85">
            <Spinner className="size-6" />
            <span className="shimmer text-xs tracking-wider text-muted-foreground uppercase">
              Opening Word document…
            </span>
          </div>
        )}
        <div
          ref={hostRef}
          className="flex size-full min-h-0 flex-col overflow-hidden [&>*:first-child]:shrink-0 [&>*:nth-child(2)]:min-h-0 [&>*:nth-child(2)]:flex-1 [&>*:nth-child(2)]:overflow-auto [&_.odx-canvas]:min-h-full [&_.odx-canvas]:overflow-auto"
        />
      </div>

      {/* Version History Side Sheet */}
      <Sheet open={versionsOpen} onOpenChange={setVersionsOpen}>
        <SheetContent side="right" className="flex flex-col sm:max-w-md">
          <SheetHeader className="border-b border-border p-6">
            <SheetTitle>Version History</SheetTitle>
            <SheetDescription>
              Each snapshot stores a complete copy of the .docx file in your
              private storage. Restore any version at any time.
            </SheetDescription>
          </SheetHeader>

          <div className="flex min-h-0 flex-1 flex-col gap-4 p-6">
            <div className="flex items-center gap-2">
              <Input
                value={snapshotLabel}
                onChange={(e) => setSnapshotLabel(e.target.value)}
                placeholder="Label (e.g. Legal review v2)"
                className="flex-1"
              />
              <Button
                type="button"
                size="sm"
                disabled={isSnapshotting || isLoadingFile}
                onClick={() => void handleCreateSnapshot()}
              >
                {isSnapshotting && <Spinner data-icon="inline-start" />}
                Snapshot
              </Button>
            </div>

            <ScrollArea className="min-h-0 flex-1">
              <ItemGroup className="gap-2 pr-2">
                {versions.map((v) => (
                  <Item key={v.id} variant="outline" size="sm">
                    <ItemContent className="min-w-0">
                      <ItemTitle className="w-full normal-case">
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px]"
                        >
                          v{v.version_number}
                        </Badge>
                        <span className="truncate">{v.label}</span>
                      </ItemTitle>
                      <ItemDescription className="font-mono text-[10px] tabular-nums">
                        {v.author_name} ·{" "}
                        {new Date(v.created_at)
                          .toISOString()
                          .slice(0, 16)
                          .replace("T", " ")}{" "}
                        UTC
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={!v.docx_object_key}
                        onClick={() => void handleRestoreSnapshot(v)}
                      >
                        Restore
                      </Button>
                    </ItemActions>
                  </Item>
                ))}
              </ItemGroup>
            </ScrollArea>
          </div>

          <SheetFooter className="border-t border-border p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            <Button
              type="button"
              variant="outline"
              onClick={() => setVersionsOpen(false)}
            >
              Close
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}

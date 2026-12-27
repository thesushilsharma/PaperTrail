"use client";

import {
  AlignCenterIcon,
  AlignLeftIcon,
  ArrowLeftIcon,
  BoldIcon,
  CheckIcon,
  DownloadIcon,
  FileCheck2Icon,
  GitCommitHorizontalIcon,
  Heading1Icon,
  Heading2Icon,
  HistoryIcon,
  ItalicIcon,
  ListIcon,
  ListOrderedIcon,
  MessageSquarePlusIcon,
  MinusIcon,
  RotateCcwIcon,
  ScissorsIcon,
  SendIcon,
  SignatureIcon,
  TableIcon,
  Trash2Icon,
  UnderlineIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { MarginRuler } from "@/components/margin-ruler";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type {
  DocCommentRow,
  DocRow,
  DocVersionRow,
  PageSize,
} from "@/db/schema";
import { convertDocToPdfBytes } from "@/lib/doc-to-pdf";
import { triggerBlobDownload } from "@/lib/pdf-export";
import { cn } from "@/lib/utils";

type EditorMode = "edit" | "suggest" | "view";

interface TrackedChangeItem {
  index: number;
  kind: "ins" | "del";
  text: string;
}

interface DocEditorClientProps {
  initialDoc: DocRow;
  initialComments: DocCommentRow[];
  initialVersions: DocVersionRow[];
}

export function DocEditorClient({
  initialDoc,
  initialComments,
  initialVersions,
}: DocEditorClientProps) {
  const router = useRouter();
  const editorRef = useRef<HTMLDivElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const [title, setTitle] = useState(initialDoc.title);
  const [pageSize, setPageSize] = useState<PageSize>(initialDoc.page_size);
  const [marginLeft, setMarginLeft] = useState(initialDoc.margin_left);
  const [marginRight, setMarginRight] = useState(initialDoc.margin_right);
  const [marginTop] = useState(initialDoc.margin_top);
  const [marginBottom] = useState(initialDoc.margin_bottom);
  const [headerText, setHeaderText] = useState(initialDoc.header_text);
  const [footerText, setFooterText] = useState(initialDoc.footer_text);
  const [mode, setMode] = useState<EditorMode>(
    initialDoc.track_changes_enabled ? "suggest" : "edit",
  );
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty">(
    "saved",
  );
  const [isConverting, setIsConverting] = useState(false);

  const [comments, setComments] = useState<DocCommentRow[]>(initialComments);
  const [commentBody, setCommentBody] = useState("");
  const [commentQuote, setCommentQuote] = useState("");
  const [isAddingComment, setIsAddingComment] = useState(false);

  const [versions, setVersions] = useState<DocVersionRow[]>(initialVersions);
  const [snapshotLabel, setSnapshotLabel] = useState("");
  const [isSavingVersion, setIsSavingVersion] = useState(false);

  const [trackedChanges, setTrackedChanges] = useState<TrackedChangeItem[]>([]);
  const [sidebarTab, setSidebarTab] = useState<
    "comments" | "versions" | "changes"
  >("comments");

  const pageWidthPx = pageSize === "a4" ? 794 : 816;
  const pageMinHeightPx = pageSize === "a4" ? 1123 : 1056;

  const scanTrackedChanges = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const nodes = el.querySelectorAll("ins.track-ins, del.track-del");
    const items: TrackedChangeItem[] = [];
    nodes.forEach((node, idx) => {
      const kind = node.tagName.toLowerCase() === "del" ? "del" : "ins";
      const text = (node.textContent ?? "").trim();
      if (text) {
        items.push({ index: idx, kind, text });
      }
    });
    setTrackedChanges(items);
  }, []);

  // Initialize editor DOM once on mount
  useEffect(() => {
    if (editorRef.current) {
      editorRef.current.innerHTML = initialDoc.content_html;
      scanTrackedChanges();
    }
  }, [initialDoc.content_html, scanTrackedChanges]);

  const persistPatch = useCallback(
    async (patch: Partial<DocRow>) => {
      setSaveState("saving");
      try {
        const res = await fetch(`/api/docs/${initialDoc.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (!res.ok) {
          setSaveState("dirty");
          return;
        }
        setSaveState("saved");
      } catch {
        setSaveState("dirty");
      }
    },
    [initialDoc.id],
  );

  const scheduleSave = useCallback(
    (override?: Partial<DocRow>) => {
      setSaveState("dirty");
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        const html = editorRef.current?.innerHTML ?? "";
        void persistPatch({
          title,
          page_size: pageSize,
          margin_left: marginLeft,
          margin_right: marginRight,
          header_text: headerText,
          footer_text: footerText,
          content_html: html,
          track_changes_enabled: mode === "suggest",
          ...override,
        });
      }, 650);
    },
    [
      title,
      pageSize,
      marginLeft,
      marginRight,
      headerText,
      footerText,
      mode,
      persistPatch,
    ],
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const execCmd = (command: string, value?: string) => {
    if (mode === "view") return;
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    scanTrackedChanges();
    scheduleSave();
  };

  const insertHtml = (snippet: string) => {
    if (mode === "view") return;
    editorRef.current?.focus();
    document.execCommand("insertHTML", false, snippet);
    scanTrackedChanges();
    scheduleSave();
  };

  const wrapSelectionAsTracked = (kind: "ins" | "del") => {
    if (mode === "view") return;
    const selection = window.getSelection();
    const selectedText = selection?.toString() ?? "";
    const text =
      selectedText || (kind === "ins" ? "proposed text" : "removed text");
    const cls = kind === "ins" ? "track-ins" : "track-del";
    const escaped = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    insertHtml(`<${kind} class="${cls}">${escaped}</${kind}>`);
    setSidebarTab("changes");
  };

  const applySingleChange = (index: number, action: "accept" | "reject") => {
    const el = editorRef.current;
    if (!el) return;
    const nodes = el.querySelectorAll("ins.track-ins, del.track-del");
    const target = nodes[index];
    if (!target) return;
    const isDel = target.tagName.toLowerCase() === "del";
    if ((isDel && action === "accept") || (!isDel && action === "reject")) {
      target.remove();
    } else {
      const textNode = document.createTextNode(target.textContent ?? "");
      target.replaceWith(textNode);
    }
    scanTrackedChanges();
    scheduleSave();
  };

  const applyAllChanges = (action: "accept" | "reject") => {
    const el = editorRef.current;
    if (!el) return;
    const nodes = Array.from(
      el.querySelectorAll("ins.track-ins, del.track-del"),
    );
    for (const node of nodes) {
      const isDel = node.tagName.toLowerCase() === "del";
      if ((isDel && action === "accept") || (!isDel && action === "reject")) {
        node.remove();
      } else {
        node.replaceWith(document.createTextNode(node.textContent ?? ""));
      }
    }
    scanTrackedChanges();
    scheduleSave();
    toast.add({
      type: "success",
      title:
        action === "accept" ? "Accepted all changes" : "Rejected all changes",
    });
  };

  const captureQuoteFromSelection = () => {
    const text = window.getSelection()?.toString().trim() ?? "";
    if (text) {
      setCommentQuote(text.slice(0, 300));
    }
    setSidebarTab("comments");
  };

  const handleAddComment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!commentBody.trim()) return;
    setIsAddingComment(true);
    try {
      const res = await fetch(`/api/docs/${initialDoc.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: commentBody.trim(),
          quote: commentQuote.trim(),
        }),
      });
      const payload = (await res.json()) as {
        comment?: DocCommentRow;
        error?: string;
      };
      if (!res.ok || !payload.comment) {
        toast.add({
          type: "error",
          title: payload.error || "Could not comment",
        });
        return;
      }
      setComments((prev) => [payload.comment as DocCommentRow, ...prev]);
      setCommentBody("");
      setCommentQuote("");
    } finally {
      setIsAddingComment(false);
    }
  };

  const handleToggleComment = async (comment: DocCommentRow) => {
    const res = await fetch(`/api/docs/${initialDoc.id}/comments`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commentId: comment.id,
        resolved: !comment.resolved,
      }),
    });
    if (res.ok) {
      const { comment: updated } = (await res.json()) as {
        comment: DocCommentRow;
      };
      setComments((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    const res = await fetch(`/api/docs/${initialDoc.id}/comments`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commentId }),
    });
    if (res.ok) {
      setComments((prev) => prev.filter((item) => item.id !== commentId));
    }
  };

  const handleSaveSnapshot = async () => {
    setIsSavingVersion(true);
    try {
      const res = await fetch(`/api/docs/${initialDoc.id}/versions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: snapshotLabel.trim() || undefined,
          content_html: editorRef.current?.innerHTML ?? "",
          header_text: headerText,
          footer_text: footerText,
          margin_left: marginLeft,
          margin_right: marginRight,
        }),
      });
      const payload = (await res.json()) as {
        version?: DocVersionRow;
        error?: string;
      };
      if (!res.ok || !payload.version) {
        toast.add({
          type: "error",
          title: payload.error || "Could not save snapshot",
        });
        return;
      }
      setVersions((prev) => [payload.version as DocVersionRow, ...prev]);
      setSnapshotLabel("");
      toast.add({
        type: "success",
        title: `Saved v${payload.version.version_number}`,
      });
    } finally {
      setIsSavingVersion(false);
    }
  };

  const handleRestoreVersion = async (version: DocVersionRow) => {
    const res = await fetch(`/api/docs/${initialDoc.id}/versions`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ versionId: version.id }),
    });
    if (!res.ok) {
      toast.add({ type: "error", title: "Could not restore version" });
      return;
    }
    if (editorRef.current) {
      editorRef.current.innerHTML = version.content_html;
    }
    setHeaderText(version.header_text);
    setFooterText(version.footer_text);
    setMarginLeft(version.margin_left);
    setMarginRight(version.margin_right);
    scanTrackedChanges();
    setSaveState("saved");
    toast.add({
      type: "info",
      title: `Restored v${version.version_number} (${version.label})`,
    });
  };

  const buildCurrentPdf = async (): Promise<Uint8Array> => {
    const contentHtml = editorRef.current?.innerHTML ?? "";
    const response = await fetch(`/api/docs/${initialDoc.id}/pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        pageSize,
        marginLeft,
        marginRight,
        marginTop,
        marginBottom,
        headerText,
        footerText,
        contentHtml,
        acceptTrackChanges: true,
      }),
    });

    if (response.ok) {
      return new Uint8Array(await response.arrayBuffer());
    }

    // Fallback to client-side pdf-lib renderer if server font fetch / WASM fails
    return convertDocToPdfBytes({
      title,
      pageSize,
      marginLeftPx: marginLeft,
      marginRightPx: marginRight,
      marginTopPx: marginTop,
      marginBottomPx: marginBottom,
      headerText,
      footerText,
      contentHtml,
      acceptTrackChanges: true,
    });
  };

  const handleDownloadPdf = async () => {
    setIsConverting(true);
    try {
      const pdfBytes = await buildCurrentPdf();
      const safeName = title.replace(/[^\w\s-]/g, "").trim() || "document";
      triggerBlobDownload(
        pdfBytes,
        `${safeName.replace(/\s+/g, "-")}.pdf`,
        "application/pdf",
      );
      toast.add({ type: "success", title: "PDF downloaded" });
    } catch (error) {
      toast.add({
        type: "error",
        title: "Conversion failed",
        description: error instanceof Error ? error.message : "Unknown error",
      });
    } finally {
      setIsConverting(false);
    }
  };

  const handleConvertAndHandOff = async () => {
    setIsConverting(true);
    try {
      // Ensure latest draft is persisted first
      await persistPatch({
        title,
        page_size: pageSize,
        margin_left: marginLeft,
        margin_right: marginRight,
        header_text: headerText,
        footer_text: footerText,
        content_html: editorRef.current?.innerHTML ?? "",
        track_changes_enabled: mode === "suggest",
      });

      const pdfBytes = await buildCurrentPdf();
      const copy = new Uint8Array(pdfBytes.byteLength);
      copy.set(pdfBytes);
      const safeName = title.replace(/[^\w\s-]/g, "").trim() || "document";
      const file = new File(
        [copy.buffer],
        `${safeName.replace(/\s+/g, "-")}.pdf`,
        { type: "application/pdf" },
      );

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
          title: "Hand-off failed",
          description: payload.error || "Could not create signing envelope.",
        });
        return;
      }

      toast.add({
        type: "success",
        title: "Converted to immutable PDF",
        description: "Opening Phase 2 signing envelope…",
      });
      router.push(`/dashboard/${payload.envelopeId}`);
    } catch (error) {
      toast.add({
        type: "error",
        title: "Conversion failed",
        description: error instanceof Error ? error.message : "Unknown error",
      });
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      {/* Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4">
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
            onChange={(e) => {
              setTitle(e.target.value);
              scheduleSave({ title: e.target.value });
            }}
            className="h-8 w-44 border-transparent bg-transparent px-2 text-sm font-semibold hover:border-border focus-visible:border-ring sm:w-64"
          />
          <Badge variant="outline" className="hidden sm:inline-flex">
            {saveState === "saving"
              ? "Saving…"
              : saveState === "dirty"
                ? "Unsaved"
                : "Saved"}
          </Badge>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <ToggleGroup
            value={[pageSize]}
            onValueChange={(vals) => {
              const next = vals[0] as PageSize | undefined;
              if (next) {
                setPageSize(next);
                scheduleSave({ page_size: next });
              }
            }}
            spacing={0}
            className="hidden md:flex"
          >
            <ToggleGroupItem
              value="letter"
              size="sm"
              className="px-2.5 text-[10px]"
            >
              Letter
            </ToggleGroupItem>
            <ToggleGroupItem
              value="a4"
              size="sm"
              className="px-2.5 text-[10px]"
            >
              A4
            </ToggleGroupItem>
          </ToggleGroup>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isConverting}
            onClick={() => void handleDownloadPdf()}
          >
            <DownloadIcon data-icon="inline-start" />
            <span className="hidden sm:inline">PDF</span>
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={isConverting}
            onClick={() => void handleConvertAndHandOff()}
          >
            {isConverting ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <SendIcon data-icon="inline-start" />
            )}
            Send to Sign
          </Button>
        </div>
      </header>

      {/* Authoring Toolbar Ribbon */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <ToolbarBtn
            label="Heading 1"
            onClick={() => execCmd("formatBlock", "H1")}
            disabled={mode === "view"}
          >
            <Heading1Icon className="size-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Heading 2"
            onClick={() => execCmd("formatBlock", "H2")}
            disabled={mode === "view"}
          >
            <Heading2Icon className="size-3.5" />
          </ToolbarBtn>
          <Separator orientation="vertical" className="mx-1 h-4" />
          <ToolbarBtn
            label="Bold"
            onClick={() => execCmd("bold")}
            disabled={mode === "view"}
          >
            <BoldIcon className="size-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Italic"
            onClick={() => execCmd("italic")}
            disabled={mode === "view"}
          >
            <ItalicIcon className="size-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Underline"
            onClick={() => execCmd("underline")}
            disabled={mode === "view"}
          >
            <UnderlineIcon className="size-3.5" />
          </ToolbarBtn>
          <Separator orientation="vertical" className="mx-1 h-4" />
          <ToolbarBtn
            label="Align left"
            onClick={() => execCmd("justifyLeft")}
            disabled={mode === "view"}
          >
            <AlignLeftIcon className="size-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Align center"
            onClick={() => execCmd("justifyCenter")}
            disabled={mode === "view"}
          >
            <AlignCenterIcon className="size-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Bullet list"
            onClick={() => execCmd("insertUnorderedList")}
            disabled={mode === "view"}
          >
            <ListIcon className="size-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Numbered list"
            onClick={() => execCmd("insertOrderedList")}
            disabled={mode === "view"}
          >
            <ListOrderedIcon className="size-3.5" />
          </ToolbarBtn>
          <Separator orientation="vertical" className="mx-1 h-4" />
          <ToolbarBtn
            label="Insert horizontal rule"
            onClick={() => execCmd("insertHorizontalRule")}
            disabled={mode === "view"}
          >
            <MinusIcon className="size-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Insert table"
            onClick={() =>
              insertHtml(
                "<table><thead><tr><th>Column A</th><th>Column B</th></tr></thead><tbody><tr><td>Value</td><td>Value</td></tr></tbody></table><p></p>",
              )
            }
            disabled={mode === "view"}
          >
            <TableIcon className="size-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Insert page break"
            onClick={() =>
              insertHtml(
                '<div class="doc-page-break" contenteditable="false"></div><p></p>',
              )
            }
            disabled={mode === "view"}
          >
            <ScissorsIcon className="size-3.5" />
          </ToolbarBtn>
          <Separator orientation="vertical" className="mx-1 h-4" />
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={mode === "view"}
            onClick={() => wrapSelectionAsTracked("ins")}
          >
            + Ins
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={mode === "view"}
            onClick={() => wrapSelectionAsTracked("del")}
          >
            − Del
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={captureQuoteFromSelection}
          >
            <MessageSquarePlusIcon data-icon="inline-start" />
            Comment
          </Button>
        </div>

        {/* Edit / Suggest / View Mode Toggle */}
        <ToggleGroup
          value={[mode]}
          onValueChange={(vals) => {
            const next = vals[0] as EditorMode | undefined;
            if (next) {
              setMode(next);
              scheduleSave({ track_changes_enabled: next === "suggest" });
            }
          }}
          spacing={0}
        >
          <ToggleGroupItem
            value="edit"
            size="sm"
            className="px-2.5 text-[10px]"
          >
            Edit
          </ToggleGroupItem>
          <ToggleGroupItem
            value="suggest"
            size="sm"
            className="px-2.5 text-[10px]"
          >
            Suggest
          </ToggleGroupItem>
          <ToggleGroupItem
            value="view"
            size="sm"
            className="px-2.5 text-[10px]"
          >
            View
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      {/* Interactive Margin Ruler */}
      <MarginRuler
        pageWidthPx={pageWidthPx}
        marginLeftPx={marginLeft}
        marginRightPx={marginRight}
        disabled={mode === "view"}
        onChange={({ marginLeft: ml, marginRight: mr }) => {
          setMarginLeft(ml);
          setMarginRight(mr);
          scheduleSave({ margin_left: ml, margin_right: mr });
        }}
      />

      {/* Main Editor Workspace + Right Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Paper Sheet Desk */}
        <main className="flex min-w-0 flex-1 flex-col items-center overflow-y-auto bg-muted/60 px-6 py-8">
          <div
            style={{
              width: pageWidthPx,
              minHeight: pageMinHeightPx,
              paddingLeft: marginLeft,
              paddingRight: marginRight,
            }}
            className="flex shrink-0 flex-col border border-border bg-white py-10 shadow-md"
          >
            {/* Editable Header */}
            <input
              type="text"
              value={headerText}
              disabled={mode === "view"}
              onChange={(e) => {
                setHeaderText(e.target.value);
                scheduleSave({ header_text: e.target.value });
              }}
              placeholder="Document header (appears on every PDF page)"
              className="mb-6 border-b border-dashed border-transparent pb-2 font-mono text-[10px] tracking-widest text-muted-foreground uppercase outline-none hover:border-border focus:border-primary disabled:opacity-70"
            />

            {/* Editable Rich Body */}
            <div
              ref={editorRef}
              contentEditable={mode !== "view"}
              suppressContentEditableWarning
              onInput={() => {
                scanTrackedChanges();
                scheduleSave();
              }}
              className={cn(
                "doc-prose flex-1",
                mode === "suggest" && "ring-1 ring-emerald-500/20",
              )}
            />

            {/* Editable Footer */}
            <div className="mt-10 flex items-center justify-between gap-4 border-t border-dashed border-transparent pt-3 hover:border-border">
              <input
                type="text"
                value={footerText}
                disabled={mode === "view"}
                onChange={(e) => {
                  setFooterText(e.target.value);
                  scheduleSave({ footer_text: e.target.value });
                }}
                placeholder="Document footer (appears on every PDF page)"
                className="flex-1 bg-transparent font-mono text-[10px] text-muted-foreground outline-none disabled:opacity-70"
              />
              <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                Page 1 of …
              </span>
            </div>
          </div>
        </main>

        {/* Right Authoring Sidebar */}
        <aside className="flex w-80 shrink-0 flex-col border-l border-border bg-card">
          <Tabs
            value={sidebarTab}
            onValueChange={(v) => {
              if (v === "comments" || v === "versions" || v === "changes") {
                setSidebarTab(v);
              }
            }}
            className="flex min-h-0 flex-1 flex-col gap-0"
          >
            <TabsList className="w-full shrink-0 border-b border-border bg-muted/40">
              <TabsTrigger value="comments" className="text-[10px]">
                Comments ({comments.filter((c) => !c.resolved).length})
              </TabsTrigger>
              <TabsTrigger value="versions" className="text-[10px]">
                Versions ({versions.length})
              </TabsTrigger>
              <TabsTrigger value="changes" className="text-[10px]">
                Changes ({trackedChanges.length})
              </TabsTrigger>
            </TabsList>

            {/* COMMENTS TAB */}
            <TabsContent
              value="comments"
              className="flex min-h-0 flex-1 flex-col"
            >
              <form
                onSubmit={(e) => void handleAddComment(e)}
                className="flex shrink-0 flex-col gap-2 border-b border-border p-3"
              >
                {commentQuote && (
                  <div className="flex items-start justify-between gap-2 border-l-2 border-primary bg-muted/50 px-2 py-1 text-[11px] italic text-muted-foreground">
                    <span className="line-clamp-2">
                      &ldquo;{commentQuote}&rdquo;
                    </span>
                    <button
                      type="button"
                      onClick={() => setCommentQuote("")}
                      aria-label="Clear quote"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </div>
                )}
                <Input
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Add a review comment…"
                  className="h-9 text-xs"
                />
                <Button
                  type="submit"
                  size="xs"
                  disabled={isAddingComment || !commentBody.trim()}
                >
                  {isAddingComment && <Spinner data-icon="inline-start" />}
                  Post Comment
                </Button>
              </form>

              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col gap-2 p-3">
                  {comments.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Highlight text and click Comment to start a thread.
                    </p>
                  ) : (
                    comments.map((comment) => (
                      <div
                        key={comment.id}
                        className={cn(
                          "flex flex-col gap-1.5 border border-border p-3 text-xs",
                          comment.resolved && "bg-muted/40 opacity-70",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold">
                            {comment.author_name}
                          </span>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label={
                                comment.resolved
                                  ? "Reopen comment"
                                  : "Resolve comment"
                              }
                              onClick={() => void handleToggleComment(comment)}
                            >
                              {comment.resolved ? (
                                <RotateCcwIcon />
                              ) : (
                                <CheckIcon />
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="Delete comment"
                              onClick={() =>
                                void handleDeleteComment(comment.id)
                              }
                            >
                              <Trash2Icon />
                            </Button>
                          </div>
                        </div>
                        {comment.quote && (
                          <p className="border-l-2 border-border pl-2 text-[11px] italic text-muted-foreground">
                            {comment.quote}
                          </p>
                        )}
                        <p className="leading-relaxed text-foreground">
                          {comment.body}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </ScrollArea>
            </TabsContent>

            {/* VERSIONS TAB */}
            <TabsContent
              value="versions"
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="flex shrink-0 flex-col gap-2 border-b border-border p-3">
                <Input
                  value={snapshotLabel}
                  onChange={(e) => setSnapshotLabel(e.target.value)}
                  placeholder="Snapshot label (e.g. Legal review)"
                  className="h-9 text-xs"
                />
                <Button
                  type="button"
                  size="xs"
                  disabled={isSavingVersion}
                  onClick={() => void handleSaveSnapshot()}
                >
                  {isSavingVersion ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <HistoryIcon data-icon="inline-start" />
                  )}
                  Save Snapshot
                </Button>
              </div>
              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col gap-2 p-3">
                  {versions.map((v) => (
                    <div
                      key={v.id}
                      className="flex flex-col gap-1.5 border border-border p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px]"
                          >
                            v{v.version_number}
                          </Badge>
                          <span className="truncate font-medium">
                            {v.label}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => void handleRestoreVersion(v)}
                        >
                          Restore
                        </Button>
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {v.author_name} ·{" "}
                        {new Date(v.created_at)
                          .toISOString()
                          .slice(0, 16)
                          .replace("T", " ")}{" "}
                        UTC
                      </span>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </TabsContent>

            {/* TRACK CHANGES TAB */}
            <TabsContent
              value="changes"
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border p-3">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  <GitCommitHorizontalIcon
                    className="size-3.5"
                    aria-hidden="true"
                  />
                  Redlines
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={trackedChanges.length === 0}
                    onClick={() => applyAllChanges("accept")}
                  >
                    <FileCheck2Icon data-icon="inline-start" />
                    Accept All
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={trackedChanges.length === 0}
                    onClick={() => applyAllChanges("reject")}
                  >
                    Reject
                  </Button>
                </div>
              </div>

              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col gap-2 p-3">
                  {trackedChanges.length === 0 ? (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      No pending tracked changes. Select text and click{" "}
                      <strong>+ Ins</strong> or <strong>− Del</strong> to
                      propose redlines.
                    </p>
                  ) : (
                    trackedChanges.map((change) => (
                      <div
                        key={`${change.kind}-${change.index}`}
                        className="flex flex-col gap-2 border border-border p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Badge
                            variant={
                              change.kind === "ins"
                                ? "secondary"
                                : "destructive"
                            }
                            className="uppercase"
                          >
                            {change.kind === "ins" ? "Insertion" : "Deletion"}
                          </Badge>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              onClick={() =>
                                applySingleChange(change.index, "accept")
                              }
                            >
                              Accept
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              onClick={() =>
                                applySingleChange(change.index, "reject")
                              }
                            >
                              Reject
                            </Button>
                          </div>
                        </div>
                        <p className="line-clamp-3 font-mono text-[11px] text-muted-foreground">
                          {change.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </aside>
      </div>
    </div>
  );
}

function ToolbarBtn({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

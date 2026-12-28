"use client";

import "open-docx-editor/style.css";
import {
  ArrowLeftIcon,
  DownloadIcon,
  HistoryIcon,
  PlusIcon,
  SaveIcon,
  SendIcon,
  SignatureIcon,
  Trash2Icon,
  UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type DocxEditorApi, mountDocxEditor } from "open-docx-editor";
import { exportPdf } from "open-docx-editor/pdf";
import { useCallback, useEffect, useRef, useState } from "react";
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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import type {
  DocCollaboratorRow,
  DocRole,
  DocRow,
  DocVersionRow,
} from "@/db/schema";
import { canDoc, DOC_ROLE_INFO } from "@/lib/doc-roles";

interface DocEditorClientProps {
  initialDoc: DocRow;
  initialVersions: DocVersionRow[];
  initialCollaborators: DocCollaboratorRow[];
  userRole: DocRole;
  authorName: string;
}

function toDocxFileName(title: string): string {
  const clean = title.replace(/[^\w\s-]/g, "").trim() || "document";
  return `${clean.replace(/\s+/g, "-")}.docx`;
}

export function DocEditorClient({
  initialDoc,
  initialVersions,
  initialCollaborators,
  userRole,
  authorName,
}: DocEditorClientProps) {
  const canEdit = canDoc(userRole, "edit");
  const canSaveVersion = canDoc(userRole, "saveVersion");
  const canRestoreVersion = canDoc(userRole, "restoreVersion");
  const canConvert = canDoc(userRole, "convert");
  const canManageAccess = canDoc(userRole, "manageAccess");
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

  const [shareOpen, setShareOpen] = useState(false);
  const [collaborators, setCollaborators] =
    useState<DocCollaboratorRow[]>(initialCollaborators);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<
    "editor" | "reviewer" | "viewer"
  >("reviewer");
  const [isInviting, setIsInviting] = useState(false);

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

  // Warn before accidentally closing a tab with unsaved .docx edits
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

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

  const handleInviteCollaborator = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (!inviteEmail.trim()) return;
    setIsInviting(true);
    try {
      const res = await fetch(`/api/docs/${initialDoc.id}/collaborators`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: inviteName.trim(),
          email: inviteEmail.trim(),
          role: inviteRole,
        }),
      });
      const data = (await res.json()) as {
        collaborator?: DocCollaboratorRow;
        error?: string;
      };
      if (!res.ok || !data.collaborator) {
        toast.add({
          type: "error",
          title: "Could not add collaborator",
          description: data.error,
        });
        return;
      }
      setCollaborators((prev) => [
        ...prev,
        data.collaborator as DocCollaboratorRow,
      ]);
      setInviteName("");
      setInviteEmail("");
      toast.add({
        type: "success",
        title: `Shared with ${data.collaborator.email}`,
      });
    } finally {
      setIsInviting(false);
    }
  };

  const handleChangeCollaboratorRole = async (
    collaboratorId: string,
    role: "editor" | "reviewer" | "viewer",
  ) => {
    const res = await fetch(`/api/docs/${initialDoc.id}/collaborators`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collaboratorId, role }),
    });
    const data = (await res.json()) as {
      collaborator?: DocCollaboratorRow;
      error?: string;
    };
    if (!res.ok || !data.collaborator) {
      toast.add({
        type: "error",
        title: "Could not update role",
        description: data.error,
      });
      return;
    }
    setCollaborators((prev) =>
      prev.map((c) =>
        c.id === collaboratorId ? (data.collaborator as DocCollaboratorRow) : c,
      ),
    );
    toast.add({ type: "success", title: "Role updated" });
  };

  const handleRemoveCollaborator = async (collab: DocCollaboratorRow) => {
    const res = await fetch(`/api/docs/${initialDoc.id}/collaborators`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collaboratorId: collab.id }),
    });
    if (!res.ok) {
      toast.add({ type: "error", title: "Could not remove collaborator" });
      return;
    }
    setCollaborators((prev) => prev.filter((c) => c.id !== collab.id));
    toast.add({ type: "info", title: `Removed ${collab.email}` });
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
            disabled={!canEdit}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={(e) => void handleRename(e.target.value)}
            className="h-8 w-44 border-transparent bg-transparent px-2 text-sm font-semibold hover:border-border focus-visible:border-ring sm:w-64"
          />
          <Badge variant="outline" className="hidden uppercase sm:inline-flex">
            {DOC_ROLE_INFO[userRole].label}
          </Badge>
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
            onClick={() => setShareOpen(true)}
          >
            <UsersIcon data-icon="inline-start" />
            <span className="hidden md:inline">Share</span>
            {collaborators.length > 0 && (
              <span className="font-mono text-[10px] opacity-75 tabular-nums">
                ({collaborators.length})
              </span>
            )}
          </Button>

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
            disabled={!canEdit || isSaving || isLoadingFile}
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
            disabled={!canConvert || isExporting || isLoadingFile}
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
                disabled={!canSaveVersion || isSnapshotting || isLoadingFile}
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
                        disabled={!canRestoreVersion || !v.docx_object_key}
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

      {/* Share & Collaborator RBAC Dialog */}
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Share & Access Control</DialogTitle>
            <DialogDescription>
              Grant signed-in users Editor, Reviewer, or Viewer access to this
              document. All role changes and denied actions are logged in the
              Audit Log.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-5">
            {canManageAccess && (
              <form
                onSubmit={(e) => void handleInviteCollaborator(e)}
                className="flex flex-col gap-3"
              >
                <FieldGroup className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <Field>
                    <FieldLabel htmlFor="collab-name" className="sr-only">
                      Name
                    </FieldLabel>
                    <Input
                      id="collab-name"
                      placeholder="Full name"
                      value={inviteName}
                      onChange={(e) => setInviteName(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="collab-email" className="sr-only">
                      Email
                    </FieldLabel>
                    <Input
                      id="collab-email"
                      type="email"
                      autoComplete="email"
                      spellCheck={false}
                      required
                      placeholder="colleague@company.com…"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                    />
                  </Field>
                  <Select
                    value={inviteRole}
                    onValueChange={(v) => {
                      if (
                        v === "editor" ||
                        v === "reviewer" ||
                        v === "viewer"
                      ) {
                        setInviteRole(v);
                      }
                    }}
                  >
                    <SelectTrigger
                      aria-label="Collaborator role"
                      className="w-28"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="editor">Editor</SelectItem>
                        <SelectItem value="reviewer">Reviewer</SelectItem>
                        <SelectItem value="viewer">Viewer</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </FieldGroup>
                <Button type="submit" size="sm" disabled={isInviting}>
                  {isInviting ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <PlusIcon data-icon="inline-start" />
                  )}
                  Add Collaborator
                </Button>
              </form>
            )}

            <Separator />

            <div className="flex flex-col gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Collaborators ({collaborators.length})
              </span>
              {collaborators.length === 0 ? (
                <p className="border border-dashed border-border p-3 text-xs text-muted-foreground">
                  Only the document owner has access right now.
                </p>
              ) : (
                <ItemGroup className="gap-2">
                  {collaborators.map((collab) => (
                    <Item key={collab.id} variant="outline" size="xs">
                      <ItemContent className="min-w-0">
                        <ItemTitle className="w-full truncate normal-case">
                          {collab.name || collab.email}
                        </ItemTitle>
                        <ItemDescription className="truncate font-mono text-[10px]">
                          {collab.email}
                        </ItemDescription>
                      </ItemContent>
                      <ItemActions>
                        {canManageAccess ? (
                          <>
                            <Select
                              value={collab.role}
                              onValueChange={(v) => {
                                if (
                                  v === "editor" ||
                                  v === "reviewer" ||
                                  v === "viewer"
                                ) {
                                  void handleChangeCollaboratorRole(
                                    collab.id,
                                    v,
                                  );
                                }
                              }}
                            >
                              <SelectTrigger
                                aria-label={`Role for ${collab.email}`}
                                className="h-8 w-26 text-xs"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectGroup>
                                  <SelectItem value="editor">Editor</SelectItem>
                                  <SelectItem value="reviewer">
                                    Reviewer
                                  </SelectItem>
                                  <SelectItem value="viewer">Viewer</SelectItem>
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`Remove ${collab.email}`}
                              onClick={() =>
                                void handleRemoveCollaborator(collab)
                              }
                            >
                              <Trash2Icon />
                            </Button>
                          </>
                        ) : (
                          <Badge variant="outline" className="uppercase">
                            {collab.role}
                          </Badge>
                        )}
                      </ItemActions>
                    </Item>
                  ))}
                </ItemGroup>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(["editor", "reviewer", "viewer"] as const).map((r) => (
                <div
                  key={r}
                  className="flex flex-col gap-0.5 border border-border bg-muted/25 p-2.5"
                >
                  <span className="text-[10px] font-semibold tracking-wider uppercase">
                    {DOC_ROLE_INFO[r].label}
                  </span>
                  <span className="text-[10px] leading-snug text-muted-foreground">
                    {DOC_ROLE_INFO[r].description}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShareOpen(false)}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

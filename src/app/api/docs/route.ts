import { randomUUID } from "node:crypto";
import { desc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  type DocRole,
  docCollaborators,
  docs,
  docVersions,
  PAGE_SIZES,
} from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { generateStarterDocx } from "@/lib/docx-templates";
import { sha256Hex } from "@/lib/server-crypto";
import { uploadDocxObject } from "@/lib/storage";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const MAX_DOCX_BYTES = 25 * 1024 * 1024; // 25 MB

const createDocSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  template: z.enum(["agreement", "blank"]).default("agreement"),
  pageSize: z.enum(PAGE_SIZES).optional(),
});

export async function GET() {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const normalizedEmail = (session.user.email ?? "").trim().toLowerCase();
  const sharedEntries = await db
    .select({ doc_id: docCollaborators.doc_id, role: docCollaborators.role })
    .from(docCollaborators)
    .where(
      normalizedEmail
        ? or(
            eq(docCollaborators.user_id, session.user.id),
            sql`LOWER(${docCollaborators.email}) = ${normalizedEmail}`,
          )
        : eq(docCollaborators.user_id, session.user.id),
    );
  const sharedRoleMap = new Map<string, DocRole>();
  for (const entry of sharedEntries) {
    sharedRoleMap.set(entry.doc_id, entry.role);
  }

  const sharedIds = [...sharedRoleMap.keys()];
  const rows = await db
    .select()
    .from(docs)
    .where(
      sharedIds.length > 0
        ? or(eq(docs.owner_id, session.user.id), inArray(docs.id, sharedIds))
        : eq(docs.owner_id, session.user.id),
    )
    .orderBy(desc(docs.updated_at))
    .limit(100);

  return Response.json(
    {
      docs: rows.map((row) => ({
        ...row,
        access_role:
          row.owner_id === session.user.id
            ? ("owner" as DocRole)
            : (sharedRoleMap.get(row.id) ?? ("viewer" as DocRole)),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const contentType = request.headers.get("content-type") ?? "";
  let title = "Untitled Document";
  let pageSize: (typeof PAGE_SIZES)[number] = "letter";
  let docxBytes: Uint8Array;
  let versionLabel = "Initial draft";
  let isUpload = false;

  if (contentType.includes("multipart/form-data")) {
    isUpload = true;
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return Response.json(
        { error: "Expected multipart form data" },
        { status: 400 },
      );
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return Response.json(
        { error: "A .docx file is required" },
        { status: 400 },
      );
    }
    if (file.size === 0 || file.size > MAX_DOCX_BYTES) {
      return Response.json(
        { error: "File must be between 1 byte and 25 MB" },
        { status: 400 },
      );
    }
    if (!file.name.toLowerCase().endsWith(".docx")) {
      return Response.json(
        { error: "Only .docx Word files are supported" },
        { status: 400 },
      );
    }

    const rawTitle = String(formData.get("title") ?? "").trim();
    title = (rawTitle || file.name.replace(/\.docx$/i, "")).slice(0, 160);
    docxBytes = new Uint8Array(await file.arrayBuffer());
    versionLabel = `Imported ${file.name}`;
  } else {
    let body: z.infer<typeof createDocSchema>;
    try {
      body = createDocSchema.parse(await request.json().catch(() => ({})));
    } catch {
      return Response.json(
        { error: "Invalid request payload" },
        { status: 400 },
      );
    }

    pageSize = body.pageSize ?? "letter";
    title =
      body.title ||
      (body.template === "agreement"
        ? "Master Services & NDA Agreement"
        : "Untitled Document");
    docxBytes = await generateStarterDocx(body.template, { title, pageSize });
    versionLabel =
      body.template === "agreement" ? "Agreement template" : "Blank document";
  }

  const docId = randomUUID();
  const currentKey = `docs/${docId}/current.docx`;
  const v1Key = `docs/${docId}/v1.docx`;
  const hash = sha256Hex(docxBytes);

  await Promise.all([
    uploadDocxObject(currentKey, docxBytes),
    uploadDocxObject(v1Key, docxBytes),
  ]);

  const [created] = await db
    .insert(docs)
    .values({
      id: docId,
      owner_id: session.user.id,
      title,
      page_size: pageSize,
      docx_object_key: currentKey,
      file_size: docxBytes.byteLength,
      sha256: hash,
      content_html: "",
    })
    .returning();

  await db.insert(docVersions).values({
    doc_id: created.id,
    version_number: 1,
    label: versionLabel,
    author_name: session.user.name || session.user.email || "Owner",
    content_html: "",
    docx_object_key: v1Key,
  });

  await safeLogWorkspaceAudit({
    ownerId: session.user.id,
    category: "doc",
    resourceType: "doc",
    resourceId: created.id,
    resourceTitle: created.title,
    action: isUpload ? "doc_uploaded" : "doc_created",
    outcome: "allowed",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Owner",
    actorEmail: session.user.email || "",
    sha256After: hash,
    request,
    metadata: { fileSize: docxBytes.byteLength, label: versionLabel },
  });

  return Response.json(
    { doc: created },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}

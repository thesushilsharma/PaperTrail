import { z } from "zod";
import { PAGE_SIZES } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { canDoc, getDocAccess } from "@/lib/doc-rbac";
import { renderDocWithTakumi } from "@/lib/takumi-doc-pdf";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const uuidSchema = z.string().uuid();

const pdfRequestSchema = z.object({
  title: z.string().max(160).optional(),
  pageSize: z.enum(PAGE_SIZES).optional(),
  marginLeft: z.number().int().min(24).max(200).optional(),
  marginRight: z.number().int().min(24).max(200).optional(),
  marginTop: z.number().int().min(32).max(160).optional(),
  marginBottom: z.number().int().min(32).max(160).optional(),
  headerText: z.string().max(240).optional(),
  footerText: z.string().max(240).optional(),
  contentHtml: z.string().max(500_000).optional(),
  acceptTrackChanges: z.boolean().optional(),
});

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid document ID" }, { status: 400 });
  }

  const access = await getDocAccess(id, session.user);
  if (!access) {
    return Response.json({ error: "Document not found" }, { status: 404 });
  }
  if (!canDoc(access.role, "export")) {
    return Response.json(
      { error: "You do not have permission to export this document" },
      { status: 403 },
    );
  }
  const { doc } = access;

  let body: z.infer<typeof pdfRequestSchema> = {};
  try {
    body = pdfRequestSchema.parse(await request.json().catch(() => ({})));
  } catch {
    return Response.json(
      { error: "Invalid PDF render options" },
      { status: 400 },
    );
  }

  try {
    const pdfBytes = await renderDocWithTakumi({
      title: body.title ?? doc.title,
      pageSize: body.pageSize ?? doc.page_size,
      marginLeftPx: body.marginLeft ?? doc.margin_left,
      marginRightPx: body.marginRight ?? doc.margin_right,
      marginTopPx: body.marginTop ?? doc.margin_top,
      marginBottomPx: body.marginBottom ?? doc.margin_bottom,
      headerText: body.headerText ?? doc.header_text,
      footerText: body.footerText ?? doc.footer_text,
      contentHtml: body.contentHtml ?? doc.content_html,
      acceptTrackChanges: body.acceptTrackChanges ?? true,
    });

    const safeName =
      (body.title ?? doc.title).replace(/[^\w\s-]/g, "").trim() || "document";

    await safeLogWorkspaceAudit({
      ownerId: doc.owner_id,
      category: "doc",
      resourceType: "doc",
      resourceId: doc.id,
      resourceTitle: doc.title,
      action: "doc_exported_pdf",
      outcome: "view_only",
      actorId: session.user.id,
      actorName: session.user.name || session.user.email || "User",
      actorEmail: session.user.email || "",
      sha256After: doc.sha256,
      request,
      metadata: { engine: "takumi-pdf", role: access.role },
    });

    return new Response(
      new Uint8Array(
        pdfBytes.buffer.slice(
          pdfBytes.byteOffset,
          pdfBytes.byteOffset + pdfBytes.byteLength,
        ) as ArrayBuffer,
      ),
      {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${safeName.replace(/\s+/g, "-")}.pdf"`,
          "X-PDF-Engine": "takumi-pdf",
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("[takumi-pdf render error]", error);
    return Response.json(
      {
        error: error instanceof Error ? error.message : "Failed to render PDF",
      },
      { status: 500 },
    );
  }
}

import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { docs, docVersions, PAGE_SIZES } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { DEFAULT_AGREEMENT_TEMPLATE } from "@/lib/doc-templates";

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

  const rows = await db
    .select()
    .from(docs)
    .where(eq(docs.owner_id, session.user.id))
    .orderBy(desc(docs.updated_at))
    .limit(100);

  return Response.json(
    { docs: rows },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: z.infer<typeof createDocSchema>;
  try {
    body = createDocSchema.parse(await request.json().catch(() => ({})));
  } catch {
    return Response.json({ error: "Invalid request payload" }, { status: 400 });
  }

  const useTemplate = body.template === "agreement";
  const title =
    body.title ||
    (useTemplate ? DEFAULT_AGREEMENT_TEMPLATE.title : "Untitled Document");
  const contentHtml = useTemplate
    ? DEFAULT_AGREEMENT_TEMPLATE.contentHtml
    : "<h1>Untitled Document</h1><p>Start drafting here…</p>";

  const [created] = await db
    .insert(docs)
    .values({
      owner_id: session.user.id,
      title,
      page_size: body.pageSize ?? DEFAULT_AGREEMENT_TEMPLATE.pageSize,
      header_text: useTemplate ? DEFAULT_AGREEMENT_TEMPLATE.headerText : "",
      footer_text: useTemplate ? DEFAULT_AGREEMENT_TEMPLATE.footerText : "",
      content_html: contentHtml,
    })
    .returning();

  // Seed v1 initial snapshot
  await db.insert(docVersions).values({
    doc_id: created.id,
    version_number: 1,
    label: "Initial draft",
    author_name: session.user.name || session.user.email || "Owner",
    content_html: created.content_html,
    header_text: created.header_text,
    footer_text: created.footer_text,
    margin_left: created.margin_left,
    margin_right: created.margin_right,
  });

  return Response.json(
    { doc: created },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}

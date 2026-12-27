import { eq } from "drizzle-orm";
import { db } from "@/db";
import { envelopeSigners, envelopes } from "@/db/schema";
import { sha256Hex } from "@/lib/server-crypto";
import { downloadPdfObject } from "@/lib/storage";

type Context = {
  params: Promise<{ token: string }>;
};

export async function GET(_request: Request, { params }: Context) {
  const { token } = await params;
  if (!token || token.length < 16) {
    return Response.json({ error: "Invalid signing link" }, { status: 400 });
  }

  const tokenHash = sha256Hex(token);
  const [match] = await db
    .select({
      envelope: envelopes,
      expiresAt: envelopeSigners.expires_at,
    })
    .from(envelopeSigners)
    .innerJoin(envelopes, eq(envelopes.id, envelopeSigners.envelope_id))
    .where(eq(envelopeSigners.token_hash, tokenHash))
    .limit(1);

  if (!match) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  if (match.expiresAt && new Date(match.expiresAt).getTime() < Date.now()) {
    return Response.json(
      { error: "This signing link has expired" },
      { status: 410 },
    );
  }

  const key =
    match.envelope.signed_object_key ?? match.envelope.original_object_key;
  const bytes = await downloadPdfObject(key);

  return new Response(
    new Uint8Array(
      bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer,
    ),
    {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${match.envelope.file_name.replace(/["\r\n]/g, "")}"`,
        "Cache-Control": "no-store",
      },
    },
  );
}

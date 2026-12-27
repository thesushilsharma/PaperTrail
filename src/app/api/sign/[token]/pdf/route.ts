import { eq } from "drizzle-orm";
import { db } from "@/db";
import { envelopeSigners, envelopes } from "@/db/schema";
import { sha256Hex } from "@/lib/server-crypto";
import { downloadPdfObject } from "@/lib/storage";
import {
  SYSTEM_AUDIT_OWNER,
  safeLogWorkspaceAudit,
} from "@/lib/workspace-audit";

type Context = {
  params: Promise<{ token: string }>;
};

export async function GET(request: Request, { params }: Context) {
  const { token } = await params;
  if (!token || token.length < 16) {
    return Response.json({ error: "Invalid signing link" }, { status: 400 });
  }

  const tokenHash = sha256Hex(token);
  const [match] = await db
    .select({
      envelope: envelopes,
      signerId: envelopeSigners.id,
      signerName: envelopeSigners.name,
      signerEmail: envelopeSigners.email,
      expiresAt: envelopeSigners.expires_at,
    })
    .from(envelopeSigners)
    .innerJoin(envelopes, eq(envelopes.id, envelopeSigners.envelope_id))
    .where(eq(envelopeSigners.token_hash, tokenHash))
    .limit(1);

  if (!match) {
    await safeLogWorkspaceAudit({
      ownerId: SYSTEM_AUDIT_OWNER,
      category: "security",
      resourceType: "signing_link",
      action: "link_invalid",
      outcome: "denied",
      actorName: "Anonymous",
      request,
      metadata: { method: "GET_PDF" },
    });
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  if (match.expiresAt && new Date(match.expiresAt).getTime() < Date.now()) {
    await safeLogWorkspaceAudit({
      ownerId: match.envelope.owner_id,
      category: "security",
      resourceType: "envelope",
      resourceId: match.envelope.id,
      resourceTitle: match.envelope.title,
      action: "link_expired",
      outcome: "denied",
      actorId: match.signerId,
      actorName: match.signerName,
      actorEmail: match.signerEmail,
      request,
      metadata: { method: "GET_PDF" },
    });
    return Response.json(
      { error: "This signing link has expired" },
      { status: 410 },
    );
  }

  const isSigned = Boolean(match.envelope.signed_object_key);
  const key =
    match.envelope.signed_object_key ?? match.envelope.original_object_key;
  const bytes = await downloadPdfObject(key);

  await safeLogWorkspaceAudit({
    ownerId: match.envelope.owner_id,
    category: "envelope",
    resourceType: "envelope",
    resourceId: match.envelope.id,
    resourceTitle: match.envelope.title,
    action: isSigned ? "downloaded_signed" : "downloaded_original",
    outcome: "view_only",
    actorId: match.signerId,
    actorName: match.signerName,
    actorEmail: match.signerEmail,
    sha256After: match.envelope.signed_sha256 ?? match.envelope.original_sha256,
    request,
  });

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

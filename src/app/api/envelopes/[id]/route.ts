import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { auditEvents, envelopeSigners, envelopes } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { verifyAuditChain, verifyEnvelopeSeal } from "@/lib/crypto-seal";
import { deletePdfObject, getPdfPresignedUrl } from "@/lib/storage";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const uuidSchema = z.string().uuid();

type Context = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, { params }: Context) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid envelope ID" }, { status: 400 });
  }

  const [envelope] = await db
    .select()
    .from(envelopes)
    .where(and(eq(envelopes.id, id), eq(envelopes.owner_id, session.user.id)))
    .limit(1);

  if (!envelope) {
    return Response.json({ error: "Envelope not found" }, { status: 404 });
  }

  const [signers, events, originalUrl, signedUrl] = await Promise.all([
    db
      .select({
        id: envelopeSigners.id,
        envelope_id: envelopeSigners.envelope_id,
        name: envelopeSigners.name,
        email: envelopeSigners.email,
        role: envelopeSigners.role,
        status: envelopeSigners.status,
        expires_at: envelopeSigners.expires_at,
        viewed_at: envelopeSigners.viewed_at,
        signed_at: envelopeSigners.signed_at,
        created_at: envelopeSigners.created_at,
      })
      .from(envelopeSigners)
      .where(eq(envelopeSigners.envelope_id, envelope.id))
      .orderBy(envelopeSigners.created_at),
    db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.envelope_id, envelope.id))
      .orderBy(desc(auditEvents.created_at))
      .limit(200),
    getPdfPresignedUrl(envelope.original_object_key, 900).catch(() => null),
    envelope.signed_object_key
      ? getPdfPresignedUrl(envelope.signed_object_key, 900).catch(() => null)
      : Promise.resolve(null),
  ]);

  const chainVerification = verifyAuditChain(events);
  const sealVerification = verifyEnvelopeSeal({
    manifest: envelope.seal_manifest ?? null,
    signature: envelope.seal_signature ?? null,
    publicKeySpkiB64: envelope.seal_public_key ?? null,
  });

  return Response.json(
    {
      envelope,
      signers,
      auditEvents: events,
      chainVerification,
      sealVerification,
      urls: {
        originalUrl,
        signedUrl,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(request: Request, { params }: Context) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid envelope ID" }, { status: 400 });
  }

  const [deleted] = await db
    .delete(envelopes)
    .where(and(eq(envelopes.id, id), eq(envelopes.owner_id, session.user.id)))
    .returning();

  if (!deleted) {
    return Response.json({ error: "Envelope not found" }, { status: 404 });
  }

  await safeLogWorkspaceAudit({
    ownerId: session.user.id,
    category: "envelope",
    resourceType: "envelope",
    resourceId: deleted.id,
    resourceTitle: deleted.title,
    action: "envelope_deleted",
    outcome: "allowed",
    actorId: session.user.id,
    actorName: session.user.name || session.user.email || "Owner",
    actorEmail: session.user.email || "",
    sha256Before: deleted.signed_sha256 ?? deleted.original_sha256,
    request,
    metadata: { fileName: deleted.file_name, status: deleted.status },
  });

  // Best-effort cleanup of stored PDFs
  await Promise.allSettled([
    deletePdfObject(deleted.original_object_key),
    ...(deleted.signed_object_key
      ? [deletePdfObject(deleted.signed_object_key)]
      : []),
  ]);

  return Response.json({ ok: true, id: deleted.id });
}

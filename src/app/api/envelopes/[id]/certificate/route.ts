import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { auditEvents, envelopeSigners, envelopes } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { renderAuditCertificatePdf } from "@/lib/certificate-pdf";
import { verifyAuditChain, verifyEnvelopeSeal } from "@/lib/crypto-seal";
import { getRequestOrigin } from "@/lib/server-crypto";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const uuidSchema = z.string().uuid();

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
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

  const [signers, events] = await Promise.all([
    db
      .select({
        id: envelopeSigners.id,
        name: envelopeSigners.name,
        email: envelopeSigners.email,
        role: envelopeSigners.role,
        status: envelopeSigners.status,
        viewed_at: envelopeSigners.viewed_at,
        signed_at: envelopeSigners.signed_at,
      })
      .from(envelopeSigners)
      .where(eq(envelopeSigners.envelope_id, envelope.id))
      .orderBy(asc(envelopeSigners.created_at)),
    db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.envelope_id, envelope.id))
      .orderBy(asc(auditEvents.sequence_number), asc(auditEvents.created_at)),
  ]);

  try {
    const origin = getRequestOrigin(request);
    const verifyHash = envelope.signed_sha256 ?? envelope.original_sha256;
    const verificationUrl = `${origin}/verify?sha256=${encodeURIComponent(verifyHash)}`;
    const chainVerification = verifyAuditChain(events);
    const sealVerification = verifyEnvelopeSeal({
      manifest: envelope.seal_manifest ?? null,
      signature: envelope.seal_signature ?? null,
      publicKeySpkiB64: envelope.seal_public_key ?? null,
    });

    const pdfBytes = await renderAuditCertificatePdf({
      envelope,
      signers,
      auditEvents: events,
      verificationUrl,
      chainVerification,
      sealVerification,
    });

    const safeName =
      envelope.title.replace(/[^\w\s-]/g, "").trim() || "envelope";

    await safeLogWorkspaceAudit({
      ownerId: session.user.id,
      category: "envelope",
      resourceType: "envelope",
      resourceId: envelope.id,
      resourceTitle: envelope.title,
      action: "downloaded_certificate",
      outcome: "allowed",
      actorId: session.user.id,
      actorName: session.user.name || session.user.email || "Owner",
      actorEmail: session.user.email || "",
      sha256After: verifyHash,
      request,
      metadata: { engine: "formepdf" },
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
          "Content-Disposition": `attachment; filename="${safeName.replace(/\s+/g, "-")}-certificate.pdf"`,
          "X-PDF-Engine": "formepdf",
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("[formepdf certificate error]", error);
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to generate certificate PDF",
      },
      { status: 500 },
    );
  }
}

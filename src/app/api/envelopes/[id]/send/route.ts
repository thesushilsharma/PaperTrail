import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { envelopeSigners, envelopes, SIGNER_ROLES } from "@/db/schema";
import { auth } from "@/lib/auth/server";
import { appendAuditEvent } from "@/lib/crypto-seal";
import {
  generateSigningToken,
  getRequestClientInfo,
  getRequestOrigin,
} from "@/lib/server-crypto";
import { safeLogWorkspaceAudit } from "@/lib/workspace-audit";

const uuidSchema = z.string().uuid();

const sendBodySchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("add_signer"),
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(200),
    role: z.enum(SIGNER_ROLES).default("signer"),
  }),
  z.object({
    mode: z.literal("rotate_link"),
    signerId: z.string().uuid(),
  }),
]);

type Context = {
  params: Promise<{ id: string }>;
};

const txidExpr = sql<string>`pg_current_xact_id()::text`;

export async function POST(request: Request, { params }: Context) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid envelope ID" }, { status: 400 });
  }

  let body: z.infer<typeof sendBodySchema>;
  try {
    body = sendBodySchema.parse(await request.json());
  } catch {
    return Response.json({ error: "Invalid request payload" }, { status: 400 });
  }

  const [envelope] = await db
    .select()
    .from(envelopes)
    .where(and(eq(envelopes.id, id), eq(envelopes.owner_id, session.user.id)))
    .limit(1);

  if (!envelope) {
    return Response.json({ error: "Envelope not found" }, { status: 404 });
  }

  const origin = getRequestOrigin(request);
  const { ipAddress, userAgent } = getRequestClientInfo(request);
  const ownerName = session.user.name || session.user.email || "Owner";
  const ownerEmail = session.user.email || "";

  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  if (body.mode === "rotate_link") {
    const { token, tokenHash } = generateSigningToken();
    const [updated] = await db
      .update(envelopeSigners)
      .set({ token_hash: tokenHash, expires_at: expiresAt })
      .where(
        and(
          eq(envelopeSigners.id, body.signerId),
          eq(envelopeSigners.envelope_id, envelope.id),
        ),
      )
      .returning({
        id: envelopeSigners.id,
        name: envelopeSigners.name,
        email: envelopeSigners.email,
        role: envelopeSigners.role,
        txid: txidExpr,
      });

    if (!updated) {
      return Response.json({ error: "Signer not found" }, { status: 404 });
    }

    await appendAuditEvent({
      envelopeId: envelope.id,
      actorId: session.user.id,
      actorName: ownerName,
      actorEmail: ownerEmail,
      action: "link_rotated",
      pdfSha256: envelope.signed_sha256 ?? envelope.original_sha256,
      ipAddress,
      userAgent,
      metadata: {
        signerId: updated.id,
        signerEmail: updated.email,
        expiresAt: expiresAt.toISOString(),
      },
    });
    await safeLogWorkspaceAudit({
      ownerId: session.user.id,
      category: "envelope",
      resourceType: "envelope",
      resourceId: envelope.id,
      resourceTitle: envelope.title,
      action: "link_rotated",
      outcome: "allowed",
      actorId: session.user.id,
      actorName: ownerName,
      actorEmail: ownerEmail,
      sha256After: envelope.signed_sha256 ?? envelope.original_sha256,
      ipAddress,
      userAgent,
      metadata: { signerId: updated.id, signerEmail: updated.email },
    });

    return Response.json(
      {
        signingLink: {
          signerId: updated.id,
          name: updated.name,
          email: updated.email,
          role: updated.role,
          signingUrl: `${origin}/sign/${token}`,
          expiresAt: expiresAt.toISOString(),
        },
        txid: updated.txid,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // Add signer & transition draft -> sent
  const signerId = randomUUID();
  const { token, tokenHash } = generateSigningToken();

  const [createdSigner] = await db
    .insert(envelopeSigners)
    .values({
      id: signerId,
      envelope_id: envelope.id,
      name: body.name,
      email: body.email,
      role: body.role,
      token_hash: tokenHash,
      expires_at: expiresAt,
      status: "pending",
    })
    .returning({
      id: envelopeSigners.id,
      name: envelopeSigners.name,
      email: envelopeSigners.email,
      role: envelopeSigners.role,
      txid: txidExpr,
    });

  if (envelope.status === "draft") {
    await db
      .update(envelopes)
      .set({ status: "sent", updated_at: new Date() })
      .where(eq(envelopes.id, envelope.id));
  } else {
    await db
      .update(envelopes)
      .set({ updated_at: new Date() })
      .where(eq(envelopes.id, envelope.id));
  }

  await appendAuditEvent({
    envelopeId: envelope.id,
    actorId: session.user.id,
    actorName: ownerName,
    actorEmail: ownerEmail,
    action: "sent",
    pdfSha256: envelope.signed_sha256 ?? envelope.original_sha256,
    ipAddress,
    userAgent,
    metadata: {
      signerId: createdSigner.id,
      signerEmail: createdSigner.email,
      role: createdSigner.role,
      expiresAt: expiresAt.toISOString(),
    },
  });
  await safeLogWorkspaceAudit({
    ownerId: session.user.id,
    category: "envelope",
    resourceType: "envelope",
    resourceId: envelope.id,
    resourceTitle: envelope.title,
    action: "envelope_sent",
    outcome: "allowed",
    actorId: session.user.id,
    actorName: ownerName,
    actorEmail: ownerEmail,
    sha256After: envelope.signed_sha256 ?? envelope.original_sha256,
    ipAddress,
    userAgent,
    metadata: {
      signerId: createdSigner.id,
      signerEmail: createdSigner.email,
      role: createdSigner.role,
    },
  });

  return Response.json(
    {
      signingLink: {
        signerId: createdSigner.id,
        name: createdSigner.name,
        email: createdSigner.email,
        role: createdSigner.role,
        signingUrl: `${origin}/sign/${token}`,
        expiresAt: expiresAt.toISOString(),
      },
      txid: createdSigner.txid,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}

import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { ownerAuditQuery, ownerSignersQuery, realtime } from "@/lib/realtime";

const uuidSchema = z.string().uuid();

type Context = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, { params }: Context) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid envelope ID" }, { status: 400 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      userId?: string;
    };
    if (body.userId && body.userId !== session.user.id) {
      return Response.json({ error: "Session mismatch" }, { status: 401 });
    }
  } catch {
    // Ignore empty body
  }

  const [signersSealed, auditSealed] = await Promise.all([
    realtime.seal({ query: ownerSignersQuery(session.user.id, id) }),
    realtime.seal({ query: ownerAuditQuery(session.user.id, id) }),
  ]);

  return Response.json(
    { signersSealed, auditSealed },
    { headers: { "Cache-Control": "no-store" } },
  );
}

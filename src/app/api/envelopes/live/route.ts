import { auth } from "@/lib/auth/server";
import { ownerEnvelopesQuery, realtime } from "@/lib/realtime";

export async function POST(request: Request) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      userId?: string;
    };
    if (body.userId && body.userId !== session.user.id) {
      return Response.json({ error: "Session mismatch" }, { status: 401 });
    }
  } catch {
    // Ignore empty bodies
  }

  const sealed = await realtime.seal({
    query: ownerEnvelopesQuery(session.user.id),
  });

  return Response.json(sealed, { headers: { "Cache-Control": "no-store" } });
}

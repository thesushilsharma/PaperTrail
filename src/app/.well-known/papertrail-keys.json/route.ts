import { getPublicKeyRegistryEntry } from "@/lib/crypto-seal";

export async function GET() {
  const entry = getPublicKeyRegistryEntry();
  if (!entry) {
    return Response.json(
      { issuer: "PaperTrail", keys: [] },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  return Response.json(
    {
      issuer: "PaperTrail",
      spec: "papertrail.seal/v1",
      keys: [entry],
    },
    {
      headers: {
        "Cache-Control": "public, max-age=300",
      },
    },
  );
}

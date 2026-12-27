import "server-only";
import { createHash, randomBytes } from "node:crypto";

export function sha256Hex(input: string | Uint8Array | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export function generateSigningToken(): {
  token: string;
  tokenHash: string;
} {
  const token = randomBytes(24).toString("base64url");
  return { token, tokenHash: sha256Hex(token) };
}

export function getRequestClientInfo(request: Request): {
  ipAddress: string | null;
  userAgent: string | null;
} {
  const forwarded = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const ipAddress = forwarded?.split(",")[0]?.trim() || realIp?.trim() || null;
  const userAgent = request.headers.get("user-agent")?.slice(0, 300) ?? null;
  return { ipAddress, userAgent };
}

export function getRequestOrigin(request: Request): string {
  const proto = request.headers.get("x-forwarded-proto");
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (host) {
    return `${proto ?? (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https")}://${host}`;
  }
  return new URL(request.url).origin;
}

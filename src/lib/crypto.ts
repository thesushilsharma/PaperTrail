/**
 * Compute a lowercase hexadecimal SHA-256 digest using Web Crypto.
 * Always copies into a clean ArrayBuffer slice so shared/offset Uint8Array views hash accurately.
 */
export async function computeSha256(
  input: ArrayBuffer | Uint8Array,
): Promise<string> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  const hashArray = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < hashArray.length; i += 1) {
    hex += hashArray[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export function shortHash(hash: string, prefix = 10, suffix = 8): string {
  if (hash.length <= prefix + suffix + 3) {
    return hash;
  }
  return `${hash.slice(0, prefix)}…${hash.slice(-suffix)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

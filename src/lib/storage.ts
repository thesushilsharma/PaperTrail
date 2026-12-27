import "server-only";
import { Files } from "files-sdk";
import { neon } from "files-sdk/neon";

export const STORAGE_BUCKET = "uploads";

export const files = new Files({
  adapter: neon({ bucket: STORAGE_BUCKET }),
});

export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export async function uploadPdfObject(
  key: string,
  bytes: Uint8Array,
): Promise<void> {
  await files.upload(key, bytes, {
    contentType: "application/pdf",
  });
}

export async function uploadDocxObject(
  key: string,
  bytes: Uint8Array,
): Promise<void> {
  await files.upload(key, bytes, {
    contentType: DOCX_MIME,
  });
}

export async function downloadPdfObject(key: string): Promise<Uint8Array> {
  const file = await files.download(key);
  return new Uint8Array(await file.arrayBuffer());
}

export async function downloadDocxObject(key: string): Promise<Uint8Array> {
  const file = await files.download(key);
  return new Uint8Array(await file.arrayBuffer());
}

export async function getPdfPresignedUrl(
  key: string,
  expiresIn = 3600,
): Promise<string> {
  return files.url(key, { expiresIn });
}

export async function deletePdfObject(key: string): Promise<void> {
  await files.delete(key);
}

import {
  degrees,
  PDFDocument,
  type PDFImage,
  type PDFPage,
  rgb,
  StandardFonts,
} from "pdf-lib";
import { computeSha256 } from "@/lib/crypto";
import type {
  LoadedDocument,
  PlacedField,
  SignedExportResult,
} from "@/lib/types";

function hexToRgb(hex?: string) {
  const clean = (hex ?? "#1a1a1a").replace("#", "");
  if (clean.length !== 6) {
    return rgb(0.1, 0.1, 0.1);
  }
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(
    Number.isFinite(r) ? r : 0.1,
    Number.isFinite(g) ? g : 0.1,
    Number.isFinite(b) ? b : 0.1,
  );
}

function dataUrlToBytes(dataUrl: string): {
  bytes: Uint8Array;
  isJpeg: boolean;
} {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex === -1) {
    throw new Error("Invalid image data URL.");
  }
  const header = dataUrl.slice(0, commaIndex).toLowerCase();
  const base64 = dataUrl.slice(commaIndex + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return {
    bytes,
    isJpeg: header.includes("image/jpeg") || header.includes("image/jpg"),
  };
}

/**
 * Maps a normalized visual rect (origin top-left of the page as displayed after /Rotate)
 * into pdf-lib's unrotated cropBox coordinate space (origin bottom-left).
 */
function mapVisualRectToPdf(
  page: PDFPage,
  field: PlacedField,
): {
  x: number;
  y: number;
  width: number;
  height: number;
  rotateAngle: number;
} {
  const box = page.getCropBox();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;

  if (rotation === 90) {
    const viewW = box.height;
    const viewH = box.width;
    const vx = field.x * viewW;
    const vyTop = field.y * viewH;
    const vw = field.width * viewW;
    const vh = field.height * viewH;
    return {
      x: box.x + vyTop + vh,
      y: box.y + vx,
      width: vw,
      height: vh,
      rotateAngle: 90,
    };
  }

  if (rotation === 180) {
    const viewW = box.width;
    const viewH = box.height;
    const vx = field.x * viewW;
    const vyTop = field.y * viewH;
    const vw = field.width * viewW;
    const vh = field.height * viewH;
    return {
      x: box.x + viewW - vx,
      y: box.y + vyTop + vh,
      width: vw,
      height: vh,
      rotateAngle: 180,
    };
  }

  if (rotation === 270) {
    const viewW = box.height;
    const viewH = box.width;
    const vx = field.x * viewW;
    const vyTop = field.y * viewH;
    const vw = field.width * viewW;
    const vh = field.height * viewH;
    return {
      x: box.x + viewW - vyTop - vh,
      y: box.y + viewH - vx,
      width: vw,
      height: vh,
      rotateAngle: 270,
    };
  }

  const vw = field.width * box.width;
  const vh = field.height * box.height;
  return {
    x: box.x + field.x * box.width,
    y: box.y + (1 - field.y - field.height) * box.height,
    width: vw,
    height: vh,
    rotateAngle: 0,
  };
}

function buildSignedFileName(originalName: string): string {
  const trimmed = originalName.trim() || "document.pdf";
  const withoutExt = trimmed.replace(/\.pdf$/i, "");
  return `${withoutExt}-signed.pdf`;
}

/**
 * Stamps all placed fields directly onto the PDF content streams, flattens any existing
 * AcroForm fields, saves the resulting PDF bytes, and computes its SHA-256 hash.
 */
export async function flattenAndExportPdf(
  doc: LoadedDocument,
  fields: PlacedField[],
): Promise<SignedExportResult> {
  const pdfDoc = await PDFDocument.load(doc.bytes.slice(), {
    updateMetadata: false,
  });

  // Flatten any interactive AcroForm fields present in the original PDF.
  try {
    const form = pdfDoc.getForm();
    if (form.getFields().length > 0) {
      form.flatten();
    }
  } catch {
    // Some PDFs have malformed or absent AcroForm dictionaries; safe to proceed.
  }

  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const imageCache = new Map<string, PDFImage>();

  const pages = pdfDoc.getPages();

  for (const field of fields) {
    const page = pages[field.pageNumber - 1];
    if (!page) continue;

    const placement = mapVisualRectToPdf(page, field);

    if (field.kind === "date" || field.kind === "text") {
      const value = (field.text ?? "").trim();
      if (!value) continue;

      const paddingX = Math.max(2, placement.height * 0.14);
      let fontSize = Math.max(8, Math.min(28, placement.height * 0.56));
      const maxWidth = Math.max(10, placement.width - paddingX * 2);
      const measured = font.widthOfTextAtSize(value, fontSize);
      if (measured > maxWidth && measured > 0) {
        fontSize = Math.max(7, fontSize * (maxWidth / measured));
      }

      const textHeight = font.heightAtSize(fontSize, { descender: false });
      const offsetY = (placement.height - textHeight) / 2;

      page.drawText(value, {
        x: placement.rotateAngle === 0 ? placement.x + paddingX : placement.x,
        y: placement.rotateAngle === 0 ? placement.y + offsetY : placement.y,
        size: fontSize,
        font,
        color: hexToRgb(field.color),
        rotate:
          placement.rotateAngle !== 0
            ? degrees(placement.rotateAngle)
            : undefined,
      });
      continue;
    }

    if (!field.imageDataUrl) continue;

    let embedded = imageCache.get(field.imageDataUrl);
    if (!embedded) {
      const { bytes, isJpeg } = dataUrlToBytes(field.imageDataUrl);
      embedded = isJpeg
        ? await pdfDoc.embedJpg(bytes)
        : await pdfDoc.embedPng(bytes);
      imageCache.set(field.imageDataUrl, embedded);
    }

    page.drawImage(embedded, {
      x: placement.x,
      y: placement.y,
      width: placement.width,
      height: placement.height,
      rotate:
        placement.rotateAngle !== 0
          ? degrees(placement.rotateAngle)
          : undefined,
    });
  }

  const signedAt = new Date().toISOString();
  pdfDoc.setProducer("PaperTrail (Client-Side PDF Signer)");
  pdfDoc.setModificationDate(new Date(signedAt));

  const signedBytes = await pdfDoc.save({ useObjectStreams: true });
  const signedSha256 = await computeSha256(signedBytes);

  return {
    fileName: buildSignedFileName(doc.fileName),
    bytes: signedBytes,
    fileSize: signedBytes.byteLength,
    originalSha256: doc.sha256,
    signedSha256,
    signedAt,
    fieldCount: fields.length,
    pageCount: doc.pageCount,
    fieldsSummary: fields.map((f) => ({
      id: f.id,
      kind: f.kind,
      label: f.label,
      pageNumber: f.pageNumber,
      text: f.text,
    })),
  };
}

export function triggerBlobDownload(
  bytes: Uint8Array | string,
  fileName: string,
  mimeType: string,
): void {
  const blobPart =
    typeof bytes === "string"
      ? bytes
      : new Uint8Array(
          bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
          ) as ArrayBuffer,
        );
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

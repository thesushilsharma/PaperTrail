import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { formatBytes } from "@/lib/crypto";
import type { SignedExportResult } from "@/lib/types";

function fmtUtc(iso: string): string {
  return `${new Date(iso).toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

/**
 * Generates a standalone local Certificate of Completion PDF inside the browser
 * using pdf-lib. Never uploads data and never modifies the signed PDF bytes.
 */
export async function generateLocalCertificatePdf(
  result: SignedExportResult,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Local Signing Certificate — ${result.fileName}`);
  doc.setAuthor("PaperTrail");
  doc.setSubject("Client-Only Local Signing Certificate (SHA-256)");
  doc.setCreator("PaperTrail (Browser / pdf-lib)");

  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await doc.embedFont(StandardFonts.Courier);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 48;
  const contentWidth = pageWidth - margin * 2;

  const ink = rgb(0.11, 0.098, 0.09);
  const muted = rgb(0.47, 0.44, 0.42);
  const rule = rgb(0.84, 0.83, 0.82);
  const surface = rgb(0.98, 0.98, 0.976);

  const safeAscii = (text: string): string =>
    text.replace(/[^\x20-\x7E]/g, "?");

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const drawFooter = (
    targetPage: typeof page,
    pageIdx: number,
    totalPages: number,
  ) => {
    const footerY = margin - 14;
    targetPage.drawLine({
      start: { x: margin, y: footerY + 12 },
      end: { x: pageWidth - margin, y: footerY + 12 },
      thickness: 0.6,
      color: rule,
    });
    targetPage.drawText(
      `Generated ${fmtUtc(result.signedAt)} · PaperTrail Local Signing Certificate (Zero Upload)`,
      {
        x: margin,
        y: footerY,
        size: 7,
        font: fontRegular,
        color: muted,
      },
    );
    const pageLabel = `Page ${pageIdx} of ${totalPages}`;
    const labelW = fontRegular.widthOfTextAtSize(pageLabel, 7);
    targetPage.drawText(pageLabel, {
      x: pageWidth - margin - labelW,
      y: footerY,
      size: 7,
      font: fontRegular,
      color: muted,
    });
  };

  // Header
  page.drawText("PAPERTRAIL · LOCAL SIGNING CERTIFICATE", {
    x: margin,
    y,
    size: 7.5,
    font: fontBold,
    color: muted,
  });
  y -= 24;

  const titleText = safeAscii(result.fileName.replace(/\.pdf$/i, ""));
  page.drawText(titleText.slice(0, 62), {
    x: margin,
    y,
    size: 18,
    font: fontBold,
    color: ink,
  });
  y -= 16;

  page.drawText(
    `Client-only signing · ${result.pageCount} page${result.pageCount === 1 ? "" : "s"} · ${result.fieldCount} flattened field${result.fieldCount === 1 ? "" : "s"} · ${formatBytes(result.fileSize)}`,
    {
      x: margin,
      y,
      size: 9,
      font: fontRegular,
      color: muted,
    },
  );
  y -= 14;

  page.drawLine({
    start: { x: margin, y },
    end: { x: pageWidth - margin, y },
    thickness: 1.4,
    color: ink,
  });
  y -= 24;

  // Document Integrity Card
  page.drawText("DOCUMENT INTEGRITY (SHA-256)", {
    x: margin,
    y,
    size: 8.5,
    font: fontBold,
    color: muted,
  });
  y -= 10;

  const cardHeight = 132;
  page.drawRectangle({
    x: margin,
    y: y - cardHeight,
    width: contentWidth,
    height: cardHeight,
    color: surface,
    borderColor: rule,
    borderWidth: 0.8,
  });

  let cy = y - 18;
  const drawMetaRow = (label: string, value: string) => {
    page.drawText(label, {
      x: margin + 12,
      y: cy,
      size: 7.5,
      font: fontBold,
      color: muted,
    });
    const safeVal = safeAscii(value);
    const valW = fontRegular.widthOfTextAtSize(safeVal, 8.5);
    page.drawText(safeVal, {
      x: pageWidth - margin - 12 - valW,
      y: cy,
      size: 8.5,
      font: fontRegular,
      color: ink,
    });
    cy -= 17;
  };

  drawMetaRow("SIGNED FILE", result.fileName);
  drawMetaRow("SIGNED AT (UTC)", fmtUtc(result.signedAt));
  drawMetaRow("MODE", "Browser-only (zero server upload)");

  cy -= 2;
  page.drawText("ORIGINAL PDF SHA-256", {
    x: margin + 12,
    y: cy,
    size: 7.2,
    font: fontBold,
    color: muted,
  });
  cy -= 11;
  page.drawText(result.originalSha256, {
    x: margin + 12,
    y: cy,
    size: 7.6,
    font: fontMono,
    color: ink,
  });
  cy -= 16;

  page.drawText("SIGNED PDF SHA-256", {
    x: margin + 12,
    y: cy,
    size: 7.2,
    font: fontBold,
    color: muted,
  });
  cy -= 11;
  page.drawText(result.signedSha256, {
    x: margin + 12,
    y: cy,
    size: 7.6,
    font: fontMono,
    color: ink,
  });

  y -= cardHeight + 24;

  // Flattened Fields Table
  page.drawText(`FLATTENED FIELDS (${result.fieldsSummary.length})`, {
    x: margin,
    y,
    size: 8.5,
    font: fontBold,
    color: muted,
  });
  y -= 10;

  const colX = {
    idx: margin,
    kind: margin + 32,
    label: margin + 116,
    page: margin + 340,
    detail: margin + 394,
  };

  const drawTableHeader = () => {
    page.drawRectangle({
      x: margin,
      y: y - 20,
      width: contentWidth,
      height: 20,
      color: rgb(0.95, 0.95, 0.945),
      borderColor: rule,
      borderWidth: 0.6,
    });
    const ty = y - 13;
    page.drawText("#", {
      x: colX.idx + 6,
      y: ty,
      size: 7.5,
      font: fontBold,
      color: ink,
    });
    page.drawText("TYPE", {
      x: colX.kind + 6,
      y: ty,
      size: 7.5,
      font: fontBold,
      color: ink,
    });
    page.drawText("LABEL", {
      x: colX.label + 6,
      y: ty,
      size: 7.5,
      font: fontBold,
      color: ink,
    });
    page.drawText("PAGE", {
      x: colX.page + 6,
      y: ty,
      size: 7.5,
      font: fontBold,
      color: ink,
    });
    page.drawText("VALUE / NOTE", {
      x: colX.detail + 6,
      y: ty,
      size: 7.5,
      font: fontBold,
      color: ink,
    });
    y -= 20;
  };

  drawTableHeader();

  for (let i = 0; i < result.fieldsSummary.length; i += 1) {
    if (y < margin + 84) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
      drawTableHeader();
    }
    const f = result.fieldsSummary[i];
    const rowH = 19;
    page.drawRectangle({
      x: margin,
      y: y - rowH,
      width: contentWidth,
      height: rowH,
      borderColor: rule,
      borderWidth: 0.5,
    });
    const ty = y - 12.5;
    page.drawText(String(i + 1), {
      x: colX.idx + 6,
      y: ty,
      size: 7.5,
      font: fontMono,
      color: muted,
    });
    page.drawText(f.kind.toUpperCase(), {
      x: colX.kind + 6,
      y: ty,
      size: 7.5,
      font: fontBold,
      color: ink,
    });
    page.drawText(safeAscii(f.label).slice(0, 34), {
      x: colX.label + 6,
      y: ty,
      size: 8,
      font: fontRegular,
      color: ink,
    });
    page.drawText(`P.${f.pageNumber}`, {
      x: colX.page + 6,
      y: ty,
      size: 7.5,
      font: fontMono,
      color: ink,
    });
    const detail = f.text ? safeAscii(f.text).slice(0, 22) : "Flattened image";
    page.drawText(detail, {
      x: colX.detail + 6,
      y: ty,
      size: 7.5,
      font: fontRegular,
      color: muted,
    });
    y -= rowH;
  }

  // Scope Notice Box
  if (y < margin + 90) {
    page = doc.addPage([pageWidth, pageHeight]);
    y = pageHeight - margin;
  }
  y -= 18;
  page.drawRectangle({
    x: margin,
    y: y - 56,
    width: contentWidth,
    height: 56,
    color: surface,
    borderColor: rule,
    borderWidth: 0.8,
  });
  page.drawText("VERIFICATION NOTE", {
    x: margin + 12,
    y: y - 16,
    size: 7.5,
    font: fontBold,
    color: ink,
  });
  page.drawText(
    "This document was flattened locally inside the user's browser with zero server upload.",
    { x: margin + 12, y: y - 30, size: 7.8, font: fontRegular, color: muted },
  );
  page.drawText(
    "Keep the signed PDF separate from this certificate so its SHA-256 fingerprint remains intact.",
    { x: margin + 12, y: y - 42, size: 7.8, font: fontRegular, color: muted },
  );

  // Stamp footers on all pages
  const allPages = doc.getPages();
  for (let i = 0; i < allPages.length; i += 1) {
    drawFooter(allPages[i], i + 1, allPages.length);
  }

  return await doc.save();
}

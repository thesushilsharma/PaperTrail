import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";
import type { PageSize } from "@/db/schema";

export interface DocToPdfOptions {
  title: string;
  pageSize: PageSize;
  marginLeftPx: number;
  marginRightPx: number;
  marginTopPx: number;
  marginBottomPx: number;
  headerText: string;
  footerText: string;
  contentHtml: string;
  /** When true (default), removes <del> tracked deletions and accepts <ins> text cleanly. */
  acceptTrackChanges?: boolean;
}

type StyledSegment = {
  text: string;
  bold?: boolean;
  italic?: boolean;
};

type BlockNode =
  | { type: "h1" | "h2" | "h3" | "p" | "blockquote"; segments: StyledSegment[] }
  | { type: "li"; prefix: string; segments: StyledSegment[] }
  | { type: "hr" }
  | { type: "pagebreak" }
  | { type: "table"; rows: string[][] };

const PX_TO_PT = 0.75; // 96 CSS px -> 72 PDF pt

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sanitizePdfText(value: string): string {
  // Standard PDF Helvetica/Times fonts use WinAnsi encoding; replace unsupported glyphs cleanly.
  return value
    .replace(/\u00a0/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2022/g, "*")
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "");
}

function collectSegments(
  node: Node,
  style: { bold: boolean; italic: boolean },
  acceptTrackChanges: boolean,
  out: StyledSegment[],
): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = sanitizePdfText(node.textContent ?? "");
    if (text) {
      out.push({ text, bold: style.bold, italic: style.italic });
    }
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === "br") {
    out.push({ text: "\n", bold: style.bold, italic: style.italic });
    return;
  }

  if (
    acceptTrackChanges &&
    (tag === "del" || el.classList.contains("track-del"))
  ) {
    return;
  }

  const nextStyle = {
    bold: style.bold || tag === "strong" || tag === "b" || tag === "th",
    italic: style.italic || tag === "em" || tag === "i",
  };

  for (const child of Array.from(el.childNodes)) {
    collectSegments(child, nextStyle, acceptTrackChanges, out);
  }
}

function parseHtmlToBlocks(
  html: string,
  acceptTrackChanges: boolean,
): BlockNode[] {
  const parser = new DOMParser();
  const parsed = parser.parseFromString(html, "text/html");
  const blocks: BlockNode[] = [];

  function walk(parent: Node) {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = sanitizePdfText((child.textContent ?? "").trim());
        if (text) {
          blocks.push({ type: "p", segments: [{ text }] });
        }
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;

      const el = child as HTMLElement;
      const tag = el.tagName.toLowerCase();

      if (el.classList.contains("doc-page-break")) {
        blocks.push({ type: "pagebreak" });
        continue;
      }

      if (tag === "hr") {
        blocks.push({ type: "hr" });
        continue;
      }

      if (
        tag === "h1" ||
        tag === "h2" ||
        tag === "h3" ||
        tag === "p" ||
        tag === "blockquote"
      ) {
        const segments: StyledSegment[] = [];
        collectSegments(
          el,
          { bold: false, italic: false },
          acceptTrackChanges,
          segments,
        );
        if (segments.some((s) => s.text.trim().length > 0)) {
          blocks.push({ type: tag, segments });
        }
        continue;
      }

      if (tag === "ul" || tag === "ol") {
        let idx = 1;
        for (const li of Array.from(el.children)) {
          if (li.tagName.toLowerCase() !== "li") continue;
          const segments: StyledSegment[] = [];
          collectSegments(
            li,
            { bold: false, italic: false },
            acceptTrackChanges,
            segments,
          );
          if (segments.some((s) => s.text.trim().length > 0)) {
            blocks.push({
              type: "li",
              prefix: tag === "ol" ? `${idx}.` : "-",
              segments,
            });
            idx += 1;
          }
        }
        continue;
      }

      if (tag === "table") {
        const rows: string[][] = [];
        for (const tr of Array.from(el.querySelectorAll("tr"))) {
          const cells = Array.from(tr.children).map((cell) => {
            const segs: StyledSegment[] = [];
            collectSegments(
              cell,
              { bold: false, italic: false },
              acceptTrackChanges,
              segs,
            );
            return segs
              .map((s) => s.text)
              .join("")
              .replace(/\s+/g, " ")
              .trim();
          });
          if (cells.length > 0) rows.push(cells);
        }
        if (rows.length > 0) {
          blocks.push({ type: "table", rows });
        }
        continue;
      }

      walk(el);
    }
  }

  walk(parsed.body);
  return blocks;
}

function wrapWords(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const paragraphs = text.split("\n");
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const candidate = `${current} ${words[i]}`;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }

  return lines;
}

/**
 * Converts a PaperTrail rich document (margins from ruler, headers/footers, page size,
 * headings, lists, tables, track changes) into a clean multi-page PDF via pdf-lib.
 */
export async function convertDocToPdfBytes(
  options: DocToPdfOptions,
): Promise<Uint8Array> {
  const {
    title,
    pageSize,
    marginLeftPx,
    marginRightPx,
    marginTopPx,
    marginBottomPx,
    headerText,
    footerText,
    contentHtml,
    acceptTrackChanges = true,
  } = options;

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(sanitizePdfText(title || "Untitled Document"));
  pdfDoc.setProducer("PaperTrail Docs (Phase 3)");
  pdfDoc.setCreationDate(new Date());

  const sans = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const sansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const serif = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const serifItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);

  const pageWidth = pageSize === "a4" ? 595.28 : 612;
  const pageHeight = pageSize === "a4" ? 841.89 : 792;

  const marginLeft = clamp(marginLeftPx * PX_TO_PT, 28, pageWidth * 0.35);
  const marginRight = clamp(marginRightPx * PX_TO_PT, 28, pageWidth * 0.35);
  const marginTop = clamp(marginTopPx * PX_TO_PT, 44, pageHeight * 0.25);
  const marginBottom = clamp(marginBottomPx * PX_TO_PT, 44, pageHeight * 0.25);
  const contentWidth = pageWidth - marginLeft - marginRight;

  const ink = rgb(0.11, 0.1, 0.09);
  const muted = rgb(0.42, 0.39, 0.37);
  const ruleColor = rgb(0.84, 0.82, 0.79);
  const headerFill = rgb(0.96, 0.955, 0.945);

  const blocks = parseHtmlToBlocks(contentHtml, acceptTrackChanges);
  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - marginTop;

  const addNewPage = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    cursorY = pageHeight - marginTop;
  };

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < marginBottom) {
      addNewPage();
    }
  };

  for (const block of blocks) {
    if (block.type === "pagebreak") {
      addNewPage();
      continue;
    }

    if (block.type === "hr") {
      ensureSpace(18);
      cursorY -= 6;
      page.drawLine({
        start: { x: marginLeft, y: cursorY },
        end: { x: marginLeft + contentWidth, y: cursorY },
        thickness: 0.75,
        color: ruleColor,
      });
      cursorY -= 12;
      continue;
    }

    if (block.type === "table") {
      const colCount = Math.max(1, ...block.rows.map((r) => r.length));
      const colWidth = contentWidth / colCount;
      const cellPadX = 6;
      const cellPadY = 5;
      const fontSize = 9.5;
      const lineHeight = 13;

      for (let rowIdx = 0; rowIdx < block.rows.length; rowIdx += 1) {
        const row = block.rows[rowIdx];
        const cellLines = row.map((text) =>
          wrapWords(
            text,
            rowIdx === 0 ? sansBold : sans,
            fontSize,
            colWidth - cellPadX * 2,
          ),
        );
        const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
        const rowHeight = maxLines * lineHeight + cellPadY * 2;
        ensureSpace(rowHeight + 4);

        const topY = cursorY;
        const bottomY = cursorY - rowHeight;

        for (let c = 0; c < colCount; c += 1) {
          const x = marginLeft + c * colWidth;
          page.drawRectangle({
            x,
            y: bottomY,
            width: colWidth,
            height: rowHeight,
            borderColor: ruleColor,
            borderWidth: 0.6,
            color: rowIdx === 0 ? headerFill : undefined,
          });
          const lines = cellLines[c] ?? [];
          let ty = topY - cellPadY - fontSize + 1;
          for (const line of lines) {
            page.drawText(line, {
              x: x + cellPadX,
              y: ty,
              size: fontSize,
              font: rowIdx === 0 ? sansBold : sans,
              color: ink,
            });
            ty -= lineHeight;
          }
        }
        cursorY = bottomY;
      }
      cursorY -= 12;
      continue;
    }

    const plainText = block.segments
      .map((s) => s.text)
      .join("")
      .replace(/[ \t]+/g, " ")
      .trim();

    if (!plainText) continue;

    if (block.type === "h1") {
      const size = 20;
      const lineH = 26;
      const lines = wrapWords(plainText, serifBold, size, contentWidth);
      ensureSpace(lines.length * lineH + 12);
      cursorY -= 4;
      for (const line of lines) {
        page.drawText(line, {
          x: marginLeft,
          y: cursorY - size + 4,
          size,
          font: serifBold,
          color: ink,
        });
        cursorY -= lineH;
      }
      cursorY -= 8;
      continue;
    }

    if (block.type === "h2" || block.type === "h3") {
      const size = block.type === "h2" ? 13 : 11.5;
      const lineH = block.type === "h2" ? 18 : 16;
      const lines = wrapWords(plainText, sansBold, size, contentWidth);
      ensureSpace(lines.length * lineH + 10);
      cursorY -= 6;
      for (const line of lines) {
        page.drawText(line, {
          x: marginLeft,
          y: cursorY - size + 3,
          size,
          font: sansBold,
          color: ink,
        });
        cursorY -= lineH;
      }
      cursorY -= 5;
      continue;
    }

    if (block.type === "li") {
      const size = 10.5;
      const lineH = 15;
      const indent = 16;
      const lines = wrapWords(plainText, serif, size, contentWidth - indent);
      ensureSpace(lineH * 2);
      for (let i = 0; i < lines.length; i += 1) {
        ensureSpace(lineH);
        if (i === 0) {
          page.drawText(block.prefix, {
            x: marginLeft + 4,
            y: cursorY - size + 2,
            size,
            font: sans,
            color: muted,
          });
        }
        page.drawText(lines[i], {
          x: marginLeft + indent,
          y: cursorY - size + 2,
          size,
          font: serif,
          color: ink,
        });
        cursorY -= lineH;
      }
      cursorY -= 3;
      continue;
    }

    // Paragraph / Blockquote
    const isItalicOnly =
      block.segments.length > 0 && block.segments.every((s) => s.italic);
    const isBoldOnly =
      block.segments.length > 0 && block.segments.every((s) => s.bold);
    const font =
      block.type === "blockquote" || isItalicOnly
        ? serifItalic
        : isBoldOnly
          ? serifBold
          : serif;
    const size = 10.5;
    const lineH = 15.5;
    const indent = block.type === "blockquote" ? 14 : 0;
    const lines = wrapWords(plainText, font, size, contentWidth - indent);

    for (const line of lines) {
      ensureSpace(lineH);
      page.drawText(line, {
        x: marginLeft + indent,
        y: cursorY - size + 2,
        size,
        font,
        color: block.type === "blockquote" ? muted : ink,
      });
      cursorY -= lineH;
    }
    cursorY -= 7;
  }

  // Stamp headers, footers, and page numbers across all generated pages
  const allPages = pdfDoc.getPages();
  const cleanHeader = sanitizePdfText(headerText.trim());
  const cleanFooter = sanitizePdfText(footerText.trim());

  allPages.forEach((p, idx) => {
    if (cleanHeader) {
      p.drawText(cleanHeader, {
        x: marginLeft,
        y: pageHeight - 28,
        size: 7.5,
        font: sansBold,
        color: muted,
      });
      p.drawLine({
        start: { x: marginLeft, y: pageHeight - 34 },
        end: { x: pageWidth - marginRight, y: pageHeight - 34 },
        thickness: 0.5,
        color: ruleColor,
      });
    }

    p.drawLine({
      start: { x: marginLeft, y: 34 },
      end: { x: pageWidth - marginRight, y: 34 },
      thickness: 0.5,
      color: ruleColor,
    });
    if (cleanFooter) {
      p.drawText(cleanFooter, {
        x: marginLeft,
        y: 22,
        size: 7.5,
        font: sans,
        color: muted,
      });
    }
    const pageLabel = `Page ${idx + 1} of ${allPages.length}`;
    const labelW = sans.widthOfTextAtSize(pageLabel, 7.5);
    p.drawText(pageLabel, {
      x: pageWidth - marginRight - labelW,
      y: 22,
      size: 7.5,
      font: sans,
      color: muted,
    });
  });

  return pdfDoc.save();
}

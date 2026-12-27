import { PDFDocument, rgb, StandardFonts } from "pdf-lib";

/**
 * Generates a realistic 2-page sample consulting agreement directly in the browser
 * so users can immediately test viewing, signing, stamping, and SHA-256 verification.
 */
export async function createSampleAgreementPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const serif = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const sans = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const sansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const ink = rgb(0.11, 0.1, 0.09);
  const muted = rgb(0.42, 0.39, 0.37);
  const rule = rgb(0.84, 0.82, 0.79);

  // Page 1 — US Letter (612 x 792)
  const p1 = pdfDoc.addPage([612, 792]);
  p1.drawText("PAPERTRAIL SAMPLE DOCUMENT", {
    x: 64,
    y: 734,
    size: 8.5,
    font: sansBold,
    color: muted,
  });
  p1.drawLine({
    start: { x: 64, y: 722 },
    end: { x: 548, y: 722 },
    thickness: 0.75,
    color: rule,
  });

  p1.drawText("Mutual Non-Disclosure Agreement", {
    x: 64,
    y: 678,
    size: 24,
    font: serifBold,
    color: ink,
  });
  p1.drawText(
    "Effective Date: Upon Final Signature   ·   Reference: PT-2026-0042",
    {
      x: 64,
      y: 652,
      size: 10,
      font: sans,
      color: muted,
    },
  );

  const sections = [
    {
      title: "1. Purpose",
      body: 'This Mutual Non-Disclosure Agreement (the "Agreement") is entered into between the undersigned parties solely to facilitate discussions regarding a potential commercial partnership, technical evaluation, or professional engagement. Neither party is obligated to enter into any further agreement.',
    },
    {
      title: "2. Confidential Information",
      body: '"Confidential Information" means any non-public business, technical, financial, product, or legal material disclosed in writing, electronically, or orally and reasonably understood to be confidential given the nature of the information and the circumstances of disclosure.',
    },
    {
      title: "3. Standard of Care & Exclusions",
      body: "Each receiving party agrees to protect Confidential Information using at least the same degree of care it uses to protect its own similar information, and in no event less than reasonable care. Confidentiality obligations do not apply to information that becomes publicly available without breach, was lawfully known prior to receipt, or is independently developed.",
    },
    {
      title: "4. Term & Return of Materials",
      body: "This Agreement remains in effect for two (2) years from the Effective Date. Upon written request, the receiving party will promptly return or certify destruction of all copies of Confidential Information, excluding routine archival backups subject to ongoing confidentiality.",
    },
  ];

  let cursorY = 606;
  for (const section of sections) {
    p1.drawText(section.title, {
      x: 64,
      y: cursorY,
      size: 12,
      font: sansBold,
      color: ink,
    });
    cursorY -= 20;
    const lines = wrapText(section.body, 82);
    for (const line of lines) {
      p1.drawText(line, {
        x: 64,
        y: cursorY,
        size: 11,
        font: serif,
        color: ink,
      });
      cursorY -= 16;
    }
    cursorY -= 22;
  }

  // Initials cue box at bottom right of Page 1
  p1.drawLine({
    start: { x: 400, y: 102 },
    end: { x: 548, y: 102 },
    thickness: 0.75,
    color: ink,
  });
  p1.drawText("INITIALS (PAGE 1)", {
    x: 400,
    y: 88,
    size: 8,
    font: sansBold,
    color: muted,
  });

  p1.drawLine({
    start: { x: 64, y: 58 },
    end: { x: 548, y: 58 },
    thickness: 0.5,
    color: rule,
  });
  p1.drawText("Generated locally in browser · Zero server upload", {
    x: 64,
    y: 42,
    size: 8,
    font: sans,
    color: muted,
  });
  p1.drawText("Page 1 of 2", {
    x: 500,
    y: 42,
    size: 8,
    font: sans,
    color: muted,
  });

  // Page 2 — Execution Block
  const p2 = pdfDoc.addPage([612, 792]);
  p2.drawText("PAPERTRAIL SAMPLE DOCUMENT   ·   EXECUTION", {
    x: 64,
    y: 734,
    size: 8.5,
    font: sansBold,
    color: muted,
  });
  p2.drawLine({
    start: { x: 64, y: 722 },
    end: { x: 548, y: 722 },
    thickness: 0.75,
    color: rule,
  });

  p2.drawText("5. Governing Law & Counterparts", {
    x: 64,
    y: 676,
    size: 12,
    font: sansBold,
    color: ink,
  });
  const closing = wrapText(
    "This Agreement constitutes the entire understanding between the parties regarding its subject matter. It may be executed electronically and in counterparts, each of which shall be deemed an original. A SHA-256 checksum of the flattened PDF verifies document integrity following execution.",
    82,
  );
  let y2 = 656;
  for (const line of closing) {
    p2.drawText(line, { x: 64, y: y2, size: 11, font: serif, color: ink });
    y2 -= 16;
  }

  p2.drawText("Execution Block", {
    x: 64,
    y: 552,
    size: 16,
    font: serifBold,
    color: ink,
  });
  p2.drawText(
    "Place your signature, date, and optional approval stamp on the lines below.",
    {
      x: 64,
      y: 530,
      size: 10,
      font: sans,
      color: muted,
    },
  );

  // Signature box 1
  p2.drawRectangle({
    x: 64,
    y: 356,
    width: 484,
    height: 146,
    borderColor: rule,
    borderWidth: 1,
    color: rgb(0.99, 0.988, 0.985),
  });
  p2.drawText("DISCLOSING PARTY", {
    x: 84,
    y: 478,
    size: 8.5,
    font: sansBold,
    color: muted,
  });
  p2.drawLine({
    start: { x: 84, y: 404 },
    end: { x: 334, y: 404 },
    thickness: 0.75,
    color: ink,
  });
  p2.drawText("SIGNATURE", {
    x: 84,
    y: 390,
    size: 8,
    font: sans,
    color: muted,
  });
  p2.drawLine({
    start: { x: 364, y: 404 },
    end: { x: 524, y: 404 },
    thickness: 0.75,
    color: ink,
  });
  p2.drawText("DATE SIGNED", {
    x: 364,
    y: 390,
    size: 8,
    font: sans,
    color: muted,
  });

  // Stamp placeholder box
  p2.drawRectangle({
    x: 64,
    y: 196,
    width: 240,
    height: 120,
    borderColor: rule,
    borderWidth: 1,
    borderDashArray: [4, 4],
  });
  p2.drawText("OPTIONAL STAMP AREA", {
    x: 118,
    y: 252,
    size: 8.5,
    font: sans,
    color: muted,
  });

  p2.drawLine({
    start: { x: 64, y: 58 },
    end: { x: 548, y: 58 },
    thickness: 0.5,
    color: rule,
  });
  p2.drawText("PaperTrail · Phase 1 Client-First Signing", {
    x: 64,
    y: 42,
    size: 8,
    font: sans,
    color: muted,
  });
  p2.drawText("Page 2 of 2", {
    x: 500,
    y: 42,
    size: 8,
    font: sans,
    color: muted,
  });

  return pdfDoc.save();
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

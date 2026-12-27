import "server-only";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { PageSize } from "@/db/schema";

const LETTER_PAGE = {
  size: { width: 12240, height: 15840 }, // 8.5 x 11 in (twips)
  margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 }, // 0.75 in
};

const A4_PAGE = {
  size: { width: 11906, height: 16838 }, // 210 x 297 mm (twips)
  margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 },
};

function borderCell(color = "D6D3D1") {
  return {
    top: { style: BorderStyle.SINGLE, size: 4, color },
    bottom: { style: BorderStyle.SINGLE, size: 4, color },
    left: { style: BorderStyle.SINGLE, size: 4, color },
    right: { style: BorderStyle.SINGLE, size: 4, color },
  };
}

export async function generateStarterDocx(
  template: "agreement" | "blank",
  options: { title?: string; pageSize?: PageSize } = {},
): Promise<Uint8Array> {
  const page = options.pageSize === "a4" ? A4_PAGE : LETTER_PAGE;

  if (template === "blank") {
    const title = options.title || "Untitled Document";
    const doc = new Document({
      creator: "PaperTrail",
      title,
      sections: [
        {
          properties: { page },
          children: [
            new Paragraph({
              heading: HeadingLevel.HEADING_1,
              children: [new TextRun({ text: title })],
            }),
            new Paragraph({
              children: [new TextRun({ text: "" })],
            }),
          ],
        },
      ],
    });
    return new Uint8Array(await Packer.toBuffer(doc));
  }

  const title = options.title || "Master Services & NDA Agreement";
  const doc = new Document({
    creator: "PaperTrail",
    title,
    styles: {
      default: {
        document: {
          run: { font: "Calibri", size: 22, color: "1C1917" },
          paragraph: { spacing: { after: 140, line: 276 } },
        },
      },
    },
    sections: [
      {
        properties: { page },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                border: {
                  bottom: {
                    style: BorderStyle.SINGLE,
                    size: 4,
                    color: "E7E5E4",
                    space: 4,
                  },
                },
                children: [
                  new TextRun({
                    text: "PAPERTRAIL DRAFT AGREEMENT   ·   CONFIDENTIAL",
                    size: 16,
                    bold: true,
                    color: "78716C",
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                border: {
                  top: {
                    style: BorderStyle.SINGLE,
                    size: 4,
                    color: "E7E5E4",
                    space: 4,
                  },
                },
                children: [
                  new TextRun({
                    text: "Page ",
                    size: 16,
                    color: "78716C",
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 16,
                    color: "78716C",
                  }),
                  new TextRun({
                    text: " of ",
                    size: 16,
                    color: "78716C",
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 16,
                    color: "78716C",
                  }),
                ],
              }),
            ],
          }),
        },
        children: [
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 80, after: 160 },
            children: [new TextRun({ text: title, bold: true })],
          }),
          new Paragraph({
            spacing: { after: 220 },
            children: [
              new TextRun({ text: "Effective Date: ", bold: true }),
              new TextRun("Upon final electronic signature   ·   "),
              new TextRun({ text: "Reference: ", bold: true }),
              new TextRun("PT-2026-0042"),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 180, after: 80 },
            children: [
              new TextRun({ text: "1. Scope of Engagement", bold: true }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun(
                "This Agreement governs the professional services, deliverables, and confidential materials exchanged between the Client and Service Provider. Specific milestones, fees, and acceptance criteria may be attached as numbered Statements of Work.",
              ),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 180, after: 80 },
            children: [
              new TextRun({
                text: "2. Confidentiality & Data Handling",
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun(
                "Each receiving party agrees to protect non-public business, technical, and financial information using at least reasonable care and restrict access to personnel with a direct need to know.",
              ),
            ],
          }),
          new Paragraph({
            bullet: { level: 0 },
            children: [
              new TextRun(
                "Confidentiality obligations remain in effect for two (2) years.",
              ),
            ],
          }),
          new Paragraph({
            bullet: { level: 0 },
            children: [
              new TextRun(
                "Publicly available or independently developed materials are excluded.",
              ),
            ],
          }),
          new Paragraph({
            bullet: { level: 0 },
            children: [
              new TextRun(
                "Upon written request, parties will return or destroy confidential copies.",
              ),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 220, after: 100 },
            children: [
              new TextRun({ text: "3. Milestones & Deliverables", bold: true }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                tableHeader: true,
                children: ["Phase", "Deliverable", "Target"].map(
                  (heading) =>
                    new TableCell({
                      borders: borderCell(),
                      shading: { fill: "F5F5F4", type: ShadingType.CLEAR },
                      children: [
                        new Paragraph({
                          spacing: { before: 40, after: 40 },
                          children: [
                            new TextRun({
                              text: heading,
                              bold: true,
                              size: 20,
                            }),
                          ],
                        }),
                      ],
                    }),
                ),
              }),
              ...[
                ["Phase 1", "Discovery & Architecture Brief", "Week 2"],
                ["Phase 2", "Implementation & Redline Review", "Week 6"],
                ["Phase 3", "Final Acceptance & Signature", "Week 8"],
              ].map(
                (cells) =>
                  new TableRow({
                    children: cells.map(
                      (val) =>
                        new TableCell({
                          borders: borderCell(),
                          children: [
                            new Paragraph({
                              spacing: { before: 40, after: 40 },
                              children: [new TextRun({ text: val, size: 20 })],
                            }),
                          ],
                        }),
                    ),
                  }),
              ),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 240, after: 80 },
            children: [new TextRun({ text: "4. Execution", bold: true })],
          }),
          new Paragraph({
            children: [
              new TextRun(
                "Turn on Review → Track Changes to propose redlines or add comments. When finalized, click Send to Sign to convert this document to a sealed PDF and collect verified signatures with an immutable audit trail.",
              ),
            ],
          }),
        ],
      },
    ],
  });

  return new Uint8Array(await Packer.toBuffer(doc));
}

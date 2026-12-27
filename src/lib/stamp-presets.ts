import type { InkColor } from "@/lib/types";

export interface StampPreset {
  id: string;
  label: string;
  sublabel: string;
  color: InkColor;
}

export const STAMP_PRESETS: StampPreset[] = [
  {
    id: "approved",
    label: "APPROVED",
    sublabel: "AUTHORIZED",
    color: "#14532d",
  },
  {
    id: "signed",
    label: "SIGNED",
    sublabel: "EXECUTED COPY",
    color: "#1e3a8a",
  },
  {
    id: "reviewed",
    label: "REVIEWED",
    sublabel: "CHECKED & VERIFIED",
    color: "#1a1a1a",
  },
  {
    id: "confidential",
    label: "CONFIDENTIAL",
    sublabel: "INTERNAL USE ONLY",
    color: "#991b1b",
  },
  {
    id: "paid",
    label: "PAID",
    sublabel: "RECEIVED IN FULL",
    color: "#14532d",
  },
  {
    id: "draft",
    label: "DRAFT",
    sublabel: "FOR REVIEW ONLY",
    color: "#991b1b",
  },
];

export interface StampConfig {
  label: string;
  sublabel: string;
  color: InkColor;
  includeDate: boolean;
  dateText: string;
  style: "rectangular" | "badge";
}

export function renderStampToDataUrl(config: StampConfig): {
  dataUrl: string;
  aspectRatio: number;
} {
  const width = 560;
  const height = 220;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize canvas for stamp.");
  }

  ctx.clearRect(0, 0, width, height);

  const label = (config.label.trim() || "APPROVED").toUpperCase();
  const sublabel = config.sublabel.trim().toUpperCase();
  const dateStr = config.includeDate ? config.dateText.trim() : "";

  ctx.strokeStyle = config.color;
  ctx.fillStyle = config.color;

  // Outer crisp rubber-stamp frame
  const pad = 16;
  const radius = config.style === "badge" ? 18 : 4;
  ctx.lineWidth = 7;
  drawRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, radius);
  ctx.stroke();

  // Inner hairline frame
  ctx.lineWidth = 2.25;
  drawRoundedRect(
    ctx,
    pad + 11,
    pad + 11,
    width - (pad + 11) * 2,
    height - (pad + 11) * 2,
    Math.max(2, radius - 6),
  );
  ctx.stroke();

  // Main stamp headline
  let headlineSize = 62;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 ${headlineSize}px "Segoe UI", system-ui, -apple-system, sans-serif`;
  const maxTextWidth = width - 96;
  let measured = ctx.measureText(label).width;
  if (measured > maxTextWidth) {
    headlineSize = Math.max(
      28,
      Math.floor((headlineSize * maxTextWidth) / measured),
    );
    ctx.font = `800 ${headlineSize}px "Segoe UI", system-ui, -apple-system, sans-serif`;
    measured = ctx.measureText(label).width;
  }

  const hasFooter = Boolean(sublabel || dateStr);
  const headlineY = hasFooter ? height * 0.41 : height * 0.5;
  ctx.fillText(label, width / 2, headlineY);

  if (hasFooter) {
    // Divider line
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pad + 28, height * 0.62);
    ctx.lineTo(width - pad - 28, height * 0.62);
    ctx.stroke();

    const footerParts = [sublabel, dateStr].filter(Boolean);
    const footerText = footerParts.join("  ·  ");
    ctx.font = `700 20px "Courier New", ui-monospace, monospace`;
    ctx.fillText(footerText, width / 2, height * 0.75);
  }

  // Slight organic ink grain alpha mask so it looks like a pressed stamp
  const imageData = ctx.getImageData(0, 0, width, height);
  const pixels = imageData.data;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] > 20) {
      const px = (i / 4) % width;
      const py = Math.floor(i / 4 / width);
      const grain =
        (((Math.sin(px * 12.9898 + py * 78.233) * 43758.5453) % 1) + 1) % 1;
      if (grain > 0.88) {
        pixels[i + 3] = Math.floor(pixels[i + 3] * 0.55);
      } else {
        pixels[i + 3] = Math.floor(pixels[i + 3] * 0.92);
      }
    }
  }
  ctx.putImageData(imageData, 0, 0);

  return {
    dataUrl: canvas.toDataURL("image/png"),
    aspectRatio: width / height,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

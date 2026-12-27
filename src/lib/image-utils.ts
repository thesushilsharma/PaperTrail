/**
 * Trims empty/transparent borders around a canvas and returns a tight PNG data URL + aspect ratio.
 */
export function trimCanvasToPng(
  source: HTMLCanvasElement,
  padding = 12,
): { dataUrl: string; aspectRatio: number } | null {
  const { width, height } = source;
  const ctx = source.getContext("2d");
  if (!ctx || width === 0 || height === 0) return null;

  const { data } = ctx.getImageData(0, 0, width, height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 12) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  const cropX = Math.max(0, minX - padding);
  const cropY = Math.max(0, minY - padding);
  const cropW = Math.min(width - cropX, maxX - minX + 1 + padding * 2);
  const cropH = Math.min(height - cropY, maxY - minY + 1 + padding * 2);

  const out = document.createElement("canvas");
  out.width = Math.max(1, cropW);
  out.height = Math.max(1, cropH);
  const outCtx = out.getContext("2d");
  if (!outCtx) return null;

  outCtx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  return {
    dataUrl: out.toDataURL("image/png"),
    aspectRatio: out.width / out.height,
  };
}

/**
 * Loads an uploaded image file onto an offscreen canvas, optionally knocks out near-white
 * paper backgrounds, trims empty margins, and exports a clean PNG data URL.
 */
export async function processUploadedImage(
  file: File,
  options: { removeWhiteBackground?: boolean; maxDimension?: number } = {},
): Promise<{ dataUrl: string; aspectRatio: number }> {
  const { removeWhiteBackground = true, maxDimension = 1200 } = options;
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image file."));
      el.src = objectUrl;
    });

    const scale = Math.min(
      1,
      maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1),
    );
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");

    ctx.drawImage(img, 0, 0, width, height);

    if (removeWhiteBackground) {
      const imageData = ctx.getImageData(0, 0, width, height);
      const pixels = imageData.data;
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i];
        const g = pixels[i + 1];
        const b = pixels[i + 2];
        const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (luminance > 232) {
          pixels[i + 3] = 0;
        } else if (luminance > 200) {
          const factor = (232 - luminance) / 32;
          pixels[i + 3] = Math.round(pixels[i + 3] * factor);
        }
      }
      ctx.putImageData(imageData, 0, 0);
    }

    const trimmed = trimCanvasToPng(canvas, 8);
    if (trimmed) return trimmed;

    return {
      dataUrl: canvas.toDataURL("image/png"),
      aspectRatio: width / height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function renderTypedSignatureToPng(
  text: string,
  fontFamily: string,
  color: string,
): { dataUrl: string; aspectRatio: number } | null {
  const clean = text.trim();
  if (!clean) return null;

  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 280;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  let fontSize = 112;
  ctx.font = `400 ${fontSize}px ${fontFamily}`;
  const maxWidth = canvas.width - 80;
  const measured = ctx.measureText(clean).width;
  if (measured > maxWidth && measured > 0) {
    fontSize = Math.max(40, Math.floor((fontSize * maxWidth) / measured));
    ctx.font = `400 ${fontSize}px ${fontFamily}`;
  }

  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(clean, canvas.width / 2, canvas.height / 2);

  return trimCanvasToPng(canvas, 16);
}

import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { PageViewportMeta } from "@/lib/types";

type PdfJsModule = typeof import("pdfjs-dist");

let cachedPdfJs: Promise<PdfJsModule> | null = null;

/**
 * Dynamically imports pdfjs-dist only on the client and pins its worker
 * to the local copy in /public/pdf.worker.min.mjs (no external CDN needed).
 */
export async function getPdfJs(): Promise<PdfJsModule> {
  if (typeof window === "undefined") {
    throw new Error("pdfjs-dist can only be loaded in the browser.");
  }
  if (!cachedPdfJs) {
    cachedPdfJs = import("pdfjs-dist").then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return mod;
    });
  }
  return cachedPdfJs;
}

export async function openPdfDocument(
  bytes: Uint8Array,
): Promise<{ pdf: PDFDocumentProxy; pages: PageViewportMeta[] }> {
  const pdfjs = await getPdfJs();
  // Clone bytes because PDF.js transfers the buffer to its worker and detaches the original.
  const workerBytes = bytes.slice();
  const loadingTask = pdfjs.getDocument({
    data: workerBytes,
    useSystemFonts: true,
  });
  const pdf = await loadingTask.promise;

  const pages: PageViewportMeta[] = [];
  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    pages.push({
      pageNumber: i,
      width: viewport.width,
      height: viewport.height,
      rotation: page.rotate ?? 0,
    });
  }

  return { pdf, pages };
}

export async function renderPdfPageToCanvas(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  scale: number,
): Promise<{ width: number; height: number; cancel: () => void }> {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssViewport = page.getViewport({ scale });
  const renderViewport = page.getViewport({ scale: scale * dpr });

  canvas.width = Math.max(1, Math.floor(renderViewport.width));
  canvas.height = Math.max(1, Math.floor(renderViewport.height));
  canvas.style.width = `${cssViewport.width}px`;
  canvas.style.height = `${cssViewport.height}px`;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Could not initialize 2D canvas context.");
  }

  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({
    canvas,
    canvasContext: context,
    viewport: renderViewport,
  });

  await renderTask.promise;

  return {
    width: cssViewport.width,
    height: cssViewport.height,
    cancel: () => renderTask.cancel(),
  };
}

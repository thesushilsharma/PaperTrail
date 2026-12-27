export type FieldKind = "signature" | "initials" | "stamp" | "date" | "text";

export type AssetKind = "signature" | "initials" | "stamp";

export type InkColor = "#1a1a1a" | "#1e3a8a" | "#991b1b" | "#14532d";

export type SignatureFontId = "caveat" | "dancing" | "great-vibes" | "serif";

export interface SavedAsset {
  id: string;
  kind: AssetKind;
  label: string;
  dataUrl: string;
  /** Intrinsic width / height ratio of the PNG image */
  aspectRatio: number;
  createdAt: string;
}

export interface PlacedField {
  id: string;
  kind: FieldKind;
  /** 1-indexed PDF page number */
  pageNumber: number;
  /** Normalized left offset (0..1 of displayed page width) */
  x: number;
  /** Normalized top offset (0..1 of displayed page height) */
  y: number;
  /** Normalized width (0..1 of displayed page width) */
  width: number;
  /** Normalized height (0..1 of displayed page height) */
  height: number;
  /** Data URL for image-backed fields (signature / initials / stamp) */
  imageDataUrl?: string;
  /** Intrinsic aspect ratio for image-backed fields */
  aspectRatio?: number;
  /** Text value for date / text fields */
  text?: string;
  /** Text ink color hex for date / text fields */
  color?: string;
  /** Label shown in inspector / receipt */
  label: string;
}

export interface PageViewportMeta {
  pageNumber: number;
  width: number;
  height: number;
  rotation: number;
}

export interface LoadedDocument {
  fileName: string;
  fileSize: number;
  bytes: Uint8Array;
  sha256: string;
  pageCount: number;
  pages: PageViewportMeta[];
  loadedAt: string;
}

export interface SignedExportResult {
  fileName: string;
  bytes: Uint8Array;
  fileSize: number;
  originalSha256: string;
  signedSha256: string;
  signedAt: string;
  fieldCount: number;
  pageCount: number;
  fieldsSummary: Array<{
    id: string;
    kind: FieldKind;
    label: string;
    pageNumber: number;
    text?: string;
  }>;
}

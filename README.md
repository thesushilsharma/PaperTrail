# PaperTrail

Draft, collaborate, convert to PDF, and sign documents with signatures, initials, stamps, and verifiable audit trails.

## Core Modules

1. **PDF Sign, Stamp & Initial** *(Phase 1 — MVP)*
   - Upload any PDF and render pages client-side with `pdfjs-dist`
   - Place draggable **Signature** (draw / type / upload), **Initials**, **Stamp**, and **Date / Text** fields
   - Flatten fields directly into the PDF with `pdf-lib`
   - Compute a SHA-256 hash of both the original and signed PDF

2. **Multi-Party Signing & Audit Trail** *(Phase 2)*
   - Auth, Postgres (`Drizzle` + `Neon`), and S3-compatible object storage
   - Shareable token-based signing links with status flow (`Draft → Sent → Viewed → Signed`)
   - Immutable audit log: signer identity, email, timestamp, IP, action, and PDF hash
   - Role permissions: `Owner`, `Editor`, `Reviewer`, `Signer`, `Viewer`

3. **Collaborative Docs & PDF Conversion** *(Phase 3)*
   - Rich document editor (`Tiptap` / `ProseMirror`) with headers/footers, margin ruler, page size presets, comments, track changes, and version snapshots
   - Real-time sync & presence (`Yjs`)
   - Server-side `HTML` / `DOCX` → immutable PDF conversion (`Playwright` Chromium / `LibreOffice` headless), flowing directly into signing

## Tech Stack

- **App:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, shadcn/ui (Base UI)
- **PDF:** `pdfjs-dist` (viewing), `pdf-lib` (stamping/flattening)
- **Docs:** `Tiptap`, `Yjs` (Phase 3)
- **Backend:** Postgres + Drizzle ORM, Auth, Object Storage (Phase 2)
- **Tooling:** Biome, pnpm

## Non-Goals (for v1)

- Full OOXML/DOCX round-trip fidelity (convert to immutable PDF before signing)
- PAdES/PKCS#7 CA-issued cryptographic certificates (add later as an optional server signing step if required for regulated jurisdictions)
# PaperTrail

Draft `.docx` files, sign PDFs, seal documents with Ed25519, and verify integrity with tamper-evident audit trails.

## Routes

- **`/`** — Client-only Quick Sign (zero upload, local SHA-256 + receipt + local Certificate PDF)
- **`/dashboard`** — Workspace overview (counts + recent activity)
- **`/docs`** — `.docx` editor (`open-docx-editor` + `docx`), versions, collaborator RBAC, PDF conversion
- **`/envelopes`** — Multi-party signing links, 5-role RBAC, Ed25519 sealing, Certificate PDF (QR)
- **`/sign/[token]`** — External signer flow (hashed token, 30-day expiry)
- **`/audit`** — Filterable hash-chained audit log (PDF + Docs + Security) with CSV/JSON export
- **`/verify`** — Public zero-upload SHA-256, Ed25519 seal, and audit chain verifier

## PDF Standards Pipeline *(Planned)*

Target for long-term archival PDFs: **`PDF/A-3b` + `PAdES B-LT`**.

```text
.docx ─► PDF/A-2b/3b ─► Stamp + attach .docx & audit.json (PDF/A-3b) ─► veraPDF ─► PAdES B-B → B-T → B-LT → B-LTA
```

- **PDF/A-3b:** Embed TTF fonts (no `StandardFonts`), add XMP `pdfaid` + sRGB ICC `OutputIntent`, attach source `.docx` + `audit.json` before sealing, no password lock.
- **PAdES:** Add embedded X.509 `/ByteRange` signature (`@signpdf/signpdf`, `B-B`), RFC 3161 TSA timestamp (`B-T`), `/DSS` revocation data (`B-LT`), and re-timestamping (`B-LTA`).
- **PDF/UA:** Deferred until required by a client or regulator.
- **Rule:** Validate every archival PDF with `veraPDF`. Keep the canonical Signed PDF separate from the standalone Certificate PDF so `signed_sha256` never changes.

## Blockchain Timestamping Pipeline *(Optional / Planned)*

Provides independent proof-of-existence (*"don't just trust our server"*) alongside Ed25519 and RFC 3161.

```text
SealManifest / Daily Audit Tip Hash ─► SHA-256 Merkle Root ─► OpenTimestamps (.ots) / L2 Tx ─► Anchor Proof in /verify & Certificate
```

- **Hash-only:** Never put PDFs, `.docx` files, names, emails, or IPs on-chain.
- **No signer friction:** Batched in the background — no wallets or gas fees for users.
- **Default:** `OpenTimestamps (.ots)` (free, open proof). Use an L2 anchor (e.g. Base) only if enterprise clients ask for a transaction link.
- **Key history:** Optionally mirror rotated `/.well-known/papertrail-keys.json` key IDs/fingerprints.

## Stack

- **App:** Next.js 16, React 19.3 (View Transitions), TypeScript, Tailwind v4, shadcn/ui (Base UI)
- **Docs & PDF:** `pdfjs-dist`, `pdf-lib`, `open-docx-editor`, `docx`, `takumi-pdf`, `@formepdf/react`
- **Backend:** Neon Postgres (`drizzle-orm`), Neon Auth, Neon Object Storage (`files-sdk`), Neon Realtime
- **Crypto:** `node:crypto` (SHA-256 + Ed25519), Web Crypto API

## Scripts

```bash
pnpm dev          # start dev server
pnpm build        # production build
pnpm db:push      # push Drizzle schema to Postgres
pnpm db:generate  # generate migrations
pnpm db:migrate   # run migrations
pnpm db:studio    # open Drizzle Studio
```

On a fresh database, apply the immutability triggers after `pnpm db:push`:
`drizzle/0001_audit_immutability.sql` and `drizzle/0002_workspace_audit_immutability.sql`.

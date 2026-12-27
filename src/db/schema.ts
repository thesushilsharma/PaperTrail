import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const ENVELOPE_STATUSES = ["draft", "sent", "completed"] as const;
export type EnvelopeStatus = (typeof ENVELOPE_STATUSES)[number];

export const SIGNER_ROLES = [
  "owner",
  "editor",
  "reviewer",
  "signer",
  "viewer",
] as const;
export type SignerRole = (typeof SIGNER_ROLES)[number];

export const SIGNER_STATUSES = ["pending", "viewed", "signed"] as const;
export type SignerStatus = (typeof SIGNER_STATUSES)[number];

export const AUDIT_ACTIONS = [
  "created",
  "sent",
  "viewed",
  "signed",
  "sealed",
  "completed",
  "downloaded",
  "link_rotated",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface SealManifest {
  version: "papertrail.seal/v1";
  algorithm: "Ed25519";
  keyId: string;
  envelopeId: string;
  title: string;
  originalSha256: string;
  signedSha256: string | null;
  auditChainTipHash: string;
  auditEventCount: number;
  sealedAt: string;
  signers: Array<{
    name: string;
    email: string;
    role: string;
    status: string;
    signedAt: string | null;
  }>;
}

/**
 * All column keys use snake_case so @neon/realtime-drizzle can serialize
 * Drizzle queries directly into Realtime live queries without key mismatches.
 * RLS is intentionally left off: Realtime authorizes via sealed queries, and
 * every Route Handler enforces owner/token scoping before querying or sealing.
 */
export const envelopes = pgTable("envelopes", {
  id: uuid("id").defaultRandom().primaryKey(),
  owner_id: text("owner_id").notNull(),
  owner_email: text("owner_email").notNull(),
  title: text("title").notNull(),
  file_name: text("file_name").notNull(),
  original_object_key: text("original_object_key").notNull(),
  original_sha256: text("original_sha256").notNull(),
  signed_object_key: text("signed_object_key"),
  signed_sha256: text("signed_sha256"),
  file_size: integer("file_size").notNull(),
  page_count: integer("page_count").notNull(),
  status: text("status").$type<EnvelopeStatus>().notNull().default("draft"),
  seal_key_id: text("seal_key_id"),
  seal_algorithm: text("seal_algorithm"),
  seal_signature: text("seal_signature"),
  seal_public_key: text("seal_public_key"),
  seal_manifest: jsonb("seal_manifest").$type<SealManifest>(),
  sealed_at: timestamp("sealed_at", { withTimezone: true }),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updated_at: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  completed_at: timestamp("completed_at", { withTimezone: true }),
});

export const envelopeSigners = pgTable("envelope_signers", {
  id: uuid("id").defaultRandom().primaryKey(),
  envelope_id: uuid("envelope_id")
    .notNull()
    .references(() => envelopes.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  email: text("email").notNull(),
  role: text("role").$type<SignerRole>().notNull().default("signer"),
  token_hash: text("token_hash").notNull().unique(),
  status: text("status").$type<SignerStatus>().notNull().default("pending"),
  expires_at: timestamp("expires_at", { withTimezone: true }),
  viewed_at: timestamp("viewed_at", { withTimezone: true }),
  signed_at: timestamp("signed_at", { withTimezone: true }),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const auditEvents = pgTable("audit_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  envelope_id: uuid("envelope_id")
    .notNull()
    .references(() => envelopes.id, { onDelete: "cascade" }),
  actor_id: text("actor_id"),
  actor_name: text("actor_name").notNull(),
  actor_email: text("actor_email").notNull(),
  action: text("action").$type<AuditAction>().notNull(),
  pdf_sha256: text("pdf_sha256").notNull(),
  ip_address: text("ip_address"),
  user_agent: text("user_agent"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  sequence_number: integer("sequence_number").notNull().default(1),
  prev_hash: text("prev_hash"),
  entry_hash: text("entry_hash"),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type EnvelopeRow = typeof envelopes.$inferSelect;
export type EnvelopeSignerRow = typeof envelopeSigners.$inferSelect;
export type AuditEventRow = typeof auditEvents.$inferSelect;

export const PAGE_SIZES = ["letter", "a4"] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

/**
 * Phase 3 — Collaborative Docs & PDF Conversion
 * Documents author rich content with margin ruler settings, headers/footers,
 * comments, track changes, and version snapshots, then convert directly into
 * Phase 2 signing envelopes.
 */
export const docs = pgTable("docs", {
  id: uuid("id").defaultRandom().primaryKey(),
  owner_id: text("owner_id").notNull(),
  title: text("title").notNull(),
  page_size: text("page_size").$type<PageSize>().notNull().default("letter"),
  margin_left: integer("margin_left").notNull().default(72),
  margin_right: integer("margin_right").notNull().default(72),
  margin_top: integer("margin_top").notNull().default(64),
  margin_bottom: integer("margin_bottom").notNull().default(64),
  header_text: text("header_text").notNull().default(""),
  footer_text: text("footer_text").notNull().default(""),
  content_html: text("content_html").notNull().default(""),
  docx_object_key: text("docx_object_key"),
  file_size: integer("file_size").notNull().default(0),
  sha256: text("sha256"),
  track_changes_enabled: boolean("track_changes_enabled")
    .notNull()
    .default(false),
  last_envelope_id: uuid("last_envelope_id").references(() => envelopes.id, {
    onDelete: "set null",
  }),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updated_at: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const docComments = pgTable("doc_comments", {
  id: uuid("id").defaultRandom().primaryKey(),
  doc_id: uuid("doc_id")
    .notNull()
    .references(() => docs.id, { onDelete: "cascade" }),
  author_id: text("author_id").notNull(),
  author_name: text("author_name").notNull(),
  author_email: text("author_email").notNull(),
  quote: text("quote").notNull().default(""),
  body: text("body").notNull(),
  resolved: boolean("resolved").notNull().default(false),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const docVersions = pgTable("doc_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  doc_id: uuid("doc_id")
    .notNull()
    .references(() => docs.id, { onDelete: "cascade" }),
  version_number: integer("version_number").notNull(),
  label: text("label").notNull(),
  author_name: text("author_name").notNull(),
  content_html: text("content_html").notNull(),
  docx_object_key: text("docx_object_key"),
  header_text: text("header_text").notNull().default(""),
  footer_text: text("footer_text").notNull().default(""),
  margin_left: integer("margin_left").notNull().default(72),
  margin_right: integer("margin_right").notNull().default(72),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const DOC_ROLES = ["owner", "editor", "reviewer", "viewer"] as const;
export type DocRole = (typeof DOC_ROLES)[number];

export const docCollaborators = pgTable(
  "doc_collaborators",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    doc_id: uuid("doc_id")
      .notNull()
      .references(() => docs.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    user_id: text("user_id"),
    name: text("name").notNull().default(""),
    role: text("role").$type<DocRole>().notNull().default("viewer"),
    invited_by: text("invited_by").notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("doc_collaborators_doc_email_idx").on(
      table.doc_id,
      table.email,
    ),
  ],
);

export type DocRow = typeof docs.$inferSelect;
export type DocCommentRow = typeof docComments.$inferSelect;
export type DocVersionRow = typeof docVersions.$inferSelect;
export type DocCollaboratorRow = typeof docCollaborators.$inferSelect;

export const WORKSPACE_AUDIT_CATEGORIES = [
  "envelope",
  "doc",
  "security",
] as const;
export type WorkspaceAuditCategory =
  (typeof WORKSPACE_AUDIT_CATEGORIES)[number];

export const WORKSPACE_AUDIT_ACTIONS = [
  // Envelope / PDF Signing
  "envelope_created",
  "envelope_sent",
  "envelope_viewed",
  "envelope_reopened",
  "downloaded_original",
  "downloaded_signed",
  "downloaded_certificate",
  "signed",
  "approved",
  "completed",
  "sealed",
  "link_rotated",
  "envelope_deleted",
  // Docs / Word Collaboration
  "doc_created",
  "doc_uploaded",
  "doc_opened",
  "doc_session_closed",
  "doc_edited_saved",
  "doc_renamed",
  "doc_updated",
  "doc_version_saved",
  "doc_version_restored",
  "doc_exported_docx",
  "doc_exported_pdf",
  "doc_converted_to_envelope",
  "doc_comment_added",
  "doc_comment_resolved",
  "doc_comment_deleted",
  "doc_collaborator_added",
  "doc_collaborator_role_changed",
  "doc_collaborator_removed",
  "doc_deleted",
  // Security / Access / Verification
  "access_denied_rbac",
  "link_expired",
  "link_invalid",
  "invalid_file_rejected",
  "verify_checked_authentic",
  "verify_checked_unknown",
] as const;
export type WorkspaceAuditAction = (typeof WORKSPACE_AUDIT_ACTIONS)[number];

export const workspaceAuditEvents = pgTable("workspace_audit_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  owner_id: text("owner_id").notNull(),
  category: text("category").$type<WorkspaceAuditCategory>().notNull(),
  resource_type: text("resource_type").notNull(),
  resource_id: text("resource_id"),
  resource_title: text("resource_title"),
  action: text("action").$type<WorkspaceAuditAction>().notNull(),
  outcome: text("outcome"),
  actor_id: text("actor_id"),
  actor_name: text("actor_name").notNull(),
  actor_email: text("actor_email").notNull().default(""),
  sha256_before: text("sha256_before"),
  sha256_after: text("sha256_after"),
  ip_address: text("ip_address"),
  user_agent: text("user_agent"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  sequence_number: integer("sequence_number").notNull().default(1),
  prev_hash: text("prev_hash").notNull(),
  entry_hash: text("entry_hash").notNull(),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type WorkspaceAuditEventRow = typeof workspaceAuditEvents.$inferSelect;

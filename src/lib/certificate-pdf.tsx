import "server-only";
import { renderDocument } from "@formepdf/core";
import {
  Cell,
  Document,
  Fixed,
  Page,
  QrCode,
  Row,
  StyleSheet,
  Table,
  Text,
  View,
} from "@formepdf/react";
import type { AuditEventRow, EnvelopeRow } from "@/db/schema";
import type { AuditChainVerification } from "@/lib/crypto-seal";

interface SignerSummary {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  viewed_at: Date | null;
  signed_at: Date | null;
}

export interface CertificateInput {
  envelope: EnvelopeRow;
  signers: SignerSummary[];
  auditEvents: AuditEventRow[];
  verificationUrl: string;
  chainVerification: AuditChainVerification;
  sealVerification: { sealed: boolean; valid: boolean; reason?: string };
}

const styles = StyleSheet.create({
  page: {
    fontFamily: "Helvetica",
    fontSize: 9,
    color: "#1c1917",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    borderBottomWidth: 1.5,
    borderBottomColor: "#1c1917",
    paddingBottom: 14,
    marginBottom: 16,
  },
  eyebrow: {
    fontSize: 7.5,
    fontWeight: 700,
    letterSpacing: 1.4,
    color: "#78716c",
    textTransform: "uppercase",
    marginBottom: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: 700,
    color: "#1c1917",
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 9.5,
    color: "#57534e",
  },
  section: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 8.5,
    fontWeight: 700,
    letterSpacing: 1.1,
    textTransform: "uppercase",
    color: "#57534e",
    marginBottom: 6,
  },
  card: {
    borderWidth: 1,
    borderColor: "#e7e5e4",
    backgroundColor: "#fafaf9",
    padding: 10,
    gap: 5,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  metaLabel: {
    fontSize: 7.5,
    fontWeight: 700,
    textTransform: "uppercase",
    color: "#78716c",
  },
  mono: {
    fontFamily: "Courier",
    fontSize: 7.5,
    color: "#1c1917",
  },
  th: {
    backgroundColor: "#f5f5f4",
    fontWeight: 700,
    fontSize: 7.5,
    textTransform: "uppercase",
    color: "#44403c",
    padding: 5,
    borderWidth: 0.5,
    borderColor: "#d6d3d1",
  },
  td: {
    fontSize: 8,
    color: "#1c1917",
    padding: 5,
    borderWidth: 0.5,
    borderColor: "#e7e5e4",
  },
  tdMono: {
    fontFamily: "Courier",
    fontSize: 6.8,
    color: "#44403c",
    padding: 5,
    borderWidth: 0.5,
    borderColor: "#e7e5e4",
  },
  footer: {
    borderTopWidth: 0.75,
    borderTopColor: "#d6d3d1",
    paddingTop: 6,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: "#78716c",
  },
});

function fmtUtc(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  return `${d.toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

function shortHex(hex: string | null | undefined): string {
  if (!hex) return "—";
  return hex.length > 20 ? `${hex.slice(0, 10)}…${hex.slice(-8)}` : hex;
}

export async function renderAuditCertificatePdf(
  input: CertificateInput,
): Promise<Uint8Array> {
  const {
    envelope,
    signers,
    auditEvents,
    verificationUrl,
    chainVerification,
    sealVerification,
  } = input;
  const generatedAt = fmtUtc(new Date());
  const chainSummary =
    chainVerification.checkedCount === 0
      ? `LEGACY (${chainVerification.legacyUnchainedCount} unchained)`
      : chainVerification.valid
        ? `INTACT — ${chainVerification.checkedCount}/${chainVerification.checkedCount} linked entries`
        : `BROKEN at sequence #${chainVerification.brokenAtSequence}`;
  const sealSummary = !sealVerification.sealed
    ? "PENDING (awaiting completion)"
    : sealVerification.valid
      ? `VALID (${envelope.seal_algorithm ?? "Ed25519"})`
      : `INVALID (${sealVerification.reason ?? "verification failed"})`;

  const element = (
    <Document
      title={`Audit Certificate — ${envelope.title}`}
      author="PaperTrail"
      subject="Certificate of Completion & Immutable Audit Trail"
      creator="PaperTrail (@formepdf/react)"
    >
      <Page size="Letter" margin={44} style={styles.page}>
        {/* Header with QR Verification Code */}
        <View style={styles.headerRow}>
          <View style={{ flexGrow: 1, paddingRight: 16 }}>
            <Text style={styles.eyebrow}>
              PaperTrail · Certificate of Completion
            </Text>
            <Text style={styles.title}>{envelope.title}</Text>
            <Text style={styles.subtitle}>
              Status: {envelope.status.toUpperCase()} · {envelope.page_count}{" "}
              page{envelope.page_count === 1 ? "" : "s"} · Envelope{" "}
              {envelope.id.slice(0, 8)}
            </Text>
          </View>
          <View style={{ alignItems: "center" }}>
            <QrCode data={verificationUrl} size={62} color="#1c1917" />
            <Text style={{ fontSize: 6, color: "#78716c", marginTop: 2 }}>
              Scan to verify
            </Text>
          </View>
        </View>

        {/* Document & Cryptographic Fingerprints */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Document Integrity (SHA-256)</Text>
          <View style={styles.card}>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>File Name</Text>
              <Text style={{ fontSize: 8.5 }}>{envelope.file_name}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Owner</Text>
              <Text style={{ fontSize: 8.5 }}>{envelope.owner_email}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Completed</Text>
              <Text style={{ fontSize: 8.5 }}>
                {fmtUtc(envelope.completed_at)}
              </Text>
            </View>
            <View style={{ marginTop: 4 }}>
              <Text style={styles.metaLabel}>Original PDF SHA-256</Text>
              <Text style={styles.mono}>{envelope.original_sha256}</Text>
            </View>
            {envelope.signed_sha256 && (
              <View style={{ marginTop: 3 }}>
                <Text style={styles.metaLabel}>Final Signed PDF SHA-256</Text>
                <Text style={styles.mono}>{envelope.signed_sha256}</Text>
              </View>
            )}
            <View style={{ marginTop: 4 }}>
              <Text style={styles.metaLabel}>Public Verification URL</Text>
              <Text style={styles.mono}>{verificationUrl}</Text>
            </View>
          </View>
        </View>

        {/* Cryptographic Seal & Audit Chain */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            Cryptographic Seal & Audit Chain
          </Text>
          <View style={styles.card}>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Ed25519 Seal Status</Text>
              <Text style={{ fontSize: 8.5, fontWeight: 700 }}>
                {sealSummary}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Seal Key ID</Text>
              <Text style={styles.mono}>{envelope.seal_key_id ?? "—"}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Sealed At</Text>
              <Text style={styles.mono}>{fmtUtc(envelope.sealed_at)}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Audit Chain Status</Text>
              <Text style={{ fontSize: 8.5, fontWeight: 700 }}>
                {chainSummary}
              </Text>
            </View>
            {envelope.seal_signature && (
              <View style={{ marginTop: 3 }}>
                <Text style={styles.metaLabel}>
                  Ed25519 Signature Fingerprint
                </Text>
                <Text style={styles.mono}>
                  {shortHex(envelope.seal_signature)}
                </Text>
              </View>
            )}
            {chainVerification.tipHash && (
              <View style={{ marginTop: 3 }}>
                <Text style={styles.metaLabel}>Audit Chain Tip Hash</Text>
                <Text style={styles.mono}>{chainVerification.tipHash}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Signers Table */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Recipients ({signers.length})</Text>
          {signers.length === 0 ? (
            <View style={styles.card}>
              <Text style={{ fontSize: 8.5, color: "#78716c" }}>
                No recipients assigned yet.
              </Text>
            </View>
          ) : (
            <Table
              columns={[
                { width: { fraction: 0.24 } },
                { width: { fraction: 0.3 } },
                { width: { fraction: 0.12 } },
                { width: { fraction: 0.12 } },
                { width: { fraction: 0.22 } },
              ]}
            >
              <Row header>
                <Cell style={styles.th}>
                  <Text>Name</Text>
                </Cell>
                <Cell style={styles.th}>
                  <Text>Email</Text>
                </Cell>
                <Cell style={styles.th}>
                  <Text>Role</Text>
                </Cell>
                <Cell style={styles.th}>
                  <Text>Status</Text>
                </Cell>
                <Cell style={styles.th}>
                  <Text>Signed At</Text>
                </Cell>
              </Row>
              {signers.map((s) => (
                <Row key={s.id}>
                  <Cell style={styles.td}>
                    <Text>{s.name}</Text>
                  </Cell>
                  <Cell style={styles.td}>
                    <Text>{s.email}</Text>
                  </Cell>
                  <Cell style={styles.td}>
                    <Text>{s.role.toUpperCase()}</Text>
                  </Cell>
                  <Cell style={styles.td}>
                    <Text>{s.status.toUpperCase()}</Text>
                  </Cell>
                  <Cell style={styles.tdMono}>
                    <Text>{fmtUtc(s.signed_at)}</Text>
                  </Cell>
                </Row>
              ))}
            </Table>
          )}
        </View>

        {/* Chronological Immutable Audit Trail */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            Immutable Audit Trail ({auditEvents.length} events)
          </Text>
          <Table
            columns={[
              { width: { fraction: 0.22 } },
              { width: { fraction: 0.13 } },
              { width: { fraction: 0.27 } },
              { width: { fraction: 0.15 } },
              { width: { fraction: 0.23 } },
            ]}
          >
            <Row header>
              <Cell style={styles.th}>
                <Text>Timestamp (UTC)</Text>
              </Cell>
              <Cell style={styles.th}>
                <Text>Action</Text>
              </Cell>
              <Cell style={styles.th}>
                <Text>Actor</Text>
              </Cell>
              <Cell style={styles.th}>
                <Text>IP</Text>
              </Cell>
              <Cell style={styles.th}>
                <Text>PDF SHA-256</Text>
              </Cell>
            </Row>
            {auditEvents.map((ev) => (
              <Row key={ev.id}>
                <Cell style={styles.tdMono}>
                  <Text>{fmtUtc(ev.created_at)}</Text>
                </Cell>
                <Cell style={styles.td}>
                  <Text>{ev.action.toUpperCase()}</Text>
                </Cell>
                <Cell style={styles.td}>
                  <Text>{`${ev.actor_name}\n${ev.actor_email}`}</Text>
                </Cell>
                <Cell style={styles.tdMono}>
                  <Text>{ev.ip_address ?? "—"}</Text>
                </Cell>
                <Cell style={styles.tdMono}>
                  <Text>{shortHex(ev.pdf_sha256)}</Text>
                </Cell>
              </Row>
            ))}
          </Table>
        </View>

        <Fixed position="footer">
          <View style={styles.footer}>
            <Text>Generated {generatedAt} · PaperTrail Audit Certificate</Text>
            <Text>ID: {envelope.id}</Text>
          </View>
        </Fixed>
      </Page>
    </Document>
  );

  return renderDocument(element);
}

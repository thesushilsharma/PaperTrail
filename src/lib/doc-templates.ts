import type { PageSize } from "@/db/schema";

export interface DocTemplate {
  title: string;
  pageSize: PageSize;
  headerText: string;
  footerText: string;
  contentHtml: string;
}

export const DEFAULT_AGREEMENT_TEMPLATE: DocTemplate = {
  title: "Services & NDA Draft",
  pageSize: "letter",
  headerText: "PAPERTRAIL DRAFT AGREEMENT   ·   CONFIDENTIAL",
  footerText: "Draft authored in PaperTrail Docs",
  contentHtml: [
    "<h1>Master Services &amp; Non-Disclosure Agreement</h1>",
    "<p><strong>Effective Date:</strong> Upon final electronic signature by all parties. <strong>Reference:</strong> PT-DRAFT-2026.</p>",
    "<h2>1. Scope of Engagement</h2>",
    "<p>This Agreement governs the professional services, deliverables, and evaluation materials exchanged between the Client and Service Provider. Specific project milestones, fee schedules, and acceptance criteria may be attached as numbered Statements of Work.</p>",
    "<h2>2. Confidentiality &amp; Data Handling</h2>",
    "<p>Each party agrees to protect the other party's non-public technical, commercial, and financial information using at least reasonable care and to limit disclosure to personnel with a direct need to know.</p>",
    "<ul>",
    "<li>Confidential obligations survive for two (2) years following expiration.</li>",
    "<li>Publicly available or independently developed materials are excluded.</li>",
    "<li>Upon request, receiving parties will return or destroy confidential copies.</li>",
    "</ul>",
    "<h2>3. Payment Terms &amp; Deliverables</h2>",
    "<table>",
    "<thead><tr><th>Milestone</th><th>Deliverable</th><th>Target Timeline</th></tr></thead>",
    "<tbody>",
    "<tr><td>Phase 1</td><td>Discovery &amp; Architecture Brief</td><td>Week 2</td></tr>",
    "<tr><td>Phase 2</td><td>Implementation &amp; Review Cycle</td><td>Week 6</td></tr>",
    "<tr><td>Phase 3</td><td>Final Acceptance &amp; Handoff</td><td>Week 8</td></tr>",
    "</tbody>",
    "</table>",
    '<p><em>Review note:</em> Toggle <ins class="track-ins">Suggest mode</ins> to propose tracked edits before freezing and converting this draft to a signed PDF.</p>',
    "<hr />",
    "<h2>4. Execution</h2>",
    "<p>By signing below via PaperTrail, the undersigned acknowledge that they have reviewed and accepted the terms above. A SHA-256 fingerprint of the final PDF is logged in the immutable audit trail.</p>",
  ].join(""),
};

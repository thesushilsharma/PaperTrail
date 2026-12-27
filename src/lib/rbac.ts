import type { SignerRole } from "@/db/schema";

export type Permission =
  | "canView"
  | "canViewAudit"
  | "canDownload"
  | "canReview"
  | "canSign"
  | "canEdit"
  | "canInvite"
  | "canRotateLink"
  | "canSeal"
  | "canDelete";

export interface RoleDefinition {
  role: SignerRole;
  label: string;
  description: string;
  permissions: Record<Permission, boolean>;
}

/**
 * Single source of truth for Identity Management & Signer RBAC across PaperTrail.
 */
export const RBAC_ROLES: Record<SignerRole, RoleDefinition> = {
  owner: {
    role: "owner",
    label: "Owner",
    description:
      "Full control over envelope, recipients, link rotation, sealing, audit logs, and deletion.",
    permissions: {
      canView: true,
      canViewAudit: true,
      canDownload: true,
      canReview: true,
      canSign: true,
      canEdit: true,
      canInvite: true,
      canRotateLink: true,
      canSeal: true,
      canDelete: true,
    },
  },
  editor: {
    role: "editor",
    label: "Editor",
    description:
      "Can review, edit, invite recipients, download, and sign documents.",
    permissions: {
      canView: true,
      canViewAudit: true,
      canDownload: true,
      canReview: true,
      canSign: true,
      canEdit: true,
      canInvite: true,
      canRotateLink: false,
      canSeal: false,
      canDelete: false,
    },
  },
  reviewer: {
    role: "reviewer",
    label: "Reviewer",
    description:
      "Can view, download, review/approve, and place approval stamps or comments.",
    permissions: {
      canView: true,
      canViewAudit: true,
      canDownload: true,
      canReview: true,
      canSign: false,
      canEdit: false,
      canInvite: false,
      canRotateLink: false,
      canSeal: false,
      canDelete: false,
    },
  },
  signer: {
    role: "signer",
    label: "Signer",
    description:
      "Can view, download, and apply legally-logged signatures, initials, stamps, and dates.",
    permissions: {
      canView: true,
      canViewAudit: false,
      canDownload: true,
      canReview: false,
      canSign: true,
      canEdit: false,
      canInvite: false,
      canRotateLink: false,
      canSeal: false,
      canDelete: false,
    },
  },
  viewer: {
    role: "viewer",
    label: "Viewer",
    description: "Read-only access to view and download the document.",
    permissions: {
      canView: true,
      canViewAudit: false,
      canDownload: true,
      canReview: false,
      canSign: false,
      canEdit: false,
      canInvite: false,
      canRotateLink: false,
      canSeal: false,
      canDelete: false,
    },
  },
};

export function hasPermission(
  role: SignerRole,
  permission: Permission,
): boolean {
  return Boolean(RBAC_ROLES[role]?.permissions[permission]);
}

export function canSubmitSigningAction(role: SignerRole): boolean {
  return hasPermission(role, "canSign") || hasPermission(role, "canReview");
}

export function getRoleSummaryList(): Array<{
  role: SignerRole;
  label: string;
  description: string;
  capabilities: string[];
}> {
  return (Object.values(RBAC_ROLES) as RoleDefinition[]).map((def) => ({
    role: def.role,
    label: def.label,
    description: def.description,
    capabilities: (
      Object.entries(def.permissions) as Array<[Permission, boolean]>
    )
      .filter(([, enabled]) => enabled)
      .map(([perm]) => perm.replace(/^can/, "")),
  }));
}

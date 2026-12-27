import type { DocRole } from "@/db/schema";

export type DocPermission =
  | "view"
  | "comment"
  | "edit"
  | "saveVersion"
  | "restoreVersion"
  | "export"
  | "convert"
  | "manageAccess"
  | "delete";

export const DOC_ROLE_INFO: Record<
  DocRole,
  {
    label: string;
    description: string;
    permissions: Record<DocPermission, boolean>;
  }
> = {
  owner: {
    label: "Owner",
    description:
      "Full control: edit, save/restore versions, share access, convert to signing envelope, and delete.",
    permissions: {
      view: true,
      comment: true,
      edit: true,
      saveVersion: true,
      restoreVersion: true,
      export: true,
      convert: true,
      manageAccess: true,
      delete: true,
    },
  },
  editor: {
    label: "Editor",
    description:
      "Can open, edit, save/restore snapshots, comment, export, and send to sign.",
    permissions: {
      view: true,
      comment: true,
      edit: true,
      saveVersion: true,
      restoreVersion: true,
      export: true,
      convert: true,
      manageAccess: false,
      delete: false,
    },
  },
  reviewer: {
    label: "Reviewer",
    description: "Can view, comment/resolve feedback, and export copies.",
    permissions: {
      view: true,
      comment: true,
      edit: false,
      saveVersion: false,
      restoreVersion: false,
      export: true,
      convert: false,
      manageAccess: false,
      delete: false,
    },
  },
  viewer: {
    label: "Viewer",
    description: "Read-only access to view and export copies.",
    permissions: {
      view: true,
      comment: false,
      edit: false,
      saveVersion: false,
      restoreVersion: false,
      export: true,
      convert: false,
      manageAccess: false,
      delete: false,
    },
  },
};

export function canDoc(role: DocRole, permission: DocPermission): boolean {
  return Boolean(DOC_ROLE_INFO[role]?.permissions[permission]);
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type TenantRole = "owner" | "admin" | "supervisor" | "member" | "viewer";

export const ROLE_LABELS: Record<TenantRole, string> = {
  owner: "Owner",
  admin: "Admin",
  supervisor: "Supervisor",
  member: "Anggota",
  viewer: "Viewer",
};

const WRITE_ROLES = new Set<TenantRole>(["owner", "admin", "supervisor", "member"]);
const ADMIN_ROLES = new Set<TenantRole>(["owner", "admin"]);

export function canWriteOperationalLogs(role?: string | null): boolean {
  if (!role) return false;
  return WRITE_ROLES.has(role as TenantRole);
}

export function canManageTenantMembers(role?: string | null): boolean {
  if (!role) return false;
  return ADMIN_ROLES.has(role as TenantRole);
}

export function getRoleLabel(role?: string | null): string {
  if (!role) return "Anggota";
  return ROLE_LABELS[role as TenantRole] || role;
}

import { AdminRole } from '@prisma/client';

export type AdminPermission =
  | 'dashboard:view'
  | 'donations:summary'
  | 'donations:read'
  | 'donations:manage'
  | 'campaigns:manage'
  | 'content:manage'
  | 'newsletter:manage'
  | 'newsletter:export'
  | 'volunteers:manage'
  | 'team:manage'
  | 'messages:read'
  | 'messages:send'
  | 'messages:manage'
  | 'messages:settings'
  | 'messages:templates'
  | 'audit:read';

const permissionRoles: Record<AdminPermission, readonly AdminRole[]> = {
  'dashboard:view': Object.values(AdminRole),
  'donations:summary': [AdminRole.SUPER_ADMIN, AdminRole.ADMINISTRATOR, AdminRole.FINANCE_OFFICER, AdminRole.AUDITOR],
  'donations:read': [AdminRole.SUPER_ADMIN, AdminRole.FINANCE_OFFICER, AdminRole.AUDITOR],
  'donations:manage': [AdminRole.SUPER_ADMIN, AdminRole.FINANCE_OFFICER],
  'campaigns:manage': [AdminRole.SUPER_ADMIN, AdminRole.ADMINISTRATOR, AdminRole.CAMPAIGN_MANAGER],
  'content:manage': [AdminRole.SUPER_ADMIN, AdminRole.ADMINISTRATOR, AdminRole.CONTENT_EDITOR],
  'newsletter:manage': [AdminRole.SUPER_ADMIN, AdminRole.ADMINISTRATOR, AdminRole.CONTENT_EDITOR],
  'newsletter:export': [AdminRole.SUPER_ADMIN, AdminRole.ADMINISTRATOR],
  'volunteers:manage': [AdminRole.SUPER_ADMIN, AdminRole.ADMINISTRATOR, AdminRole.VOLUNTEER_COORDINATOR],
  'team:manage': [AdminRole.SUPER_ADMIN],
  // Messages & Email Center. FINANCE_OFFICER and VOLUNTEER_COORDINATOR receive a
  // server-enforced source scope (donation / volunteer threads, plus anything
  // explicitly assigned to them) rather than the full inbox.
  'messages:read': [AdminRole.SUPER_ADMIN, AdminRole.ADMINISTRATOR, AdminRole.FINANCE_OFFICER, AdminRole.VOLUNTEER_COORDINATOR],
  'messages:send': [AdminRole.SUPER_ADMIN, AdminRole.ADMINISTRATOR, AdminRole.FINANCE_OFFICER, AdminRole.VOLUNTEER_COORDINATOR],
  'messages:manage': [AdminRole.SUPER_ADMIN, AdminRole.ADMINISTRATOR],
  'messages:settings': [AdminRole.SUPER_ADMIN],
  'messages:templates': [AdminRole.SUPER_ADMIN, AdminRole.ADMINISTRATOR],
  'audit:read': [AdminRole.SUPER_ADMIN, AdminRole.AUDITOR],
};

export function roleCan(role: AdminRole, permission: AdminPermission) {
  return permissionRoles[permission].includes(role);
}

export function rolePermissions(role: AdminRole) {
  return (Object.keys(permissionRoles) as AdminPermission[]).filter((permission) => roleCan(role, permission));
}

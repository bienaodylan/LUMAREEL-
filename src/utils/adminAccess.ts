export const SUPER_ADMIN_EMAILS = [
  'bienaodylan428@gmail.com',
  'arielproduction23@gmail.com',
] as const;

const UNIFIED_ADMIN_ROLES = new Set(['super_admin', 'box_office', 'admin']);

export function isSuperAdminEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  return (SUPER_ADMIN_EMAILS as readonly string[]).includes(clean);
}

export function isAdminRole(role?: string | null): boolean {
  const cleanRole = String(role || '').trim().toLowerCase();
  return UNIFIED_ADMIN_ROLES.has(cleanRole);
}

export function normalizeAccountRole(
  role?: string | null,
  email?: string | null
): 'super_admin' | 'gate_agent' | 'customer' {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (isSuperAdminEmail(cleanEmail)) return 'super_admin';
  const cleanRole = String(role || '').trim().toLowerCase();
  if (UNIFIED_ADMIN_ROLES.has(cleanRole)) return 'super_admin';
  if (cleanRole === 'gate_agent') return 'gate_agent';
  return 'customer';
}

export function isSuperAdminUser(user?: { email?: string | null; role?: string | null } | null): boolean {
  if (!user) return false;
  const cleanEmail = String(user.email || '').trim().toLowerCase();
  return isAdminRole(user.role) || isSuperAdminEmail(cleanEmail);
}

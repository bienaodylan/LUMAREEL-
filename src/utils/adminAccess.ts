export const SUPER_ADMIN_EMAILS = [
  'bienaodylan428@gmail.com',
  'lumierekacou2@gmail.com',
  'arielproduction23@gmail.com',
] as const;

export function isSuperAdminEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  return (SUPER_ADMIN_EMAILS as readonly string[]).includes(clean);
}

export function isSuperAdminUser(user?: { email?: string | null; role?: string | null } | null): boolean {
  if (!user) return false;
  return user.role === 'super_admin' || isSuperAdminEmail(user.email);
}

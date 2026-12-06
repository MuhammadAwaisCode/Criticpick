export const validCode = (value) => typeof value === 'string' && value.length === 6 && /^\d{6}$/.test(value);
export function enrollmentQR(value) {
  if (typeof value !== 'string' || value.length > 100000) return null;
  if (value.startsWith('data:image/svg+xml;utf-8,') || value.startsWith('data:image/svg+xml;charset=utf-8,') || value.startsWith('data:image/svg+xml,')) {
    try { value = decodeURIComponent(value.slice(value.indexOf(',') + 1)); } catch { return null; }
  }
  if (!/^<svg\b[\s\S]*<\/svg>\s*$/.test(value.trim())) return null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(value.trim())}`;
}
export function factorDecision(factors) {
  if (!Array.isArray(factors?.all)) return { type: 'unavailable' };
  const verified = factors.all.find(f => f.factor_type === 'totp' && f.status === 'verified' && typeof f.id === 'string' && f.id);
  if (verified) return { type: 'verify', id: verified.id };
  if (factors.all.some(f => f.factor_type === 'totp')) return { type: 'unfinished' };
  return { type: 'enroll' };
}

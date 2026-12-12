export const validCode = (value) => typeof value === 'string' && value.length === 6 && /^\d{6}$/.test(value);
export function enrollmentQR(value) {
  if (typeof value !== 'string') return null;
  const header = /^data:image\/svg\+xml(?:;utf-8|;charset=utf-8|;base64)?,/i.exec(value);
  if (!header) return null;
  const payload = value.slice(header[0].length);
  if (!payload.trim()) return null;
  // The SDK prefixes raw XML. Escape it for URL transport; the image decoder handles XML.
  return payload.trimStart().startsWith('<')
    ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(payload)
    : value;
}

function manualKey(totp) {
  let key = totp?.secret;
  if (!key && typeof totp?.uri === 'string') {
    try {
      const uri = new URL(totp.uri);
      if (uri.protocol === 'otpauth:' && uri.host === 'totp') key = uri.searchParams.get('secret');
    } catch { return null; }
  }
  return typeof key === 'string' && /^[A-Z2-7]+=*$/i.test(key) ? key : null;
}

export function enrollmentResult(result) {
  if (result?.error) {
    const known = ['mfa_totp_enroll_not_enabled', 'mfa_factor_name_conflict', 'mfa_max_factors_exceeded', 'over_request_rate_limit'];
    return { issue: known.includes(result.error.code) ? result.error.code : 'provider_error' };
  }
  const data = result?.data;
  if (data?.type !== 'totp') return { issue: 'factor_type' };
  if (typeof data.id !== 'string' || !data.id.trim() || data.id !== data.id.trim()) return { issue: 'factor_id' };
  const qr = enrollmentQR(data.totp?.qr_code);
  const key = manualKey(data.totp);
  return qr || key ? { id: data.id, qr, key } : { issue: 'setup_material_unavailable' };
}
export function factorDecision(factors) {
  if (!Array.isArray(factors?.all) || factors.all.some(f =>
    !f || typeof f.id !== 'string' || !f.id || !f.factor_type ||
    !['verified', 'unverified'].includes(f.status))) return { type: 'unavailable' };
  const verified = factors.all.find(f => f.factor_type === 'totp' && f.status === 'verified' && typeof f.id === 'string' && f.id);
  if (verified) return { type: 'verify', id: verified.id };
  const incomplete = factors.all.find(f => f.factor_type === 'totp' && f.status === 'unverified');
  if (incomplete) return factors.all.some(f => f.status === 'verified')
    ? { type: 'unavailable' } : { type: 'restart', id: incomplete.id };
  return { type: 'enroll' };
}

export async function restartEnrollment(auth, ownerId, selectedId, active) {
  const before = await auth.getUser();
  if (!active() || before.error || !ownerId || before.data?.user?.id !== ownerId) return false;
  // getUser returns an authoritative factor snapshot bound to this exact user.
  const decision = factorDecision({ all: before.data.user.factors });
  if (decision.type !== 'restart' || decision.id !== selectedId) return false;
  const removed = await auth.mfa.unenroll({ factorId: decision.id });
  if (!active() || removed.error || removed.data?.id !== selectedId) return false;
  const listed = await auth.mfa.listFactors();
  if (!active() || listed.error || factorDecision(listed.data).type === 'unavailable' ||
      listed.data.all.some(f => f.id === selectedId)) return false;
  const after = await auth.getUser();
  return active() && !after.error && after.data?.user?.id === ownerId;
}

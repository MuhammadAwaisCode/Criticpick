const schemas = {
  profile: { contactName: 120, phone: 24, city: 100, country: 100 },
  seo: { metaTitle: 70, metaDescription: 160, metaKeywords: 500, facebookUrl: 500,
    instagramUrl: 500, tiktokUrl: 500, youtubeUrl: 500, twitterUrl: 500 },
  policies: { returnPolicyDetails: 4000, warrantyDetails: 4000, termsAndConditions: 4000 },
};
const hosts = { facebookUrl:['facebook.com'], instagramUrl:['instagram.com'], tiktokUrl:['tiktok.com'],
  youtubeUrl:['youtube.com'], twitterUrl:['x.com','twitter.com'] };

export function vendorSection(section, input) {
  if (!Object.hasOwn(schemas, section) || !input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid settings.');
  const fields = schemas[section];
  const result = {};
  if (section === 'policies') {
    if (input.acceptReturns !== true || input.returnWindowDays !== 7) throw Error('Marketplace returns require the seven-day window.');
    Object.assign(result, {acceptReturns:true, returnWindowDays:7});
  }
  for (const [key, limit] of Object.entries(fields)) {
    const value = input[key];
    if (typeof value !== 'string' || value.length > limit || /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw Error('Invalid ' + key + '.');
    result[key] = value.trim();
    if (value && hosts[key]) {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password || url.port ||
          !hosts[key].includes(url.hostname.replace(/^(www|m)\./,''))) throw Error('Invalid social URL.');
    }
  }
  if (Object.keys(input).some(key => !Object.hasOwn(result,key))) throw Error('Unexpected settings field.');
  if (section === 'profile' && (!result.contactName || !/^\+[1-9]\d{7,14}$/.test(result.phone))) throw Error('Enter a contact name and international phone number.');
  return result;
}

export async function changePassword(db, actor, current, password, confirmation) {
  if (!actor || typeof current !== 'string' || !current || current.length > 1024 ||
      typeof password !== 'string' || password.length < 12 || password.length > 128 ||
      password !== confirmation || password === current) return {success:false,error:'Check your current password and enter matching new passwords of 12–128 characters.'};
  const assurance = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assurance.error || !['aal1','aal2'].includes(assurance.data?.currentLevel) ||
      !['aal1','aal2'].includes(assurance.data?.nextLevel) ||
      assurance.data.nextLevel === 'aal2' && assurance.data.currentLevel !== 'aal2') return {success:false,error:'Verify your session and MFA before changing your password.'};
  const result = await db.auth.updateUser({
  current_password: current,
  password
});

if (result.error) {
  console.warn('VENDOR_PASSWORD_UPDATE_FAILED', {
    code: /^[a-z0-9_]{1,80}$/.test(result.error.code || '')
      ? result.error.code
      : 'unknown',
    status: Number(result.error.status) || null
  });
} else if (result.data?.user?.id !== actor) {
  console.warn('VENDOR_PASSWORD_RECEIPT_MISMATCH');
}
  return !result.error && result.data?.user?.id === actor ? {success:true} :
    {success:false,error:'Password change was not confirmed. Check your current password and session.'};
}
import { validDocumentList } from './vendor-document-input.js';

export function submissionStatus(data) {
  if (data?.stage === 'new') return data;
  if (!['draft', 'submitted'].includes(data?.stage) || !data.id ||
      !Number.isSafeInteger(data.revision) || !validDocumentList(data.documents) ||
      !Array.isArray(data.missing) || !Number.isSafeInteger(data.blocked) || data.blocked < 0) {
    throw new Error('Application status could not be confirmed.');
  }
  if (data.stage === 'draft' && data.agreement !== null) {
    const agreement = data.agreement;
    const hasVersion = Number.isSafeInteger(agreement?.version) ||
      (typeof agreement?.version === 'string' && agreement.version.trim().length > 0);
    if (!hasVersion || !['id', 'body', 'hash'].every(key =>
      typeof agreement?.[key] === 'string' && agreement[key].trim().length > 0)) {
      throw new Error('Agreement details could not be confirmed. Refresh or contact support.');
    }
  }
  return data;
}

export async function readSubmission(db) {
  const { data, error } = await db.rpc('cp_kyc_submission_status');
  if (error) throw new Error(error.code === '42501'
    ? 'Sign in with an eligible verified applicant account.'
    : 'Application status could not be loaded. Try refreshing.');
  return submissionStatus(data);
}

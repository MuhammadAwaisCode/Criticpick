export function diagnose(operation, error, category) {
  if (process.env.NODE_ENV !== 'development') return;
  const code = typeof error?.code === 'string' && /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(error.code) ? error.code : 'UNKNOWN';
  console.warn(operation, code, category);
}
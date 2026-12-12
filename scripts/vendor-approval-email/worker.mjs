import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const templateFile = new URL('../../src/emails/vendor-activation.txt', import.meta.url);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const project = 'https://tyalwttsquvgccpxqkeo.supabase.co';
const site = 'https://shop.criticpick.pk';
const sender = /^(?:[^<>\r\n]+ <[a-z0-9._%+-]+@auth-mail\.criticpick\.pk>|[a-z0-9._%+-]+@auth-mail\.criticpick\.pk)$/i;

export function validateEnvironment(env) {
  if (![project, project + '/'].includes(env.NEXT_PUBLIC_SUPABASE_URL) ||
      ![site, site + '/'].includes(env.NEXT_PUBLIC_SITE_URL) ||
      !env.SUPABASE_SERVICE_ROLE_KEY || !env.RESEND_API_KEY || !sender.test(env.RESEND_FROM_EMAIL)) {
    throw new Error('Invalid vendor approval email configuration.');
  }
}

export async function processNext(db, config, request = fetch) {
  const { data: job, error } = await db.rpc('claim_vendor_approval_email');
  if (error) throw new Error('Email claim denied or unavailable.');
  if (!job) return 'empty';
  if (job.state === 'review') return 'review';
  if (!uuid.test(job.vendor) || !uuid.test(job.lease) ||
      !(Date.parse(job.expires) > Date.now() + 10000)) throw new Error('Invalid or expired claim.');

  let outcome = 'review';
  let provider = null;
  if (typeof job.store === 'string' && typeof job.email === 'string' &&
      /^[^\s@,;<>]+@[^\s@,;<>]+$/.test(job.email)) {
    const values = { store: job.store.replace(/\s+/g, ' ').trim(), dashboard: config.dashboard };
    const text = config.body.replace(/{{(store|dashboard)}}/g, (_, key) => values[key]);
    const body = JSON.stringify({ from: config.from, to: [job.email], subject: config.subject, text });
    const permit = await db.rpc('authorize_vendor_approval_email', {
      p_vendor: job.vendor, p_lease: job.lease,
      p_sha256: createHash('sha256').update(body, 'utf8').digest('hex'),
    });
    if (!permit.error && permit.data === 'review') return 'review';
    if (permit.error || permit.data !== 'authorized' || Date.parse(job.expires) <= Date.now() + 10000) {
      throw new Error('Email dispatch authorization expired or denied.');
    }
    try {
      const response = await request('https://api.resend.com/emails', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json',
          'Idempotency-Key': 'vendor-approval/' + job.vendor },
        body,
      });
      if (response.ok) {
        const result = await response.json();
        if (!uuid.test(result?.id)) throw new Error('Unconfirmed acceptance.');
        provider = result.id;
        outcome = 'accepted';
      } else if ([408,429].includes(response.status) || response.status >= 500 ||
          (response.status === 409 && (await response.json()).name === 'concurrent_idempotent_requests')) {
        outcome = 'retry';
      }
    } catch {
      outcome = 'retry';
    }
  }
  const result = await db.rpc('finish_vendor_approval_email', {
    p_vendor: job.vendor, p_lease: job.lease, p_result: outcome, p_provider: provider,
  });
  if (result.error || result.data !== true) throw new Error('Email outcome not recorded.');
  return outcome;
}

async function main() {
  const env = process.env;
  validateEnvironment(env);
  const template = (await readFile(templateFile, 'utf8')).replace(/\r\n/g, '\n').trim();
  const match = /^Subject: ([^\n]+)\n\n([\s\S]+)$/.exec(template);
  if (!match || !match[2].includes('{{store}}') || !match[2].includes('{{dashboard}}')) {
    throw new Error('Invalid approval template.');
  }
  const config = { subject: match[1], body: match[2], dashboard: site + '/vendoradmin',
    from: env.RESEND_FROM_EMAIL, key: env.RESEND_API_KEY };
  const db = createClient(project, env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (url, options) => fetch(url, { ...options, redirect: 'error' }) } });
  for (let i = 0; i < 25; i++) {
    const result = await processNext(db, config);
    if (result === 'empty') break;
    console.log('Vendor approval email:', result);
    if (result !== 'accepted') process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => { console.error('Vendor approval email worker failed.'); process.exitCode = 1; });
}

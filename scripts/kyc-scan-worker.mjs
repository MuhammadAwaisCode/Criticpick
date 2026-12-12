// One-shot KYC worker. Server-side Windows production scans require approval.
// Never run in a browser or Vercel function.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { win32 } from 'node:path';
import { pathToFileURL } from 'node:url';
import {scan,scannerEnv} from '../src/lib/document-antivirus.mjs';
export {classifyScan} from '../src/lib/document-antivirus.mjs';
import { scanWithDefender } from './kyc-defender-scanner.mjs';

const MAX = 5 * 1024 * 1024;
const PRODUCTION_REF = 'tyalwttsquvgccpxqkeo';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const uuidPattern = new RegExp(`^${UUID}$`);

const extensions = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png'
};

export function checkConfig(env) {
  const mode = env.KYC_RUN_MODE || 'staging';

  if (!['staging', 'production'].includes(mode)) {
    throw new Error('Invalid execution mode.');
  }

  const production = mode === 'production';

  const project = production
    ? PRODUCTION_REF
    : env.KYC_STAGING_PROJECT_REF;

  if (
    !/^[a-z0-9]{20}$/.test(project || '') ||
    (!production && project === PRODUCTION_REF)
  ) {
    throw new Error('Separate staging project required.');
  }

  const origin = `https://${project}.supabase.co`;
  const engine = env.KYC_SCAN_ENGINE || 'clamav';

  if (!['clamav', 'defender'].includes(engine)) {
    throw new Error('Unsupported scanner engine.');
  }

  const scanner = engine === 'defender'
    ? env.KYC_DEFENDER_PATH
    : env.KYC_CLAMSCAN_PATH;

  const requestId = env.KYC_PRODUCTION_REQUEST_ID;

  if (production) {
    if (!uuidPattern.test(requestId || '')) {
      throw new Error('Production request ID required.');
    }

    if (engine !== 'defender') {
      throw new Error('Production requires Defender.');
    }

    if (env.KYC_PRODUCTION_SCAN_APPROVED !== 'true') {
      throw new Error('Production scanner approval required.');
    }

    if (
      !scanner ||
      !win32.isAbsolute(scanner) ||
      win32.basename(scanner).toLowerCase() !== 'mpcmdrun.exe'
    ) {
      throw new Error('Invalid Defender executable path.');
    }
  }

  if (
    env.KYC_SUPABASE_URL !== origin ||
    !env.KYC_SERVICE_ROLE_KEY ||
    !scanner
  ) {
    throw new Error('Matching URL, service-role key and scanner required.');
  }

  return {
    origin,
    key: env.KYC_SERVICE_ROLE_KEY,
    scanner,
    ...(engine === 'defender' ? { engine } : {}),
    ...(production ? { production, requestId } : {})
  };
}

function assertProductionScanner(scanner) {
  if (
    process.platform !== 'win32' ||
    !process.env.SystemRoot
  ) {
    throw new Error('Windows scanner required.');
  }

  const powershell = win32.join(
    process.env.SystemRoot,
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  );

  const command = `
    $ErrorActionPreference = 'Stop'
    $s = Get-MpComputerStatus
    $p = Get-MpPreference
    $sig = Get-AuthenticodeSignature -LiteralPath $env:KYC_CHECK_SCANNER
    $age = ((Get-Date) - $s.AntivirusSignatureLastUpdated).TotalHours

    if ($s.AMRunningMode -ne 'Normal' -or !$s.AMServiceEnabled -or
        !$s.AntivirusEnabled -or !$s.RealTimeProtectionEnabled -or
        $s.DefenderSignaturesOutOfDate -ne $false -or
        $age -lt 0 -or $age -gt 48 -or
        $p.SubmitSamplesConsent -ne 2 -or
        $sig.Status -ne 'Valid' -or
        $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') {
      exit 1
    }

    Write-Output 'READY'
  `;

  const result = spawnSync(
    powershell,
    ['-NoProfile', '-NonInteractive', '-Command', command],
    {
      shell: false,
      windowsHide: true,
      timeout: 30000,
      maxBuffer: 65536,
      encoding: 'utf8',
      env: {
        ...scannerEnv(),
        KYC_CHECK_SCANNER: scanner
      }
    }
  );

  if (
    result.error ||
    result.status !== 0 ||
    result.stdout?.trim() !== 'READY' ||
    result.stderr?.trim()
  ) {
    throw new Error('Production Defender readiness check failed.');
  }
}

export function validJob(d) {
  return !!d &&
    typeof d.id === 'string' &&
    uuidPattern.test(d.id) &&
    Object.hasOwn(extensions, d.mime_type) &&
    Number.isInteger(d.file_size) &&
    d.file_size >= 1 &&
    d.file_size <= MAX &&
    typeof d.file_sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(d.file_sha256) &&
    typeof d.storage_path === 'string' &&
    new RegExp(
      `^${UUID}/${UUID}/${d.id}\\.${extensions[d.mime_type]}$`
    ).test(d.storage_path);
}

export function validSignature(bytes, mime) {
  if (mime === 'application/pdf') {
    return /^%PDF-[12]\.\d/.test(
      bytes.subarray(0, 8).toString('ascii')
    );
  }

  if (mime === 'image/jpeg') {
    return bytes.length > 4 &&
      bytes.subarray(0, 3).equals(
        Buffer.from([255, 216, 255])
      );
  }

  if (mime === 'image/png') {
    return bytes.length > 8 &&
      bytes.subarray(0, 8).equals(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
      );
  }

  return false;
}

export async function inspect(job, bytes, scanFn, decodeImage) {
  const hash = createHash('sha256')
    .update(bytes)
    .digest('hex');

  const size = bytes.length;

  if (
    size !== job.file_size ||
    hash !== job.file_sha256 ||
    !validSignature(bytes, job.mime_type)
  ) {
    return {
      status: 'error',
      retryable: false,
      hash,
      size
    };
  }

  // Scan before decoding; PDF header validation is not PDF sanitization.
  const result = await scanFn(bytes);

  if (result !== 'clean') {
    return {
      status: result === 'infected' ? 'infected' : 'error',
      retryable: result !== 'infected',
      hash,
      size
    };
  }

  if (job.mime_type !== 'application/pdf') {
    try {
      if (!await decodeImage(bytes, job.mime_type)) {
        return { status: 'error', hash, size };
      }
    } catch {
      return { status: 'error', hash, size };
    }
  }

  return { status: 'clean', hash, size };
}

async function boundedBody(response) {
  const reader = response.body?.getReader();

  if (!reader) {
    throw new Error('Empty response');
  }

  const chunks = [];
  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      size += value.length;

      if (size > MAX) {
        throw new Error('Oversize document');
      }

      chunks.push(Buffer.from(value));
    }

    return Buffer.concat(chunks, size);
  } finally {
    for (const chunk of chunks) {
      chunk.fill(0);
    }

    await reader.cancel().catch(() => {});
  }
}

async function main() {
  const config = checkConfig(process.env);

  if (config.production) {
    assertProductionScanner(config.scanner);
  }

  const sharp = (await import('sharp')).default;

  const headers = {
    apikey: config.key,
    Authorization: `Bearer ${config.key}`
  };

  async function rpc(name, args) {
    const res = await fetch(
      `${config.origin}/rest/v1/rpc/${name}`,
      {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(20000),
        redirect: 'error'
      }
    );

    if (!res.ok) {
      throw new Error(`RPC failed (${res.status})`);
    }

    return res.json();
  }

  const jobs = config.production
    ? await rpc('cp_kyc_scan_queue_for_request', {
        p_request_id: config.requestId
      })
    : await rpc('cp_kyc_scan_queue', {});

  if (
    !Array.isArray(jobs) ||
    jobs.length > 5 ||
    jobs.some(d => !validJob(d)) ||
    new Set(jobs.map(d => d.id)).size !== jobs.length
  ) {
    throw new Error('Invalid worker queue response.');
  }

  if (
    config.production &&
    jobs.some(
      d => d.storage_path.split('/')[1] !== config.requestId
    )
  ) {
    throw new Error('Production application scope mismatch.');
  }

  let processed = 0;
  let errors = 0;

  for (const job of jobs) {
    try {
      const path = job.storage_path
        .split('/')
        .map(encodeURIComponent)
        .join('/');

      const response = await fetch(
        `${config.origin}/storage/v1/object/authenticated/vendor-docs/${path}`,
        {
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(30000)
        }
      );

      if (!response.ok) {
        throw new Error('Download failed');
      }

      const bytes = await boundedBody(response);
      let result;

      try {
        result = await inspect(
          job,
          bytes,

          b => config.engine === 'defender'
            ? scanWithDefender(
                config.scanner,
                b,
                extensions[job.mime_type]
              )
            : scan(config.scanner, b),

          async (b, mime) => {
            const img = sharp(b, {
              limitInputPixels: 20000000,
              failOn: 'error'
            });

            const meta = await img.metadata();

            if (
              meta.format !== (
                mime === 'image/jpeg' ? 'jpeg' : 'png'
              ) ||
              (meta.pages ?? 1) !== 1
            ) {
              return false;
            }

            await img
              .resize(32, 32, { fit: 'inside' })
              .raw()
              .toBuffer();

            return true;
          }
        );
      } finally {
        bytes.fill(0);
      }

      // Unconfirmed scanner results stay pending.
      if (result.status === 'error' && result.retryable) {
        errors++;
        continue;
      }

      const recorded = await rpc('cp_kyc_record_scan', {
        p_id: job.id,
        p_status: result.status,
        p_sha: result.hash,
        p_size: result.size
      });

      if (recorded === true) {
        processed++;
      } else {
        errors++;
      }
    } catch {
      errors++;
    }
  }

  console.log(
    `KYC scan batch: ${processed} recorded, ${errors} unresolved, ${jobs.length} queued. No document contents logged.`
  );

  if (errors) process.exitCode = 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch(() => {
    console.error(
      'KYC worker stopped; verify configuration, authorization, credentials and scanner readiness.'
    );

    process.exitCode = 1;
  });
}
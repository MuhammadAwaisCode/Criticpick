// Windows Defender adapter for synthetic/staging tests only.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, win32 } from 'node:path';

const exec = promisify(execFile);
const extensions = new Set(['pdf', 'jpg', 'png', 'txt']);

const sha256 = bytes =>
  createHash('sha256').update(bytes).digest('hex');

export function classifyDefenderScan(code, stdout, stderr, file) {
  if (
    code !== 0 ||
    typeof stdout !== 'string' ||
    typeof stderr !== 'string' ||
    stderr.trim()
  ) return 'error';

  const lines = stdout
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean);

  const expected = [
    'Scan starting...',
    'Scan finished.',
    `Scanning ${file} found no threats.`
  ];

  return lines.length === expected.length &&
    expected.every((line, i) => line === lines[i])
    ? 'clean'
    : 'error';
}

export async function scanWithDefender(scanner, bytes, extension) {
  if (
    process.platform !== 'win32' ||
    typeof scanner !== 'string' ||
    !win32.isAbsolute(scanner) ||
    win32.basename(scanner).toLowerCase() !== 'mpcmdrun.exe' ||
    !Buffer.isBuffer(bytes) ||
    bytes.length < 1 ||
    bytes.length > 5 * 1024 * 1024 ||
    !extensions.has(extension)
  ) return 'error';

  let dir;
  let result = 'error';
  let stored;

  try {
    const hash = sha256(bytes);

    dir = await mkdtemp(
      join(tmpdir(), 'criticpick-kyc-')
    );

    const file = join(dir, `document.${extension}`);

    await writeFile(file, bytes, { flag: 'wx' });

    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        [
          'PATH',
          'SYSTEMROOT',
          'WINDIR',
          'TEMP',
          'TMP',
          'USERPROFILE',
          'APPDATA',
          'LOCALAPPDATA',
          'PROGRAMDATA',
          'PROGRAMFILES',
          'PROGRAMFILES(X86)'
        ].includes(key.toUpperCase())
      )
    );

    const { stdout, stderr } = await exec(
      scanner,
      [
        '-Scan',
        '-ScanType',
        '3',
        '-File',
        file,
        '-DisableRemediation'
      ],
      {
        shell: false,
        windowsHide: true,
        timeout: 120000,
        maxBuffer: 65536,
        env
      }
    );

    if (
      classifyDefenderScan(0, stdout, stderr, file) === 'clean'
    ) {
      stored = await readFile(file);

      if (
        stored.length === bytes.length &&
        sha256(stored) === hash
      ) {
        result = 'clean';
      }
    }
  } catch {
    // Scanner errors and quarantined files remain unresolved.
  } finally {
    stored?.fill(0);

    if (dir) {
      try {
        await rm(dir, {
          recursive: true,
          force: true
        });
      } catch {
        result = 'error';
      }
    }
  }

  return result;
}
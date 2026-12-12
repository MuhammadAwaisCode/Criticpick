import {spawn} from 'node:child_process';

export function scannerEnv() {
  const allowed = new Set([
    'PATH',
    'SYSTEMROOT',
    'WINDIR',
    'TEMP',
    'TMP',
    'TMPDIR',
    'HOME',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'PROGRAMDATA',
    'PROGRAMFILES',
    'PROGRAMFILES(X86)'
  ]);

  return Object.fromEntries(
    Object.entries(process.env).filter(([k]) =>
      allowed.has(k.toUpperCase())
    )
  );
}

export function classifyScan(code, output) {
  if (code === 1) return 'infected';

  return code === 0 &&
    /Scanned files:\s*1\b/.test(output) &&
    /Infected files:\s*0\b/.test(output) &&
    !/ERROR|WARNING/i.test(output)
    ? 'clean'
    : 'error';
}

export function scan(scanner, bytes) {
  return new Promise(resolve => {
    let output = '';
    let done = false;

    const child = spawn(
      scanner,
      [
        '--fail-if-cvd-older-than=2',
        '--alert-exceeds-max=yes',
        '--alert-encrypted=yes',
        '--max-filesize=10M',
        '--max-scansize=50M',
        '--max-scantime=60000',
        '-'
      ],
      {
        shell: false,
        windowsHide: true,
        env: scannerEnv(),
        stdio: ['pipe', 'pipe', 'pipe']
      }
    );

    const finish = result => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(result);
      }
    };

    const timer = setTimeout(() => {
      child.kill();
      finish('error');
    }, 120000);

    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', chunk => {
        output += chunk.toString();

        if (output.length > 65536) {
          child.kill();
          finish('error');
        }
      });

      stream.on('error', () => {
        child.kill();
        finish('error');
      });
    }

    child.on('error', () => finish('error'));

    child.on('close', code =>
      finish(classifyScan(code, output))
    );

    child.stdin.on('error', () => {
      child.kill();
      finish('error');
    });

    child.stdin.end(bytes);
  });
}


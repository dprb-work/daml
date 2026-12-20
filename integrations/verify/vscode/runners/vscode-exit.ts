import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';

const STDERR_TAIL_CHARACTERS = 65_536;

// Forward stderr unchanged and retain Chromium FATAL lines for the failure summary.
export function untrustedVscodeExit(child: ChildProcessByStdio<null, null, Readable>): Promise<number> {
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    process.stderr.write(chunk);
    stderr = (stderr + chunk).slice(-STDERR_TAIL_CHARACTERS);
  });
  return new Promise((resolveExit, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) return resolveExit(0);
      const fatal = stderr.split('\n').filter(line => line.includes(':FATAL:'));
      reject(new Error([`Untrusted VS Code extension host exited with ${code ?? signal}`, ...fatal].join('\n')));
    });
  });
}

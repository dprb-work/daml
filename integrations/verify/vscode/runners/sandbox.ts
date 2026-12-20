import * as fs from 'node:fs/promises';
import { dirname, join } from 'node:path';

type SandboxHost = {
  env?: NodeJS.ProcessEnv;
  platform?: string;
  readFile?: (path: string, encoding: 'utf8') => Promise<string>;
  stat?: (path: string) => Promise<{ uid: number; mode: number }>;
};

export async function vscodeSandboxArgs(executable: string, {
  env = process.env, platform = process.platform, readFile = fs.readFile, stat = fs.stat,
}: SandboxHost = {}) {
  if (env.DAML_VSCODE_NO_SANDBOX === '1') return ['--no-sandbox'];
  if (platform !== 'linux') return [];
  let restriction;
  try {
    restriction = await readFile('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  if (restriction.trim() !== '1') return [];
  try {
    const helper = await stat(join(dirname(executable), 'chrome-sandbox'));
    if (helper.uid === 0 && (helper.mode & 0o4000) !== 0) return [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return ['--no-sandbox'];
}

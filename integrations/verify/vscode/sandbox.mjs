import * as fs from 'node:fs/promises';
import { dirname, join } from 'node:path';

export async function vscodeSandboxArgs(executable, {
  env = process.env, platform = process.platform, readFile = fs.readFile, stat = fs.stat,
} = {}) {
  if (env.DAML_VSCODE_NO_SANDBOX === '1') return ['--no-sandbox'];
  if (platform !== 'linux') return [];
  let restriction;
  try {
    restriction = await readFile('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  if (restriction.trim() !== '1') return [];
  try {
    const helper = await stat(join(dirname(executable), 'chrome-sandbox'));
    if (helper.uid === 0 && (helper.mode & 0o4000) !== 0) return [];
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return ['--no-sandbox'];
}

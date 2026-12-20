import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { commonJsScratch, proxyScript } from './commonjs.js';
import { driver, suites } from './paths.js';
import type { ProxyEvent } from '../lsp-frames.js';
import { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath, runTests } from '@vscode/test-electron';
import { vscodeSandboxArgs } from './sandbox.js';
const vsix = process.env.DAML_VSIX_PATH;
const lsp = process.env.DAML_LSP_PATH;
assert.ok(vsix && isAbsolute(vsix) && lsp && isAbsolute(lsp), 'Set absolute DAML_VSIX_PATH and DAML_LSP_PATH');
const supported = ['configuration-completion', 'stale-context'];
const selected = process.env.DAML_ROOT_CONSUMER_CASE;
assert.ok(!selected || supported.includes(selected));
const scratch = await commonJsScratch('daml-root-consumer-');
const executable = process.env.DAML_VSCODE_EXECUTABLE ?? await downloadAndUnzipVSCode('1.105.1');
const extensions = join(scratch, 'extensions');
const owned: Array<{ status: string; original: string; replacement: string }> = [];
async function records(file: string): Promise<ProxyEvent[]> {
  return (await readFile(file, 'utf8')).split('\n').slice(0, -1).filter(Boolean).map(line => JSON.parse(line));
}
try {
  const noSandbox = await vscodeSandboxArgs(executable);
  await mkdir(extensions);
  const cli = resolveCliArgsFromVSCodeExecutablePath(executable, { reuseMachineInstall: true });
  const install = spawnSync(cli[0], [...cli.slice(1), '--user-data-dir', join(scratch, 'installer'), '--extensions-dir', extensions,
    '--install-extension', vsix, '--force', ...noSandbox], { encoding: 'utf8', env: process.env });
  assert.equal(install.status, 0, install.stderr);
  for (const scenario of selected ? [selected] : supported) {
    const root = join(scratch, scenario);
    const workspace = join(root, 'workspace');
    const user = join(root, 'user');
    const status = join(root, 'wire.jsonl');
    const control = join(root, 'control');
    const original = join(root, 'original.js');
    const replacement = join(root, 'replacement.js');
    await mkdir(join(workspace, 'bundle'), { recursive: true });
    await mkdir(join(user, 'User'), { recursive: true });
    await writeFile(status, '');
    await writeFile(control, '');
    await writeFile(join(workspace, 'bundle', 'daml.bundle'), '{}\n');
    await writeFile(join(workspace, 'bundle', 'Config.daml'), 'closed !Object { endpoint: !String }\n');
    await writeFile(join(workspace, 'probe.daml'), '{ endpoint: "ok" }\n');
    const launch = (mode: 'held-context' | 'plain') => proxyScript('root-consumer-proxy.js', 'DAML_ROOT_PROXY_MODE', mode);
    await writeFile(original, launch(scenario === 'stale-context' ? 'held-context' : 'plain'));
    await writeFile(replacement, launch('plain'));
    await chmod(original, 0o755);
    await chmod(replacement, 0o755);
    owned.push({ status, original, replacement });
    await writeFile(join(user, 'User', 'settings.json'), JSON.stringify({ 'definitivelyAssertedDaml.serverPath': original, 'security.workspace.trust.enabled': true }));
    try {
      await runTests({ vscodeExecutablePath: executable, extensionDevelopmentPath: driver,
        extensionTestsPath: join(suites, 'root-consumer.test.js'),
        extensionTestsEnv: { ...process.env, DAML_ROOT_CONSUMER_CASE: scenario, DAML_LSP_STATUS_FILE: status,
          DAML_ROOT_CONTROL: control, DAML_ROOT_ORIGINAL: original, DAML_ROOT_REPLACEMENT: replacement,
          DAML_ROOT_RELEASE_BEACON: `DAML held-context reader barrier ${scenario}` },
        launchArgs: [workspace, '--user-data-dir', user, '--extensions-dir', extensions, '--disable-workspace-trust', ...noSandbox],
      });
    } catch (error) { console.error(JSON.stringify({ event: 'root-consumer-failure', scenario, protocol: await records(status) }, null, 2)); throw error; }
  }
} finally {
  try {
    for (const entry of owned) for (const event of await records(entry.status)) {
      const pid = event.pid!;
      if (!['wrapper-start', 'child-spawn'].includes(event.event) || !Number.isSafeInteger(pid) || pid < 2) continue;
      let command;
      try { command = await readFile(`/proc/${pid}/cmdline`, 'utf8'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
      const matches = event.event === 'child-spawn' ? command.includes(lsp) : command.includes(entry.original) || command.includes(entry.replacement);
      if (!matches) continue;
      try { process.kill(pid, 'SIGKILL'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
    }
  } finally { await rm(scratch, { recursive: true, force: true }); }
}

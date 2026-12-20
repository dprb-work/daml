import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { driver, suites } from './paths.js';
import { downloadAndUnzipVSCode, runTests } from '@vscode/test-electron';
import { vscodeSandboxArgs } from './sandbox.js';

const scratch = await mkdtemp(join(tmpdir(), 'daml-dependency-lifecycle-'));
try {
  const executable = await downloadAndUnzipVSCode('1.105.1');
  await runTests({
    vscodeExecutablePath: executable,
    extensionDevelopmentPath: driver,
    extensionTestsPath: join(suites, 'dependency-host.test.js'),
    launchArgs: [
      '--user-data-dir', join(scratch, 'user'), '--extensions-dir', join(scratch, 'extensions'),
      '--disable-workspace-trust',
      ...await vscodeSandboxArgs(executable),
    ],
  });
} finally {
  await rm(scratch, { recursive: true, force: true });
}

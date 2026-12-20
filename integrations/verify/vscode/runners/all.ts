import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { suites } from './paths.js';

execFileSync(process.execPath, ['--test', join(suites, 'sandbox.test.js')], { stdio: 'inherit' });
// The aggregate already compiled the project. Run each package script without
// repeating the pretest build that prepares a standalone invocation.
for (const script of [
  'test:client-lifecycle', 'test:client-dependencies', 'test:client-writer', 'test:client-consumers',
  'test:vscode:lifecycle', 'test:vscode:root-consumers', 'test:vscode:adversarial', 'test:vscode:semantic',
]) {
  execFileSync(process.execPath, ['--run', script], { stdio: 'inherit' });
}

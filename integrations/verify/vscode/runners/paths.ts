import { join } from 'node:path';

// The runners execute from integrations/verify/dist/vscode/runners.
export const support = join(import.meta.dirname, '..');
export const driver = join(support, 'driver');
export const suites = join(support, '../tests/vscode');
export const repo = join(support, '../../../..');
export const extension = join(repo, 'integrations/vscode');

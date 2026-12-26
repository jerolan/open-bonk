import { execFileSync } from 'node:child_process';

/** The commit this was built from. `+changes` means files differ from it. For Node only. */
export function buildName(): string {
  try {
    const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return git('rev-parse', '--short=12', 'HEAD') + (git('status', '--porcelain') ? '+changes' : '');
  } catch {
    return 'unknown';
  }
}

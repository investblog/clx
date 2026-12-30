#!/usr/bin/env node
// The last step of `pnpm run deploy`: wrangler deploys clx.cx, and IndexNow hears which pages changed
// (scripts/indexnow.mjs). Arguments go to wrangler; with any (`--dry-run`, `--env …`) it may not be the
// deploy of clx.cx, so IndexNow stays out.
import { spawnSync } from 'node:child_process';
import { plan, submit } from './indexnow.mjs';

const args = process.argv.slice(2);
if (!args.length) await plan('main');
const { status } = spawnSync(process.execPath, ['scripts/wrangler.mjs', 'deploy', ...args], { stdio: 'inherit' });
if (status === 0 && !args.length) await submit('main');
process.exitCode = status ?? 1;

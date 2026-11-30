#!/usr/bin/env node
// Local development helper (P0 step 10). Works the same on Windows, macOS and
// Linux: everything is plain Node, no bash.
//
//   pnpm dev:setup   first run: env file, Docker services, build, migrations, demo data
//   pnpm dev         API, worker, admin app and portal with live reload
//   pnpm dev:up      start the Docker services only
//   pnpm dev:down    stop them (data is kept)
//   pnpm dev:reset   delete the local data and run setup again
//   pnpm test:local  every test against the local services
//   pnpm dev:status  what is running, and where
//
// Set DEV_USE_OWN_SERVICES=true in .env.dev to skip Docker and use a
// PostgreSQL and Redis you run yourself.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const envFile = join(root, '.env.dev');
const envExample = join(root, '.env.dev.example');
const composeFile = join(root, 'infra', 'docker', 'compose.dev.yml');
const isWindows = process.platform === 'win32';

const say = (msg) => console.log(`\n\x1b[36m▸ ${msg}\x1b[0m`);
const warn = (msg) => console.warn(`\x1b[33m! ${msg}\x1b[0m`);
const fail = (msg) => {
  console.error(`\x1b[31m✗ ${msg}\x1b[0m`);
  process.exit(1);
};

// Windows needs a shell to find pnpm.cmd and docker; quote arguments with spaces for it.
const quote = (a) => (isWindows && /\s/.test(a) ? `"${a}"` : a);

/** Runs a command, streaming its output. Returns the exit code. */
function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args.map(quote), {
    cwd: root,
    stdio: 'inherit',
    shell: isWindows,
    env: process.env,
    ...opts,
  });
  if (res.error) return 1;
  return res.status ?? 1;
}

function must(cmd, args, what) {
  if (run(cmd, args) !== 0) fail(`${what} failed (see the output above)`);
}

/** Loads .env.dev into this process, so every command started here sees it. */
function loadEnv() {
  if (!existsSync(envFile)) {
    if (!existsSync(envExample)) fail('.env.dev.example is missing');
    copyFileSync(envExample, envFile);
    say('Created .env.dev from .env.dev.example (edit it if a port is taken)');
  }
  process.loadEnvFile(envFile);
}

const compose = (...args) => ['compose', '-f', composeFile, '--env-file', envFile, ...args];

function checkDocker() {
  const res = spawnSync('docker', ['compose', 'version'], { stdio: 'ignore', shell: isWindows });
  if (res.status !== 0) {
    fail(
      'Docker is not running or "docker compose" is missing. Start Docker Desktop (or the Docker service) and try again.',
    );
  }
}

/** DEV_USE_OWN_SERVICES=true in .env.dev: use your own PostgreSQL and Redis instead of Docker. */
const ownServices = () => process.env.DEV_USE_OWN_SERVICES === 'true';

function up() {
  if (ownServices()) {
    warn('DEV_USE_OWN_SERVICES=true: not starting Docker; using DATABASE_URL and REDIS_URL from .env.dev');
    return;
  }
  checkDocker();
  say('Starting PostgreSQL, Redis and Mailpit');
  must('docker', compose('up', '-d', '--wait', 'postgres', 'redis', 'mailpit'), 'Starting the Docker services');
  say('Starting MinIO (optional: nothing uses file storage yet)');
  if (run('docker', compose('--profile', 'storage', 'up', '-d', 'minio')) !== 0) {
    warn('MinIO did not start. That is fine for now; file storage arrives in a later phase.');
  }
}

function setup() {
  loadEnv();
  up();
  say('Building the shared packages and the API (generates the Prisma client)');
  must('pnpm', ['turbo', 'run', 'build', '--filter=@pharmaplex/api...'], 'The build');
  say('Applying database migrations');
  must('pnpm', ['--filter', '@pharmaplex/db', 'exec', 'prisma', 'migrate', 'deploy'], 'Migrations');
  say('Loading the demo pharmacy');
  must('node', ['apps/api/dist/seed/run-seed.js'], 'The demo data');
  status();
  say('Ready. Run: pnpm dev');
}

function status() {
  const e = process.env;
  console.log(`
  Admin app (back office, till)  http://localhost:5173
  Storefront (portal)            http://localhost:5174
  API                            http://localhost:${e.PORT ?? 3000}/api/v1/meta
  API health                     http://localhost:${e.PORT ?? 3000}/health/ready
  Worker health                  http://localhost:${e.WORKER_PORT ?? 3001}/health/ready
  Mail catcher                   http://localhost:${e.DEV_MAIL_UI_PORT ?? 8025}
  MinIO console (if started)     http://localhost:${e.DEV_MINIO_CONSOLE_PORT ?? 9001}
  PostgreSQL                     localhost:${e.DEV_DB_PORT ?? 5433}  (user ${e.DEV_DB_USER ?? 'pharmaplex'})
  Redis                          localhost:${e.DEV_REDIS_PORT ?? 6380}

  Sign in: organisation demo-pharmacy, owner@demo.pharmaplex.ng, password ${e.DEMO_PASSWORD ?? 'Demo@2026!'}`);
}

const command = process.argv[2];
switch (command) {
  case 'setup':
    setup();
    break;
  case 'up':
    loadEnv();
    up();
    status();
    break;
  case 'down':
    loadEnv();
    checkDocker();
    must('docker', compose('--profile', 'storage', 'down'), 'Stopping the Docker services');
    break;
  case 'reset':
    loadEnv();
    checkDocker();
    say('Deleting the local database, Redis and MinIO data');
    must('docker', compose('--profile', 'storage', 'down', '-v'), 'Removing the Docker services');
    setup();
    break;
  case 'dev':
    loadEnv();
    process.exit(
      run('pnpm', [
        'turbo',
        'run',
        'dev',
        '--filter=@pharmaplex/api',
        '--filter=@pharmaplex/worker',
        '--filter=@pharmaplex/web',
        '--filter=@pharmaplex/portal',
        '--ui=stream',
      ]),
    );
    break;
  case 'test':
    loadEnv();
    process.exit(run('pnpm', ['turbo', 'run', 'test', '--concurrency=1']));
    break;
  case 'status':
    loadEnv();
    checkDocker();
    run('docker', compose('--profile', 'storage', 'ps'));
    status();
    break;
  default:
    fail(`Unknown command "${command ?? ''}". Use setup, dev, up, down, reset, test or status.`);
}

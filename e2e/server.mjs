// Starts the Lekhak API (serving the built web app) for the Playwright tests (TASKS 10.1).
// A fresh data folder each run, no voice models, no Sarvam key (typed input only: no paid calls).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const api = join(import.meta.dirname, '..', 'apps', 'api');
const python = [join(api, '.venv', 'Scripts', 'python.exe'), join(api, '.venv', 'bin', 'python')].find(existsSync);
if (!python) throw new Error('No Python environment in apps/api/.venv: run `npm run setup` first.');
if (!existsSync(join(import.meta.dirname, '..', 'apps', 'web', 'dist', 'index.html'))) {
  throw new Error('No built web app: run `npm run build -w @lekhak/web` first.');
}

const port = process.env.E2E_PORT ?? '8799';
const child = spawn(python, ['-m', 'uvicorn', 'lekhak_api.main:app', '--host', '127.0.0.1', '--port', port], {
  cwd: api,
  stdio: 'inherit',
  env: {
    ...process.env,
    DATA_DIR: mkdtempSync(join(tmpdir(), 'lekhak-e2e-')),
    ML_MODELS: '',
    SARVAM_API_KEY: '',
    AUTO_SUBMIT_SECONDS: '0',
    RETENTION_SECONDS: '0',
  },
});
const stop = () => child.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('exit', stop);
child.on('exit', (code) => process.exit(code ?? 0));

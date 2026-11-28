import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildServer } from './app';
import { loadConfig } from './config';
import { openDatabase } from './db';
import { createSarvam } from './sarvam';
import { Store } from './store';

try {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch {
  // No .env file: settings come from the environment and defaults.
}

const config = loadConfig();
const store = new Store(openDatabase(join(config.dataDir, 'lekhak.db')));
const sarvam = createSarvam({
  apiKey: config.sarvamKey,
  llmModel: config.llmModel,
  ttsModel: config.ttsModel,
  ttsSpeaker: config.ttsSpeaker,
  dictationMode: config.dictationMode,
});

const app = buildServer({ config, store, sarvam, logger: true });
await app.listen({ port: config.port, host: config.host });
if (!sarvam.configured) app.log.warn('SARVAM_API_KEY is not set: speech and AI features are off; typing still works.');
if (config.webDist) app.log.info(`Serving the web app from ${config.webDist}`);

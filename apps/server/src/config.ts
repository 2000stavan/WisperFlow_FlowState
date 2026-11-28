import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Config {
  dataDir: string;
  port: number;
  host: string;
  /** 32-byte key that encrypts answers and audio at rest. */
  secretKey: Buffer;
  sarvamKey: string | undefined;
  llmModel: string;
  ttsModel: string;
  ttsSpeaker: string;
  dictationMode: string;
  /** Built web app to serve in production, if present. */
  webDist: string | null;
  secureCookies: boolean;
}

/**
 * Everything comes from the environment (apps/server/.env), with safe defaults.
 * The encryption key is APP_SECRET if set, otherwise generated once and kept in data/secret.key.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const serverRoot = fileURLToPath(new URL('..', import.meta.url));
  const dataDir = resolve(env.DATA_DIR ?? join(serverRoot, 'data'));
  mkdirSync(dataDir, { recursive: true });

  let secretKey: Buffer;
  if (env.APP_SECRET && /^[0-9a-f]{64}$/i.test(env.APP_SECRET)) {
    secretKey = Buffer.from(env.APP_SECRET, 'hex');
  } else {
    const file = join(dataDir, 'secret.key');
    if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
    secretKey = Buffer.from(readFileSync(file, 'utf8').trim(), 'hex');
  }

  const webDist = resolve(env.WEB_DIST ?? join(serverRoot, '../web/dist'));
  return {
    dataDir,
    port: Number(env.PORT ?? 8787),
    host: env.HOST ?? '127.0.0.1',
    secretKey,
    sarvamKey: env.SARVAM_API_KEY || undefined,
    llmModel: env.SARVAM_LLM_MODEL ?? 'sarvam-105b',
    ttsModel: env.SARVAM_TTS_MODEL ?? 'bulbul:v3',
    ttsSpeaker: env.SARVAM_TTS_SPEAKER ?? 'shubh',
    dictationMode: env.SARVAM_DICTATION_MODE ?? 'verbatim',
    webDist: existsSync(join(webDist, 'index.html')) ? webDist : null,
    secureCookies: env.SECURE_COOKIES === 'true',
  };
}

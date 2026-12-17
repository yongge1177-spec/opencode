import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Antigravity CLI (`agy`) di server. Dipasang otomatis di latar belakang saat server menyala
 * (instalasi resmi Google: skrip curl, hasilnya ~/.local/bin/agy). Kegagalan tidak mengganggu server.
 */
const AGY_BIN = path.join(os.homedir(), '.local', 'bin', 'agy');
const INSTALL_CMD = 'curl -fsSL https://antigravity.google/cli/install.sh | bash';

let installing = false;
let lastError = '';
let installLog = '';

export function agyPath(): string | null {
  return fs.existsSync(AGY_BIN) ? AGY_BIN : null;
}

function agyVersion(bin: string): Promise<string> {
  return new Promise((resolve) => {
    execFile(bin, ['--version'], { timeout: 10000 }, (err, stdout) => {
      resolve(err ? '' : String(stdout).trim().slice(0, 80));
    });
  });
}

/** Pasang `agy` kalau belum ada. Aman dipanggil berulang. */
export function ensureAgy(): Promise<void> {
  if (agyPath() || installing) return Promise.resolve();
  installing = true;
  lastError = '';
  installLog = '';
  return new Promise((resolve) => {
    const child = spawn('bash', ['-lc', INSTALL_CMD], { stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => child.kill('SIGKILL'), 240000);
    const keep = (d: Buffer) => {
      installLog = (installLog + d.toString()).slice(-1500);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (e) => {
      lastError = e.message;
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      installing = false;
      if (!agyPath()) lastError = lastError || `Instalasi berhenti dengan kode ${code}`;
      console.log(agyPath() ? '[antigravity] agy terpasang' : `[antigravity] gagal memasang: ${lastError}`);
      resolve();
    });
  });
}

export async function agyStatus(): Promise<{
  installed: boolean;
  installing: boolean;
  version: string;
  error: string;
  log: string;
}> {
  const bin = agyPath();
  return {
    installed: Boolean(bin),
    installing,
    version: bin ? await agyVersion(bin) : '',
    error: lastError,
    log: lastError ? installLog : '',
  };
}

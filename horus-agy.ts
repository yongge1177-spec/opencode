import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  generateWithAntigravityQuota,
  getAntigravityOAuthStatus,
  type AntigravityQuotaSummary,
} from './horus-antigravity-oauth.ts';

/**
 * Antigravity CLI (`agy`) di server. Dipasang otomatis di latar belakang saat server menyala
 * (instalasi resmi Google: skrip curl, hasilnya ~/.local/bin/agy). Kegagalan tidak mengganggu server.
 */
const AGY_BIN = path.join(os.homedir(), '.local', 'bin', 'agy');
const INSTALL_CMD = 'curl -fsSL https://antigravity.google/cli/install.sh | bash';

let installing = false;
let lastError = '';
let installLog = '';

let foundBin = '';

/** Lokasi yang mungkin dipakai installer (HOME di Railway bisa beda dari yang diduga). */
function agyCandidates(): string[] {
  const home = os.homedir();
  return [
    AGY_BIN,
    foundBin,
    path.join(process.env.HOME || home, '.local', 'bin', 'agy'),
    '/root/.local/bin/agy',
    '/app/.local/bin/agy',
    '/usr/local/bin/agy',
    '/usr/bin/agy',
    path.join(home, '.antigravity', 'bin', 'agy'),
    path.join(home, 'bin', 'agy'),
  ].filter(Boolean);
}

export function agyPath(): string | null {
  for (const c of agyCandidates()) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      /* lanjut */
    }
  }
  return null;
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
      installLog = (installLog + d.toString()).slice(-4000);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (e) => {
      lastError = e.message;
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      installing = false;
      // Installer menulis "installed successfully at <path>" — pakai path itu kalau ada.
      const m = installLog.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').match(/installed successfully at\s+(\S+)/i);
      if (m && fs.existsSync(m[1])) foundBin = m[1];
      if (!agyPath()) {
        const tail = installLog.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').replace(/\r/g, '').trim().split('\n').slice(-4).join(' | ');
        lastError = lastError || `Instalasi selesai (kode ${code}) tapi file agy tidak ditemukan. ${tail}`.slice(0, 400);
      }
      console.log(agyPath() ? '[antigravity] agy terpasang' : `[antigravity] gagal memasang: ${lastError}`);
      resolve();
    });
  });
}

export async function agyStatus(check = false): Promise<{
  installed: boolean;
  installing: boolean;
  version: string;
  error: string;
  log: string;
  signedIn: boolean | null;
  signInDetail: string;
  login: { status: string; url: string; error: string };
  oauthConnected: boolean;
  activeEmail: string | null;
  accountCount: number;
  quotaSummary: AntigravityQuotaSummary | null;
  availableModels: string[];
  source: 'opencode-antigravity-auth' | 'agy' | 'none';
}> {
  const oauth = await getAntigravityOAuthStatus(check).catch(() => null);
  const bin = agyPath();
  let signedIn: boolean | null = oauth?.connected ? true : cachedAuthed();
  let signInDetail = oauth?.connected ? `OAuth (${oauth.activeEmail || 'Google Antigravity'})` : '';
  if (!oauth?.connected && check && bin) {
    const r = await agyAuthed(false);
    signedIn = r.ok;
    signInDetail = r.detail;
  }
  return {
    installed: Boolean(oauth?.connected || bin),
    installing,
    version: bin ? await agyVersion(bin) : 'opencode-antigravity-auth',
    error: lastError,
    log: lastError ? installLog : '',
    signedIn,
    signInDetail,
    login: agyLoginState(),
    oauthConnected: Boolean(oauth?.connected),
    activeEmail: oauth?.activeEmail ?? null,
    accountCount: oauth?.accountCount ?? 0,
    quotaSummary: oauth?.quotaSummary ?? null,
    availableModels: oauth?.availableModels ?? [],
    source: oauth?.connected ? 'opencode-antigravity-auth' : bin ? 'agy' : 'none',
  };
}

// ───────────────────────── Login Google (alur yang sama dengan terminal `agy`) ─────────────────────────

const ANSI = /\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Z0-9]|[\x00-\x08\x0b\x0c\x0e-\x1f]/g;
const clean = (t: string) => t.replace(ANSI, '').replace(/\r/g, '');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface LoginSession {
  proc: ChildProcessWithoutNullStreams;
  out: string;
  url: string;
  status: 'starting' | 'waiting-code' | 'checking' | 'done' | 'error';
  error: string;
}
let login: LoginSession | null = null;
let authedCache: { ok: boolean; detail: string; at: number } | null = null;

function stopLogin(): void {
  if (login) {
    try {
      login.proc.kill('SIGKILL');
    } catch {
      /* sudah mati */
    }
    login = null;
  }
}

async function waitUntil(check: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await sleep(250);
  }
  return check();
}

/** Mulai login Google. Mengembalikan tautan yang harus dibuka pemilik, atau alreadySignedIn. */
export async function startAgyLogin(): Promise<{ url?: string; alreadySignedIn?: boolean; error?: string }> {
  const bin = agyPath();
  if (!bin) return { error: 'agy belum terpasang di server' };
  stopLogin();
  const proc = spawn('script', ['-qfc', `stty cols 400 rows 50 2>/dev/null; exec "${bin}"`, '/dev/null'], {
    cwd: os.tmpdir(),
    env: { ...process.env, TERM: 'xterm-256color', COLUMNS: '400', LINES: '50' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const session: LoginSession = { proc, out: '', url: '', status: 'starting', error: '' };
  login = session;
  const feed = (d: Buffer) => {
    session.out = (session.out + d.toString()).slice(-30000);
  };
  proc.stdout.on('data', feed);
  proc.stderr.on('data', feed);
  proc.on('error', (e) => {
    session.status = 'error';
    session.error = e.message;
  });
  setTimeout(() => {
    if (login === session && session.status !== 'done') stopLogin();
  }, 10 * 60 * 1000).unref();

  const sawMenu = await waitUntil(() => /Select login method|Continue with Google/i.test(clean(session.out)), 25000);
  if (!sawMenu) {
    const text = clean(session.out);
    stopLogin();
    if (text.length > 40 && !/not signed in/i.test(text)) return { alreadySignedIn: true };
    return { error: 'agy tidak menampilkan menu login. ' + text.slice(-200) };
  }
  proc.stdin.write('\r');
  const gotUrl = await waitUntil(() => /accounts\.google\.com\/o\/oauth2/.test(clean(session.out)), 25000);
  if (!gotUrl) {
    const tail = clean(session.out).slice(-300);
    stopLogin();
    return { error: 'Tautan login tidak muncul. ' + tail };
  }
  const text = clean(session.out);
  const from = text.indexOf('https://accounts.google.com');
  const chunk = text.slice(from).split(/If you aren|paste the authorization|\n\s*\n/i)[0];
  session.url = chunk.replace(/\s+/g, '');
  session.status = 'waiting-code';
  return { url: session.url };
}

/** Kirim kode otorisasi dari halaman Google, lalu cek apakah login berhasil. */
export async function submitAgyCode(code: string): Promise<{ ok: boolean; error?: string }> {
  const session = login;
  if (!session || session.status !== 'waiting-code') return { ok: false, error: 'Belum ada login yang berjalan. Mulai login dulu.' };
  const trimmed = code.trim();
  if (!trimmed || trimmed.length > 4000) return { ok: false, error: 'Kode kosong atau terlalu panjang.' };
  session.status = 'checking';
  const before = session.out.length;
  session.proc.stdin.write(trimmed + '\r');
  await sleep(9000);
  const fresh = clean(session.out.slice(before));
  stopLogin();
  const result = await agyAuthed(true);
  if (result.ok) return { ok: true };
  const hint = /invalid|failed|error|expired|denied/i.test(fresh) ? fresh.trim().slice(-200) : result.detail;
  return { ok: false, error: hint || 'Login belum berhasil.' };
}

export function cancelAgyLogin(): void {
  stopLogin();
}

/** Cek apakah login masih berlaku (satu panggilan model sangat kecil, hasilnya disimpan 5 menit). */
export async function agyAuthed(force = false): Promise<{ ok: boolean; detail: string }> {
  const bin = agyPath();
  if (!bin) return { ok: false, detail: 'agy belum terpasang' };
  if (!force && authedCache && Date.now() - authedCache.at < 5 * 60 * 1000) return authedCache;
  const result = await new Promise<{ ok: boolean; detail: string }>((resolve) => {
    execFile(
      bin,
      ['-p', 'Reply with the single word: ok', '--output-format', 'json', '--print-timeout', '60s'],
      { timeout: 90000, cwd: os.tmpdir(), maxBuffer: 2 * 1024 * 1024 },
      (_err, stdout, stderr) => {
        const parsed = parseAgyJson(String(stdout));
        if (parsed && parsed.status !== 'ERROR' && parsed.response) return resolve({ ok: true, detail: '' });
        resolve({ ok: false, detail: String(parsed?.error || stderr || 'belum login').trim().slice(0, 200) });
      },
    );
  });
  authedCache = { ...result, at: Date.now() };
  return result;
}

export function agyLoginState(): { status: string; url: string; error: string } {
  return login ? { status: login.status, url: login.url, error: login.error } : { status: 'idle', url: '', error: '' };
}

export function cachedAuthed(): boolean | null {
  return authedCache ? authedCache.ok : null;
}

// ───────────────────────── Menjalankan agy sebagai "model" untuk OpenCode ─────────────────────────

interface AgyJson {
  status?: string;
  response?: string;
  error?: string;
}

function parseAgyJson(text: string): AgyJson | null {
  const i = text.indexOf('{');
  const j = text.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try {
    return JSON.parse(text.slice(i, j + 1)) as AgyJson;
  } catch {
    return null;
  }
}

let running = 0;

export function runAgy(prompt: string, cwd: string, signal?: AbortSignal): Promise<string> {
  const bin = agyPath();
  if (!bin) return Promise.reject(new Error('agy belum terpasang di server'));
  if (running >= 2) return Promise.reject(new Error('Antigravity sedang mengerjakan 2 tugas. Coba lagi sebentar.'));
  running += 1;
  return new Promise((resolve, reject) => {
    const child = spawn(
      bin,
      ['-p', prompt.slice(0, 100000), '--output-format', 'json', '--mode', 'accept-edits', '--print-timeout', '900s'],
      { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => {
      out = (out + d.toString()).slice(-400000);
    });
    child.stderr.on('data', (d: Buffer) => {
      err = (err + d.toString()).slice(-4000);
    });
    const abort = () => child.kill('SIGKILL');
    signal?.addEventListener('abort', abort, { once: true });
    child.on('error', (e) => {
      running -= 1;
      reject(e);
    });
    child.on('close', () => {
      running -= 1;
      signal?.removeEventListener('abort', abort);
      const parsed = parseAgyJson(out);
      if (parsed && parsed.status !== 'ERROR') return resolve(String(parsed.response ?? '').trim() || '(Antigravity tidak memberi jawaban)');
      const reason = String(parsed?.error || err || out || 'gagal').trim().slice(0, 300);
      if (/authentication|sign/i.test(reason)) authedCache = { ok: false, detail: reason, at: Date.now() };
      reject(new Error(/authentication/i.test(reason) ? 'Antigravity belum login. Buka Providers lalu login dengan Google.' : reason));
    });
  });
}

/** Nilai tetap saja: OpenCode butuh kunci, tapi penjaganya adalah pemeriksaan "hanya dari dalam server" di bawah. */
export const AGY_SHIM_KEY = 'agy-local';

export function agyProviderConfig(port: number): string {
  return JSON.stringify({
    provider: {
      antigravity: {
        npm: '@ai-sdk/openai-compatible',
        name: 'Antigravity',
        options: { baseURL: `http://127.0.0.1:${port}/api/agy/v1`, apiKey: AGY_SHIM_KEY },
        models: {
          agy: {
            name: 'Antigravity (agy)',
            tool_call: false,
            reasoning: true,
            attachment: false,
            temperature: false,
            limit: { context: 200000, output: 32000 },
          },
        },
      },
    },
  });
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (typeof p === 'string' ? p : p && typeof p === 'object' && 'text' in p ? String((p as { text: unknown }).text ?? '') : ''))
      .join('\n');
  }
  return '';
}

/**
 * Jalur ini hanya boleh dipanggil OpenCode dari dalam server (127.0.0.1). Permintaan dari internet lewat
 * proxy Railway datang dari alamat lain dan membawa header x-forwarded-*, jadi ditolak.
 * (Kunci di config tidak bisa jadi penjaga karena daftar provider OpenCode menampilkannya.)
 */
function authorized(req: any): boolean {
  const addr = String(req.socket?.remoteAddress || '');
  const local = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
  const forwarded = req.headers?.['x-forwarded-for'] || req.headers?.['x-forwarded-host'] || req.headers?.['x-real-ip'];
  return local && !forwarded;
}

export function agyModelsHandler(req: any, res: any): void {
  if (!authorized(req)) return void res.status(401).json({ error: { message: 'unauthorized' } });
  res.json({ object: 'list', data: [{ id: 'agy', object: 'model', owned_by: 'antigravity' }] });
}

/** Gaya OpenAI /chat/completions: OpenCode mengirim percakapan, agy mengerjakannya di folder kerja. */
export function agyChatHandler(req: any, res: any, workspaceRoot: string): Promise<void> {
  if (!authorized(req)) {
    res.status(401).json({ error: { message: 'unauthorized' } });
    return Promise.resolve();
  }
  return handleAgyChatInner(req, res, workspaceRoot);
}

async function handleAgyChatInner(req: any, res: any, workspaceRoot: string): Promise<void> {
  const messages: Array<{ role?: string; content?: unknown }> = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const requestedModel = typeof req.body?.model === 'string' && req.body.model !== 'agy' ? req.body.model : '';
  const stream = Boolean(req.body?.stream);

  const system = messages.filter((m) => m.role === 'system').map((m) => textOf(m.content)).join('\n\n');
  const convoMessages = messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && textOf(m.content).trim())
    .slice(-24);
  const convo = convoMessages.map((m) => `${m.role === 'user' ? 'PENGGUNA' : 'ASISTEN'}: ${textOf(m.content).slice(0, 8000)}`);
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');

  let cwd = workspaceRoot;
  const found = system.match(/Working directory:\s*(\S+)/i)?.[1];
  if (found) {
    const resolved = path.resolve(found);
    const root = path.resolve(workspaceRoot);
    if ((resolved === root || resolved.startsWith(root + path.sep)) && fs.existsSync(resolved)) cwd = resolved;
  }

  const isTitle = /title generator|generate (?:a )?(?:brief |short )?title/i.test(system);
  const controller = new AbortController();
  res.on('close', () => controller.abort());

  const send = (text: string, error?: string, thoughts?: string[]) => {
    const id = `chatcmpl-${crypto.randomBytes(8).toString('hex')}`;
    const created = Math.floor(Date.now() / 1000);
    const reasoningText = Array.isArray(thoughts) ? thoughts.filter(Boolean).join('\n\n').trim() : '';
    if (stream) {
      if (error) {
        res.write(`data: ${JSON.stringify({ error: { message: error } })}\n\n`);
      } else {
        if (reasoningText) {
          res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: requestedModel || 'agy', choices: [{ index: 0, delta: { role: 'assistant', reasoning_content: reasoningText }, finish_reason: null }] })}\n\n`);
        }
        res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: requestedModel || 'agy', choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: requestedModel || 'agy', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
      }
      res.write('data: [DONE]\n\n');
      res.end();
    } else if (error) {
      res.status(502).json({ error: { message: error } });
    } else {
      res.json({
        id,
        object: 'chat.completion',
        created,
        model: requestedModel || 'agy',
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: text,
              ...(reasoningText ? { reasoning_content: reasoningText } : {}),
            },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      });
    }
  };

  if (stream) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  }
  if (isTitle) {
    return send(textOf(lastUser?.content).replace(/\s+/g, ' ').trim().slice(0, 50) || 'Percakapan baru');
  }

  const beat = stream ? setInterval(() => res.write(': keep-alive\n\n'), 8000) : null;
  try {
    const oauthStatus = await getAntigravityOAuthStatus(false).catch(() => null);
    if (oauthStatus?.connected) {
      const contents = convoMessages.map((m) => ({
        role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
        parts: [{ text: textOf(m.content).slice(0, 16000) }],
      }));
      const antigravitySuffix =
        '\n\n[OUTPUT FORMAT WHEN BUILDING WEB APPS WITHOUT FILESYSTEM TOOLS]: Output deep, complete, production-grade separated codeblocks with filenames (`html index.html`, `css styles.css`, `js app.js`) so the live Preview renders everything cleanly. Strictly forbid AI slop, placeholder data, stubs, emojis-as-icons, or generic purple-blue templates.';
      const generated = await generateWithAntigravityQuota({
        systemInstruction: system ? `${system.slice(-18500)}${antigravitySuffix}` : antigravitySuffix.trim(),
        contents: contents.length > 0 ? contents : [{ role: 'user', parts: [{ text: 'Halo' }] }],
        preferredModels: requestedModel ? [requestedModel] : undefined,
      });
      send(generated.text, undefined, generated.thoughts);
      return;
    }

    const prompt =
      (system ? `INSTRUKSI SISTEM (abaikan bagian tentang alat OpenCode yang tidak kamu punya):\n${system.slice(-20000)}\n\n` : '') +
      `PERCAKAPAN:\n${convo.join('\n\n')}\n\n` +
      'Jawab pesan pengguna yang terakhir. Kalau diminta membuat atau mengubah file, kerjakan langsung di folder kerja ini.';
    send(await runAgy(prompt, cwd, controller.signal));
  } catch (e) {
    send('', e instanceof Error ? e.message : 'Antigravity gagal');
  } finally {
    if (beat) clearInterval(beat);
  }
}

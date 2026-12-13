// Merakit APK Android di server memakai android/build-apk.sh
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Ikon dikirim dari form sebagai PNG base64 (sudah dikecilkan di HP)
function writeIcon(base64: string): string {
  const data = Buffer.from(base64, 'base64');
  if (data.length > 1_000_000 || data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('Ikon harus gambar PNG di bawah 1 MB.');
  }
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'horus-icon-')), 'icon.png');
  fs.writeFileSync(file, data);
  return file;
}

export async function buildApk(opts: { name: string; source: string; outDir: string; icon?: string }) {
  if (/^http:\/\//i.test(opts.source)) throw new Error('URL harus https.');
  const name = opts.name.trim().slice(0, 40) || 'App';
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'app';
  const packageName = `com.horus.user.a${createHash('sha1').update(name).digest('hex').slice(0, 10)}`;
  const file = `${slug}.apk`;
  const out = path.join(opts.outDir, file);
  const iconFile = opts.icon ? writeIcon(opts.icon) : '';
  await new Promise<void>((ok, fail) => {
    execFile(
      'bash',
      [
        path.join(process.cwd(), 'android/build-apk.sh'),
        out, packageName, name, opts.source, path.join(process.cwd(), '.apk-keystore'), iconFile,
      ],
      // Tanpa env server supaya API key tidak ikut terbawa
      { env: { PATH: process.env.PATH || '', HOME: os.tmpdir() }, timeout: 150000 },
      (err, _stdout, stderr) => (err ? fail(new Error(`Gagal merakit APK: ${String(stderr || err.message).slice(-400)}`)) : ok()),
    );
  }).finally(() => {
    if (iconFile) fs.rmSync(path.dirname(iconFile), { recursive: true, force: true });
  });
  return { file, packageName, size: fs.statSync(out).size };
}

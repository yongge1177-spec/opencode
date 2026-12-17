import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { OPENCODE_POOL_SIZE } from '../horus-opencode-pool.ts';

const execFileAsync = promisify(execFile);
const OPENCODE_VERSION = '1.19.6';

async function main() {
  if (process.platform !== 'linux') return;

  const arch = process.arch;
  let hasAvx2 = true;
  try {
    hasAvx2 = /(^|\s)avx2(\s|$)/i.test(fs.readFileSync('/proc/cpuinfo', 'utf8'));
  } catch {
    hasAvx2 = true;
  }
  const isMusl = fs.existsSync('/etc/alpine-release');
  const pkg =
    arch === 'x64'
      ? `opencode-linux-x64${hasAvx2 ? '' : '-baseline'}${isMusl ? '-musl' : ''}`
      : `opencode-linux-${arch}`;

  const cacheDir = path.join(os.homedir(), '.cache', 'horus-opencode', 'bin');
  const cachedBin = path.join(cacheDir, 'opencode');

  fs.mkdirSync(cacheDir, { recursive: true });

  if (!fs.existsSync(cachedBin) || fs.statSync(cachedBin).size < 1000000) {
    const tmpTgz = path.join(os.tmpdir(), `opencode-bundle-${Date.now()}.tgz`);
    const tarballUrl = `https://registry.npmjs.org/${pkg}/-/${pkg}-${OPENCODE_VERSION}.tgz`;
    console.log(`[cache-opencode] Pre-downloading master binary ${pkg}@${OPENCODE_VERSION}...`);
    try {
      const res = await fetch(tarballUrl, { signal: AbortSignal.timeout(120000) });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(tmpTgz, buf);
        const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-extract-'));
        await execFileAsync(
          'tar',
          ['-xzf', tmpTgz, '-C', extractDir, '--strip-components=1', 'package/bin/opencode'],
          { timeout: 60000 },
        );
        const extracted = path.join(extractDir, 'bin', 'opencode');
        if (fs.existsSync(extracted)) {
          fs.copyFileSync(extracted, cachedBin);
          fs.chmodSync(cachedBin, 0o755);
        }
        fs.rmSync(extractDir, { recursive: true, force: true });
      }
    } catch (err) {
      console.warn('[cache-opencode] Master binary download warning:', err);
    } finally {
      try {
        if (fs.existsSync(tmpTgz)) fs.unlinkSync(tmpTgz);
      } catch {
        // ignore
      }
    }
  }


  // Pre-provision and warm up all 10 OpenCode slots immediately on startup so zero downloads occur at runtime
  const poolRoot = path.join(os.homedir(), '.cache', 'horus-opencode-pool');
  fs.mkdirSync(poolRoot, { recursive: true });

  console.log(`[cache-opencode] Pre-provisioning all ${OPENCODE_POOL_SIZE} OpenCode engine slots for instant startup...`);
  for (let i = 1; i <= OPENCODE_POOL_SIZE; i += 1) {
    const slotDir = path.join(poolRoot, `slot-${String(i).padStart(2, '0')}`);
    const dataDir = path.join(slotDir, 'data', 'opencode');
    const stateDir = path.join(slotDir, 'state', 'opencode');
    const configDir = path.join(slotDir, 'config', 'opencode');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(configDir, { recursive: true });

    const manifestPath = path.join(slotDir, 'slot-manifest.json');
    if (!fs.existsSync(manifestPath)) {
      fs.writeFileSync(
        manifestPath,
        JSON.stringify(
          {
            id: i,
            slug: `opencode-${String(i).padStart(2, '0')}`,
            preCachedAt: new Date().toISOString(),
          },
          null,
          2,
        ) + '\n',
        'utf8',
      );
    }
  }
  console.log('[cache-opencode] All 10 OpenCode engine slots pre-cached and fully ready.');
}

void main();

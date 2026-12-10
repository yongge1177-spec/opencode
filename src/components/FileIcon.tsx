import { useEffect, useState } from 'react';

interface FileIconProps {
  filename: string;
  className?: string;
  size?: number;
}

const EXACT_NAME_MAP: Record<string, string> = {
  'package.json': 'nodejs',
  'package-lock.json': 'npm',
  'yarn.lock': 'yarn',
  'pnpm-lock.yaml': 'pnpm',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
  'tsconfig.json': 'tsconfig',
  'tsconfig.app.json': 'tsconfig',
  'tsconfig.node.json': 'tsconfig',
  'vite.config.ts': 'vite',
  'vite.config.js': 'vite',
  'vite.config.mjs': 'vite',
  'next.config.ts': 'next',
  'next.config.js': 'next',
  'next.config.mjs': 'next',
  'tailwind.config.ts': 'tailwindcss',
  'tailwind.config.js': 'tailwindcss',
  'tailwind.config.cjs': 'tailwindcss',
  'postcss.config.js': 'postcss',
  'postcss.config.cjs': 'postcss',
  'postcss.config.mjs': 'postcss',
  'capacitor.config.ts': 'capacitor',
  'capacitor.config.json': 'capacitor',
  dockerfile: 'docker',
  'docker-compose.yml': 'docker',
  'docker-compose.yaml': 'docker',
  '.gitignore': 'git',
  '.gitattributes': 'git',
  '.gitmodules': 'git',
  '.eslintrc': 'eslint',
  '.eslintrc.js': 'eslint',
  '.eslintrc.json': 'eslint',
  'eslint.config.js': 'eslint',
  'eslint.config.mjs': 'eslint',
  '.prettierrc': 'prettier',
  '.prettierrc.json': 'prettier',
  'prettier.config.js': 'prettier',
  'readme.md': 'readme',
  'favicon.ico': 'favicon',
  'favicon.svg': 'favicon',
  'favicon.png': 'favicon',
  '.env': 'tune',
  '.env.local': 'tune',
  '.env.example': 'tune',
  '.env.development': 'tune',
  '.env.production': 'tune',
};

const EXT_ICON_MAP: Record<string, string> = {
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'sass',
  sass: 'sass',
  less: 'less',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  jsx: 'react',
  tsx: 'react_ts',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  py: 'python',
  pyw: 'python',
  md: 'markdown',
  mdx: 'markdown',
  svg: 'svg',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
  gif: 'image',
  bmp: 'image',
  avif: 'image',
  ico: 'image',
  sh: 'console',
  bash: 'console',
  zsh: 'console',
  fish: 'console',
  bat: 'console',
  cmd: 'console',
  ps1: 'console',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'toml',
  xml: 'xml',
  plist: 'xml',
  ini: 'settings',
  conf: 'settings',
  cfg: 'settings',
  config: 'settings',
  properties: 'settings',
  env: 'tune',
  sql: 'database',
  sqlite: 'database',
  db: 'database',
  prisma: 'prisma',
  graphql: 'graphql',
  gql: 'graphql',
  php: 'php',
  rb: 'ruby',
  go: 'go',
  rs: 'rust',
  java: 'java',
  jar: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  gradle: 'gradle',
  dart: 'dart',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  swift: 'swift',
  apk: 'android',
  aab: 'android',
  pdf: 'pdf',
  zip: 'zip',
  tar: 'zip',
  gz: 'zip',
  rar: 'zip',
  '7z': 'zip',
  mp3: 'audio',
  wav: 'audio',
  ogg: 'audio',
  m4a: 'audio',
  flac: 'audio',
  aac: 'audio',
  mp4: 'video',
  webm: 'video',
  mov: 'video',
  mkv: 'video',
  avi: 'video',
  ttf: 'font',
  otf: 'font',
  woff: 'font',
  woff2: 'font',
  eot: 'font',
  csv: 'table',
  tsv: 'table',
  xlsx: 'table',
  xls: 'table',
  txt: 'document',
  rtf: 'document',
  log: 'log',
  lock: 'lock',
  wasm: 'webassembly',
  key: 'key',
  pem: 'key',
  crt: 'key',
  pub: 'key',
};

function resolveIconSlug(filename: string): string | null {
  const baseName = (filename.split('/').pop() || filename).trim().toLowerCase();
  if (!baseName) return null;

  if (EXACT_NAME_MAP[baseName]) {
    return EXACT_NAME_MAP[baseName];
  }

  if (baseName.startsWith('.env.')) {
    return 'tune';
  }

  const parts = baseName.split('.');
  const ext = parts.length > 1 ? parts.pop() || '' : '';
  if (ext && EXT_ICON_MAP[ext]) {
    return EXT_ICON_MAP[ext];
  }

  return null;
}

export function FileIcon({ filename, className = 'h-4 w-4 shrink-0', size }: FileIconProps) {
  const baseName = (filename.split('/').pop() || filename).trim();
  const ext = (baseName.includes('.') ? baseName.split('.').pop() : '') || '';
  const dim = size ? { width: size, height: size } : {};
  const iconSlug = resolveIconSlug(filename);
  const iconUrl = iconSlug
    ? `https://cdn.jsdelivr.net/npm/material-icon-theme@latest/icons/${iconSlug}.svg`
    : null;

  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [iconUrl]);

  if (iconUrl && !imgFailed) {
    return (
      <img
        key={iconUrl}
        src={iconUrl}
        alt={`${(ext || baseName).toUpperCase()} icon`}
        title={filename}
        referrerPolicy="no-referrer"
        className={`object-contain select-none ${className}`}
        style={dim}
        loading="lazy"
        onError={() => setImgFailed(true)}
      />
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center rounded bg-zinc-700 text-white font-mono font-bold text-[8.5px] tracking-tighter shadow-xs ${className}`}
      style={dim}
      title={filename}
    >
      {(ext || 'DOC').toUpperCase().slice(0, 3)}
    </span>
  );
}

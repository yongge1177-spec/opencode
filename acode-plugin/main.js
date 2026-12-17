/**
 * Horus AI Agent for Acode (Android) v2.1.0
 * Full-tab Agentic IDE + Sidebar Workspace & Session Manager
 * 100% SVG UI, Animated Bottom-Sheet Model Selector, Live Thinking & Process Timeline
 */
(function () {
  const PLUGIN_ID = 'horus.ai.studio';
  const PLUGIN_NAME = 'Horus AI Agent';
  const SIDEBAR_ID = `${PLUGIN_ID}:sidebar`;
  const TAB_ID = `${PLUGIN_ID}:tab`;
  const ICON_CLASS = 'horus-ai-agent-icon';
  const STORAGE_SESSIONS_KEY = 'horus_acode_sessions_v2';
  const STORAGE_SERVER_KEY = 'horus_server_url';
  const STORAGE_MODE_KEY = 'horus_acode_mode';
  const STORAGE_MODEL_KEY = 'horus_acode_model';
  const DEFAULT_SERVER_URL = 'https://horus-1.ai.studio';

  const AGENT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3.5"/><path d="M9 10l-2 2 2 2"/><path d="M15 10l2 2-2 2"/><path d="M12.5 9l-1 6"/><circle cx="19" cy="5" r="2.2" fill="currentColor" stroke="none"/></svg>`;

  function svg(inner, size = 16, cls = '') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" class="${cls}" style="display:block;flex-shrink:0;">${inner}</svg>`;
  }

  const ICONS = {
    agent: (sz = 18) => svg('<rect x="3" y="4" width="18" height="16" rx="3.5"/><path d="M9 10l-2 2 2 2"/><path d="M15 10l2 2-2 2"/><path d="M12.5 9l-1 6"/>', sz),
    plus: (sz = 16) => svg('<path d="M12 5v14M5 12h14"/>', sz),
    dots: (sz = 16) => svg('<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>', sz),
    newTab: (sz = 14) => svg('<path d="M15 3h6v6"/><path d="M10 14L21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>', sz),
    tabSplit: (sz = 13) => svg('<rect x="3" y="3" width="14" height="14" rx="2"/><path d="M7 21h12a2 2 0 0 0 2-2V7"/>', sz),
    trash: (sz = 13) => svg('<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>', sz),
    folder: (sz = 14) => svg('<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>', sz),
    file: (sz = 13) => svg('<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/>', sz),
    paperclip: (sz = 15) => svg('<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>', sz),
    at: (sz = 15) => svg('<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>', sz),
    sliders: (sz = 13) => svg('<line x1="4" x2="20" y1="21" y2="21"/><line x1="4" x2="20" y1="3" y2="3"/><line x1="4" x2="20" y1="12" y2="12"/><circle cx="9" cy="3" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="21" r="2"/>', sz),
    send: (sz = 15) => svg('<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>', sz),
    check: (sz = 13) => svg('<polyline points="20 6 9 17 4 12"/>', sz),
    close: (sz = 13) => svg('<path d="M18 6 6 18M6 6l12 12"/>', sz),
    copy: (sz = 12) => svg('<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>', sz),
    chevronDown: (sz = 14) => svg('<polyline points="6 9 12 15 18 9"/>', sz),
    chevronUp: (sz = 12) => svg('<polyline points="18 15 12 9 6 15"/>', sz),
    chevronRight: (sz = 13) => svg('<polyline points="9 18 15 12 9 6"/>', sz),
    brain: (sz = 14) => svg('<path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 4.44-1.04"/><path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-4.44-1.04"/>', sz),
    spark: (sz = 15) => svg('<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="M5 3v4M3 5h4M19 17v4M17 19h4"/>', sz),
    zap: (sz = 15) => svg('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>', sz),
    layers: (sz = 15) => svg('<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>', sz),
    cpu: (sz = 15) => svg('<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/>', sz),
    code: (sz = 14) => svg('<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>', sz),
    search: (sz = 13) => svg('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', sz),
    server: (sz = 16) => svg('<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>', sz),
    spinner: (sz = 13) => svg('<path d="M21 12a9 9 0 1 1-6.219-8.56"/>', sz, 'horus-spin'),
    errorCircle: (sz = 13) => svg('<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>', sz),
    map: (sz = 13) => svg('<polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" x2="9" y1="3" y2="18"/><line x1="15" x2="15" y1="6" y2="21"/>', sz),
    eye: (sz = 13) => svg('<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>', sz),
    terminal: (sz = 13) => svg('<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>', sz),
  };

  const HORUS_MODELS = [
    {
      id: 'horus/auto',
      name: 'Horus ULTRA',
      role: 'Ultra Router',
      subtitle: 'Otomatis pilih engine paling tepat per tugas & kode',
      accent: '#f59e0b',
      bg: 'rgba(245, 158, 11, 0.14)',
      border: 'rgba(245, 158, 11, 0.45)',
      icon: 'spark',
    },
    {
      id: 'horus/lite',
      name: 'Horus LITE',
      role: 'Fast Engine',
      subtitle: 'Super kilat untuk chat cepat, edit ringan & ringkasan',
      accent: '#10b981',
      bg: 'rgba(16, 185, 129, 0.14)',
      border: 'rgba(16, 185, 129, 0.45)',
      icon: 'zap',
    },
    {
      id: 'horus/coder',
      name: 'Horus MAX',
      role: 'Max Power',
      subtitle: 'Tenaga penuh untuk web, arsitektur kode & debugging',
      accent: '#3b82f6',
      bg: 'rgba(59, 130, 246, 0.15)',
      border: 'rgba(59, 130, 246, 0.48)',
      icon: 'layers',
    },
    {
      id: 'horus/analyst',
      name: 'Horus ANALYST',
      role: 'Deep Logic',
      subtitle: 'Analisa mendalam, refactoring kompleks & logika sistem',
      accent: '#8b5cf6',
      bg: 'rgba(139, 92, 246, 0.15)',
      border: 'rgba(139, 92, 246, 0.48)',
      icon: 'cpu',
    },
  ];

  const HORUS_MODES = [
    { id: 'build', label: 'Build', desc: 'Tulis & terapkan perubahan kode langsung ke file project' },
    { id: 'ask', label: 'Ask', desc: 'Tanya jawab, review, atau penjelasan kode tanpa edit otomatis' },
    { id: 'plan', label: 'Plan', desc: 'Rancang arsitektur & langkah implementasi sebelum ngoding' },
  ];

  function getModelSpec(id) {
    return HORUS_MODELS.find((m) => m.id === id) || HORUS_MODELS[0];
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatInlineMarkdown(text) {
    let safe = escapeHtml(text);
    safe = safe.replace(/`([^`]+)`/g, '<code class="horus-inline-code">$1</code>');
    safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    return safe;
  }

  function renderMarkdown(md) {
    const src = String(md || '').trim();
    if (!src) return '';
    const blocks = [];
    const codeRe = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g;
    let lastIdx = 0;
    let match;
    while ((match = codeRe.exec(src)) !== null) {
      if (match.index > lastIdx) {
        blocks.push({ type: 'text', value: src.slice(lastIdx, match.index) });
      }
      blocks.push({ type: 'code', lang: match[1] || 'code', value: match[2].replace(/\n$/, '') });
      lastIdx = codeRe.lastIndex;
    }
    if (lastIdx < src.length) {
      blocks.push({ type: 'text', value: src.slice(lastIdx) });
    }

    return blocks
      .map((blk) => {
        if (blk.type === 'code') {
          return `
            <div class="horus-code-block">
              <div class="horus-code-head">
                <span class="horus-code-lang">${ICONS.code(12)}<span>${escapeHtml(blk.lang)}</span></span>
                <button type="button" class="horus-copy-btn" data-copy-code="${escapeHtml(blk.value)}">${ICONS.copy(11)}<span>Copy</span></button>
              </div>
              <pre><code>${escapeHtml(blk.value)}</code></pre>
            </div>
          `;
        }
        return blk.value
          .split(/\n{2,}/)
          .map((para) => {
            const p = para.trim();
            if (!p) return '';
            if (/^#{1,3}\s/.test(p)) {
              return `<div class="horus-md-h">${formatInlineMarkdown(p.replace(/^#{1,3}\s+/, ''))}</div>`;
            }
            const lines = p.split('\n');
            if (lines.every((l) => /^[-*]\s+/.test(l.trim()))) {
              return `<ul class="horus-md-ul">${lines
                .map((l) => `<li>${formatInlineMarkdown(l.trim().replace(/^[-*]\s+/, ''))}</li>`)
                .join('')}</ul>`;
            }
            return `<p class="horus-md-p">${lines.map(formatInlineMarkdown).join('<br/>')}</p>`;
          })
          .join('');
      })
      .join('');
  }

  function formatRelTime(ts) {
    if (!ts) return 'now';
    const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diff < 60) return 'now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
    return `${Math.floor(diff / 86400)}d`;
  }

  function getPluginStyles() {
    return `
      @keyframes horusSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      @keyframes horusSheetUp {
        from { transform: translateY(100%); opacity: 0.7; }
        to { transform: translateY(0); opacity: 1; }
      }
      @keyframes horusSheetDown {
        from { transform: translateY(0); opacity: 1; }
        to { transform: translateY(100%); opacity: 0.5; }
      }
      @keyframes horusFadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes horusPulseDot {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.45; transform: scale(0.85); }
      }
      .horus-spin { animation: horusSpin 0.9s linear infinite; }
      .horus-agent-root {
        --bg: var(--secondary-color, #121418);
        --surface: var(--primary-color, #1a1d24);
        --surface-2: rgba(255, 255, 255, 0.045);
        --fg: var(--primary-text-color, #eef1f6);
        --muted: var(--secondary-text-color, #8e96a4);
        --line: rgba(255, 255, 255, 0.1);
        --accent: #3b82f6;
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        height: 100%;
        width: 100%;
        min-height: 0;
        background: var(--bg);
        color: var(--fg);
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 13.5px;
        line-height: 1.5;
        overflow: hidden;
        box-sizing: border-box;
      }
      .horus-agent-root *,
      .horus-agent-root *::before,
      .horus-agent-root *::after {
        box-sizing: border-box;
      }
      .horus-agent-root button,
      .horus-agent-root input,
      .horus-agent-root textarea,
      .horus-agent-root select {
        font: inherit;
        color: inherit;
      }
      .horus-agent-root button {
        appearance: none;
        -webkit-appearance: none;
        border: 0;
        box-shadow: none;
        background: transparent;
        cursor: pointer;
      }
      .horus-topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        height: 46px;
        padding: 0 12px 0 14px;
        border-bottom: 1px solid var(--line);
        background: var(--surface);
        flex-shrink: 0;
      }
      .horus-topbar-left {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1;
      }
      .horus-status-dot {
        width: 8px;
        height: 8px;
        border-radius: 999px;
        flex-shrink: 0;
        background: #f59e0b;
      }
      .horus-status-dot.online {
        background: #10b981;
        box-shadow: 0 0 8px rgba(16, 185, 129, 0.55);
      }
      .horus-topbar-title {
        font-size: 13.5px;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .horus-topbar-actions {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .horus-icon-btn {
        color: var(--muted);
        width: 32px;
        height: 32px;
        border-radius: 9px;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background 0.15s ease, color 0.15s ease;
      }
      .horus-icon-btn:active {
        background: rgba(255, 255, 255, 0.09);
        color: var(--fg);
      }
      .horus-scroll-body {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 16px 14px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .horus-hero {
        margin: auto 0;
        padding: 10px 2px;
      }
      .horus-hero-badge {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 5px 10px;
        border-radius: 999px;
        border: 1px solid rgba(59, 130, 246, 0.28);
        background: rgba(59, 130, 246, 0.1);
        color: #60a5fa;
        font-size: 11.5px;
        font-weight: 600;
        margin-bottom: 12px;
      }
      .horus-hero h1 {
        font-size: 22px;
        font-weight: 700;
        margin: 0 0 8px 0;
        letter-spacing: -0.35px;
        color: var(--fg);
      }
      .horus-hero p {
        font-size: 13px;
        line-height: 1.5;
        color: var(--muted);
        margin: 0 0 18px 0;
      }
      .horus-chip-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 18px;
      }
      .horus-chip {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        background: var(--surface-2);
        border: 1px solid var(--line);
        color: var(--fg);
        border-radius: 999px;
        padding: 8px 13px;
        font-size: 12.5px;
        font-weight: 500;
      }
      .horus-chip svg { color: #60a5fa; }
      .horus-chip:active { background: rgba(255, 255, 255, 0.1); }
      .horus-conn-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 13px;
        border-radius: 14px;
        background: var(--surface);
        border: 1px solid var(--line);
      }
      .horus-conn-left {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .horus-conn-icon {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: rgba(59, 130, 246, 0.16);
        border: 1px solid rgba(59, 130, 246, 0.25);
        color: #60a5fa;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .horus-conn-title { font-size: 13px; font-weight: 600; color: var(--fg); }
      .horus-conn-sub { font-size: 11.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .horus-primary-btn {
        background: #2563eb !important;
        color: #fff !important;
        border-radius: 10px;
        padding: 8px 13px;
        font-size: 12px;
        font-weight: 600;
        flex-shrink: 0;
      }
      .horus-primary-btn:active { background: #1d4ed8 !important; }
      .horus-msg {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .horus-msg-user-wrap {
        align-self: flex-end;
        max-width: 88%;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 5px;
      }
      .horus-msg-user {
        background: linear-gradient(135deg, rgba(37, 99, 235, 0.28), rgba(59, 130, 246, 0.18));
        border: 1px solid rgba(96, 165, 250, 0.34);
        padding: 10px 13px;
        border-radius: 16px 16px 4px 16px;
        font-size: 13.5px;
        line-height: 1.45;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .horus-user-files {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        justify-content: flex-end;
      }
      .horus-user-file-tag {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 10.5px;
        color: var(--muted);
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid var(--line);
        border-radius: 6px;
        padding: 2px 7px;
      }
      .horus-msg-ai {
        align-self: stretch;
        display: flex;
        flex-direction: column;
        gap: 8px;
        font-size: 13.5px;
        line-height: 1.55;
      }
      /* Thinking & Process Timeline (matching Horus App) */
      .horus-process-card {
        border-radius: 13px;
        border: 1px solid var(--line);
        background: var(--surface);
        overflow: hidden;
      }
      .horus-process-head {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 12px;
        font-size: 12px;
        font-weight: 600;
        color: var(--muted);
        background: rgba(255, 255, 255, 0.02);
      }
      .horus-process-head-left {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
      }
      .horus-process-head-left svg { color: #a78bfa; }
      .horus-process-head.running .horus-process-head-left { color: var(--fg); }
      .horus-process-body {
        padding: 8px 12px 11px 12px;
        border-top: 1px solid var(--line);
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      .horus-timeline {
        display: flex;
        flex-direction: column;
        gap: 6px;
        position: relative;
      }
      .horus-step-row {
        display: flex;
        align-items: flex-start;
        gap: 9px;
        font-size: 12px;
        line-height: 1.4;
      }
      .horus-step-node {
        width: 18px;
        height: 18px;
        border-radius: 999px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        margin-top: 1px;
        background: rgba(255, 255, 255, 0.06);
        color: var(--muted);
      }
      .horus-step-node.running {
        background: rgba(59, 130, 246, 0.16);
        color: #60a5fa;
      }
      .horus-step-node.done {
        background: rgba(16, 185, 129, 0.16);
        color: #10b981;
      }
      .horus-step-node.error {
        background: rgba(239, 68, 68, 0.16);
        color: #f87171;
      }
      .horus-step-text {
        flex: 1;
        min-width: 0;
        color: var(--fg);
      }
      .horus-step-detail {
        display: block;
        font-size: 11px;
        color: var(--muted);
        font-family: monospace;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .horus-thinking-box {
        border-radius: 10px;
        background: rgba(0, 0, 0, 0.24);
        border: 1px solid rgba(139, 92, 246, 0.22);
        padding: 8px 10px;
        font-size: 12px;
        line-height: 1.5;
        color: var(--muted);
        max-height: 170px;
        overflow-y: auto;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .horus-thinking-label {
        display: flex;
        align-items: center;
        gap: 5px;
        font-size: 10.5px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: #a78bfa;
        margin-bottom: 4px;
      }
      .horus-md-p { margin: 0 0 8px 0; }
      .horus-md-p:last-child { margin-bottom: 0; }
      .horus-md-h { font-size: 14px; font-weight: 700; margin: 10px 0 6px 0; color: var(--fg); }
      .horus-md-ul { margin: 4px 0 8px 18px; padding: 0; }
      .horus-inline-code {
        background: rgba(255, 255, 255, 0.09);
        padding: 1px 5px;
        border-radius: 5px;
        font-family: monospace;
        font-size: 12px;
      }
      .horus-code-block {
        margin: 8px 0;
        border-radius: 11px;
        overflow: hidden;
        border: 1px solid var(--line);
        background: rgba(0, 0, 0, 0.38);
      }
      .horus-code-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 6px 10px;
        font-size: 11px;
        color: var(--muted);
        background: rgba(255, 255, 255, 0.04);
        border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      }
      .horus-code-lang {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
      .horus-code-block pre {
        margin: 0;
        padding: 10px;
        overflow-x: auto;
        font-size: 12px;
        font-family: monospace;
      }
      .horus-copy-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        background: rgba(255, 255, 255, 0.08) !important;
        color: var(--fg);
        border-radius: 6px;
        padding: 3px 8px;
        font-size: 10.5px;
      }
      .horus-edits-box {
        margin-top: 6px;
        border-radius: 13px;
        border: 1px solid rgba(16, 185, 129, 0.34);
        background: rgba(16, 185, 129, 0.07);
        padding: 10px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .horus-edits-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 12px;
        font-weight: 600;
        color: #34d399;
      }
      .horus-edits-title {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .horus-apply-all {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        background: #10b981 !important;
        color: #fff !important;
        border-radius: 8px;
        padding: 5px 11px;
        font-size: 11.5px;
        font-weight: 600;
      }
      .horus-edit-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        background: rgba(0, 0, 0, 0.25);
        border: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: 9px;
        padding: 7px 10px;
        font-size: 12px;
      }
      .horus-edit-path-wrap {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex: 1;
      }
      .horus-edit-path-wrap svg { color: var(--muted); }
      .horus-edit-path {
        font-family: monospace;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .horus-edit-btns { display: flex; gap: 6px; flex-shrink: 0; }
      .horus-mini-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        background: rgba(255, 255, 255, 0.1) !important;
        color: var(--fg);
        border-radius: 7px;
        padding: 4px 9px;
        font-size: 11px;
      }
      .horus-mini-btn.apply { background: #2563eb !important; color: #fff !important; font-weight: 600; }
      .horus-mini-btn.applied { background: rgba(16, 185, 129, 0.2) !important; color: #34d399 !important; font-weight: 600; }
      .horus-composer-wrap {
        padding: 8px 12px 12px 12px;
        position: relative;
        flex-shrink: 0;
        background: var(--bg);
      }
      .horus-attached-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 7px;
      }
      .horus-att-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        background: rgba(59, 130, 246, 0.16);
        border: 1px solid rgba(59, 130, 246, 0.35);
        border-radius: 999px;
        padding: 3px 9px;
        font-size: 11px;
        color: #93c5fd;
      }
      .horus-att-pill button {
        display: inline-flex;
        align-items: center;
        color: inherit;
        padding: 1px;
      }
      .horus-composer {
        border-radius: 16px;
        border: 1px solid var(--line);
        background: var(--surface);
        padding: 10px 11px 8px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .horus-composer:focus-within {
        border-color: rgba(59, 130, 246, 0.55);
      }
      .horus-textarea {
        width: 100%;
        background: transparent;
        border: none;
        outline: none;
        color: var(--fg);
        font-size: 13.5px;
        resize: none;
        min-height: 32px;
        max-height: 120px;
        padding: 0;
      }
      .horus-textarea::placeholder {
        color: var(--muted);
      }
      .horus-composer-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .horus-bar-left {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex: 1;
        flex-wrap: wrap;
      }
      .horus-tool-btn {
        color: var(--muted);
        width: 28px;
        height: 28px;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .horus-tool-btn:active {
        background: rgba(255, 255, 255, 0.08);
        color: var(--fg);
      }
      .horus-pill-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        background: var(--surface-2) !important;
        border: 1px solid var(--line) !important;
        border-radius: 9px;
        padding: 4px 9px;
        font-size: 11.5px;
        font-weight: 500;
        color: var(--fg);
        white-space: nowrap;
        max-width: 150px;
      }
      .horus-pill-btn:active {
        background: rgba(255, 255, 255, 0.1) !important;
      }
      .horus-send-btn {
        width: 32px;
        height: 32px;
        border-radius: 999px;
        background: #2563eb !important;
        color: #fff !important;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .horus-send-btn:disabled { opacity: 0.45; }
      .horus-picker-popup {
        position: absolute;
        left: 12px;
        right: 12px;
        bottom: 100%;
        margin-bottom: 6px;
        background: #1f232b;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 13px;
        max-height: 210px;
        overflow-y: auto;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.52);
        z-index: 30;
      }
      .horus-picker-item {
        padding: 9px 12px;
        font-size: 12.5px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .horus-picker-item-left {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .horus-picker-item:active { background: rgba(255, 255, 255, 0.08); }
      .horus-open-dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: #10b981;
        flex-shrink: 0;
      }
      /* Animated Bottom Sheet for Model & Mode Picker */
      .horus-sheet-backdrop {
        position: absolute;
        inset: 0;
        background: rgba(0, 0, 0, 0.56);
        backdrop-filter: blur(2px);
        z-index: 50;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        animation: horusFadeIn 0.18s ease-out forwards;
      }
      .horus-sheet-backdrop.closing {
        opacity: 0;
        transition: opacity 0.18s ease-in;
      }
      .horus-sheet {
        background: var(--surface);
        border-top: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 20px 20px 0 0;
        padding: 10px 14px 18px 14px;
        max-height: 82%;
        overflow-y: auto;
        box-shadow: 0 -10px 40px rgba(0, 0, 0, 0.55);
        animation: horusSheetUp 0.26s cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      .horus-sheet-backdrop.closing .horus-sheet {
        animation: horusSheetDown 0.18s ease-in forwards;
      }
      .horus-sheet-handle {
        width: 38px;
        height: 4px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.22);
        margin: 0 auto 12px auto;
      }
      .horus-sheet-title {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 14px;
        font-weight: 700;
        margin-bottom: 12px;
        color: var(--fg);
      }
      .horus-sheet-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .horus-model-opt {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 11px;
        padding: 11px 12px;
        border-radius: 13px;
        border: 1px solid var(--line) !important;
        background: rgba(255, 255, 255, 0.025) !important;
        text-align: left;
      }
      .horus-model-opt:active {
        transform: scale(0.99);
      }
      .horus-model-opt-icon {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .horus-model-opt-info {
        flex: 1;
        min-width: 0;
      }
      .horus-model-opt-top {
        display: flex;
        align-items: center;
        gap: 7px;
      }
      .horus-model-opt-name {
        font-size: 13.5px;
        font-weight: 700;
      }
      .horus-model-opt-role {
        font-size: 10px;
        font-weight: 600;
        padding: 1px 7px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.08);
        color: var(--muted);
      }
      .horus-model-opt-sub {
        font-size: 11.5px;
        color: var(--muted);
        margin-top: 2px;
      }
    `;
  }

  class HorusAiAgentPlugin {
    constructor() {
      let savedUrl = localStorage.getItem(STORAGE_SERVER_KEY) || DEFAULT_SERVER_URL;
      if (/ais-dev-.*\.run\.app/i.test(savedUrl)) {
        savedUrl = DEFAULT_SERVER_URL;
        localStorage.setItem(STORAGE_SERVER_KEY, savedUrl);
      }
      this.serverUrl = savedUrl.replace(/\/$/, '');
      this.mode = localStorage.getItem(STORAGE_MODE_KEY) || 'build';
      this.model = localStorage.getItem(STORAGE_MODEL_KEY) || 'horus/auto';
      this.sessions = this.loadSessions();
      this.activeSessionId = this.sessions[0]?.id || null;
      this.selectedWorkspaceUrl = '';
      this.tabs = new Map();
      this.sidebarContainer = null;
      this.sidebarApps = null;
      this.styleEl = null;
      this.iconStyleEl = null;
      this.folderUnsub = null;
      this.isBusy = false;
      this.serverOnline = false;
      this.attachedFiles = [];
      this.activeSheet = null; // null | 'model' | 'mode'
      this.liveState = null; // { steps: [], thinking: '', startedAt: number, expanded: true }
    }

    loadSessions() {
      try {
        const raw = localStorage.getItem(STORAGE_SESSIONS_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
      const initial = {
        id: 'ses_' + Date.now(),
        title: 'New chat',
        workspaceName: this.getPrimaryFolder()?.title || 'Workspace',
        workspaceUrl: this.getPrimaryFolder()?.url || '',
        updatedAt: Date.now(),
        messages: [],
      };
      return [initial];
    }

    saveSessions() {
      try {
        localStorage.setItem(STORAGE_SESSIONS_KEY, JSON.stringify(this.sessions.slice(0, 40)));
      } catch {}
    }

    getActiveSession() {
      let s = this.sessions.find((item) => item.id === this.activeSessionId);
      if (!s) {
        s = this.sessions[0];
        if (!s) {
          s = this.createNewSession(false);
        }
        this.activeSessionId = s.id;
      }
      return s;
    }

    createNewSession(openTab = true) {
      const folder = this.getSelectedOrPrimaryFolder();
      const s = {
        id: 'ses_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        title: 'New chat',
        workspaceName: folder?.title || 'Workspace',
        workspaceUrl: folder?.url || '',
        updatedAt: Date.now(),
        messages: [],
      };
      this.sessions.unshift(s);
      this.activeSessionId = s.id;
      this.attachedFiles = [];
      this.saveSessions();
      this.renderSidebarContent();
      if (openTab) this.openAgentTab(s.id);
      else this.refreshActiveTabs();
      return s;
    }

    deleteSession(id) {
      this.sessions = this.sessions.filter((s) => s.id !== id);
      if (this.sessions.length === 0) {
        this.createNewSession(false);
      } else if (this.activeSessionId === id) {
        this.activeSessionId = this.sessions[0].id;
      }
      this.saveSessions();
      this.renderSidebarContent();
      this.refreshActiveTabs();
    }

    getAddedFolders() {
      try {
        const fromApi = typeof acode.require === 'function' ? acode.require('addedfolder') : null;
        const list = Array.isArray(fromApi) ? fromApi : window.addedFolder;
        if (Array.isArray(list)) {
          return list.filter((f) => f && typeof f.url === 'string');
        }
      } catch {}
      return [];
    }

    getPrimaryFolder() {
      return this.getAddedFolders()[0] || null;
    }

    getSelectedOrPrimaryFolder() {
      const folders = this.getAddedFolders();
      if (this.selectedWorkspaceUrl) {
        const found = folders.find((f) => f.url === this.selectedWorkspaceUrl);
        if (found) return found;
      }
      return folders[0] || null;
    }

    async init() {
      this.installIcon();
      this.injectGlobalStyles();
      this.registerSidebar();
      this.registerCommands();
      this.subscribeFolders();
      void this.pingServer();
    }

    destroy() {
      if (this.folderUnsub) this.folderUnsub();
      if (this.sidebarApps) {
        try { this.sidebarApps.remove(SIDEBAR_ID); } catch {}
      }
      for (const [, record] of this.tabs) {
        try {
          record.file.onclose = undefined;
          record.file.remove(true, { ignorePinned: true, silentPinned: true });
        } catch {}
      }
      this.tabs.clear();
      this.styleEl?.remove();
      this.iconStyleEl?.remove();
      for (const cmd of [`${PLUGIN_ID}:open`, `${PLUGIN_ID}:new-chat`, `${PLUGIN_ID}:ask-selection`]) {
        try { acode.removeCommand(cmd); } catch {}
      }
    }

    installIcon() {
      const mask = `url("data:image/svg+xml,${encodeURIComponent(AGENT_SVG)}") center / contain no-repeat`;
      const style = document.createElement('style');
      style.textContent = `.icon.${ICON_CLASS}::before {
        content: "";
        display: inline-block;
        width: 1em;
        height: 1em;
        background: currentColor;
        -webkit-mask: ${mask};
        mask: ${mask};
        vertical-align: middle;
      }`;
      document.head.append(style);
      this.iconStyleEl = style;
    }

    injectGlobalStyles() {
      const style = document.createElement('style');
      style.textContent = getPluginStyles();
      document.head.append(style);
      this.styleEl = style;
    }

    subscribeFolders() {
      const em = window.editorManager;
      if (!em?.on) return;
      const listener = () => this.renderSidebarContent();
      em.on('add-folder', listener);
      em.on('remove-folder', listener);
      em.on('update-folder', listener);
      this.folderUnsub = () => {
        em.off('add-folder', listener);
        em.off('remove-folder', listener);
        em.off('update-folder', listener);
      };
    }

    registerCommands() {
      const cmds = [
        {
          name: `${PLUGIN_ID}:open`,
          description: 'Horus AI Agent: Open',
          exec: () => this.openAgentTab(this.activeSessionId),
        },
        {
          name: `${PLUGIN_ID}:new-chat`,
          description: 'Horus AI Agent: New chat',
          exec: () => this.createNewSession(true),
        },
        {
          name: `${PLUGIN_ID}:ask-selection`,
          description: 'Horus AI Agent: Ask about active file/selection',
          exec: () => {
            const active = this.captureActiveFile();
            if (active) {
              this.attachedFiles = [active];
            }
            this.openAgentTab(this.activeSessionId);
          },
        },
      ];
      for (const cmd of cmds) {
        try { acode.addCommand(cmd); } catch {}
      }
    }

    registerSidebar() {
      try {
        this.sidebarApps = acode.require('sidebarApps');
      } catch {
        this.sidebarApps = null;
      }
      if (!this.sidebarApps) return;
      this.sidebarApps.add(
        ICON_CLASS,
        SIDEBAR_ID,
        'Horus AI',
        (container) => {
          this.sidebarContainer = container;
          this.renderSidebarContent();
        },
        false,
        () => this.renderSidebarContent(),
      );
    }

    renderSidebarContent() {
      const container = this.sidebarContainer;
      if (!container) return;
      container.classList.add('scroll');

      const folders = this.getAddedFolders();
      const activeFolder = this.getSelectedOrPrimaryFolder();
      const searchInputEl = container.querySelector('#horus-sb-search');
      const searchQ = searchInputEl ? searchInputEl.value.toLowerCase() : '';
      const filteredSessions = this.sessions.filter((s) =>
        (s.title || 'New chat').toLowerCase().includes(searchQ),
      );

      container.innerHTML = `
        <div style="padding:12px; color:var(--primary-text-color, #e4e4e7); font-family:system-ui,-apple-system,sans-serif; font-size:13px;">
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:14px;">
            <div style="display:flex; align-items:center; gap:9px; min-width:0;">
              <div style="width:32px; height:32px; border-radius:9px; background:linear-gradient(135deg,#2563eb,#1d4ed8); color:#fff; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
                ${ICONS.agent(17)}
              </div>
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:14px; line-height:1.2;">Horus AI</div>
                <div style="font-size:11px; opacity:0.65; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(activeFolder?.title || 'No workspace')}</div>
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:2px;">
              <button id="horus-sb-new" title="New chat" style="background:none; border:none; color:inherit; width:28px; height:28px; display:flex; align-items:center; justify-content:center; border-radius:7px; cursor:pointer;">${ICONS.plus(16)}</button>
              <button id="horus-sb-open-tab" title="Open AI Tab" style="background:none; border:none; color:inherit; width:28px; height:28px; display:flex; align-items:center; justify-content:center; border-radius:7px; cursor:pointer;">${ICONS.newTab(15)}</button>
            </div>
          </div>

          <div style="margin-bottom:14px;">
            <div style="display:flex; align-items:center; justify-content:space-between; font-size:10.5px; font-weight:700; letter-spacing:0.7px; opacity:0.7; margin-bottom:8px;">
              <span>OPEN PROJECTS</span>
              <span style="background:rgba(255,255,255,0.09); padding:1px 7px; border-radius:999px;">${folders.length}</span>
            </div>
            <div id="horus-sb-spinup" style="display:flex; align-items:center; gap:10px; padding:10px; border-radius:12px; border:1px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.035); cursor:pointer;">
              <div style="width:32px; height:32px; border-radius:9px; background:#2563eb; color:#fff; display:flex; align-items:center; justify-content:center; flex-shrink:0;">${ICONS.spark(16)}</div>
              <div style="min-width:0;">
                <div style="font-size:12.5px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Spin up new session...</div>
                <div style="font-size:11px; opacity:0.65; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Start coding in ${escapeHtml(activeFolder?.title || 'Acode')}</div>
              </div>
            </div>
          </div>

          <div>
            <div style="display:flex; align-items:center; justify-content:space-between; font-size:10.5px; font-weight:700; letter-spacing:0.7px; opacity:0.7; margin-bottom:8px;">
              <span>SESSIONS</span>
              <span style="background:rgba(255,255,255,0.09); padding:1px 7px; border-radius:999px;">${this.sessions.length}</span>
            </div>

            ${folders.length > 0 ? `
              <div style="display:flex; align-items:center; gap:7px; margin-bottom:8px; background:rgba(255,255,255,0.045); border:1px solid rgba(255,255,255,0.12); border-radius:9px; padding:0 9px;">
                <span style="opacity:0.65; display:flex;">${ICONS.folder(13)}</span>
                <select id="horus-sb-folder-select" style="width:100%; background:transparent; border:none; outline:none; padding:7px 0; color:inherit; font-size:12px;">
                  ${folders.map((f) => `<option value="${escapeHtml(f.url)}" ${f.url === activeFolder?.url ? 'selected' : ''} style="background:#1a1d24; color:#eef1f6;">${escapeHtml(f.title)}</option>`).join('')}
                </select>
              </div>
            ` : ''}

            <div style="display:flex; align-items:center; gap:7px; margin-bottom:10px; background:rgba(255,255,255,0.035); border:1px solid rgba(255,255,255,0.11); border-radius:9px; padding:0 9px;">
              <span style="opacity:0.55; display:flex;">${ICONS.search(13)}</span>
              <input id="horus-sb-search" type="text" value="${escapeHtml(searchQ)}" placeholder="Search sessions" style="width:100%; background:transparent; border:none; outline:none; padding:7px 0; color:inherit; font-size:12px;" />
            </div>

            <div style="display:flex; flex-direction:column; gap:4px;">
              ${filteredSessions.map((s) => `
                <div class="horus-sb-session" data-sid="${escapeHtml(s.id)}" style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding:8px 9px; border-radius:10px; cursor:pointer; border:1px solid ${s.id === this.activeSessionId ? 'rgba(59,130,246,0.3)' : 'transparent'}; background:${s.id === this.activeSessionId ? 'rgba(37,99,235,0.14)' : 'transparent'};">
                  <div style="min-width:0; flex:1;">
                    <div style="font-size:12.5px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(s.title || 'New chat')}</div>
                    <div style="font-size:11px; opacity:0.6;">${escapeHtml(s.workspaceName || 'Workspace')} · ${formatRelTime(s.updatedAt)}</div>
                  </div>
                  <div style="display:flex; gap:2px; flex-shrink:0;">
                    <button class="horus-sb-newtab" data-sid="${escapeHtml(s.id)}" title="Open in new tab" style="background:none; border:none; color:inherit; opacity:0.65; cursor:pointer; width:24px; height:24px; display:flex; align-items:center; justify-content:center;">${ICONS.tabSplit(13)}</button>
                    <button class="horus-sb-del" data-sid="${escapeHtml(s.id)}" title="Delete" style="background:none; border:none; color:inherit; opacity:0.65; cursor:pointer; width:24px; height:24px; display:flex; align-items:center; justify-content:center;">${ICONS.trash(13)}</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      `;

      container.querySelector('#horus-sb-new')?.addEventListener('click', () => this.createNewSession(true));
      container.querySelector('#horus-sb-open-tab')?.addEventListener('click', () => this.openAgentTab(this.activeSessionId));
      container.querySelector('#horus-sb-spinup')?.addEventListener('click', () => this.createNewSession(true));

      const folderSelect = container.querySelector('#horus-sb-folder-select');
      folderSelect?.addEventListener('change', (e) => {
        this.selectedWorkspaceUrl = e.target.value;
        this.renderSidebarContent();
      });

      const searchEl = container.querySelector('#horus-sb-search');
      searchEl?.addEventListener('input', () => {
        const val = searchEl.value;
        this.renderSidebarContent();
        const nextSearch = container.querySelector('#horus-sb-search');
        if (nextSearch) {
          nextSearch.value = val;
          nextSearch.focus();
          nextSearch.setSelectionRange(val.length, val.length);
        }
      });

      container.querySelectorAll('.horus-sb-session').forEach((row) => {
        row.addEventListener('click', (e) => {
          if (e.target.closest('.horus-sb-del') || e.target.closest('.horus-sb-newtab')) return;
          const sid = row.getAttribute('data-sid');
          this.activeSessionId = sid;
          this.renderSidebarContent();
          this.openAgentTab(sid);
        });
      });

      container.querySelectorAll('.horus-sb-newtab').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const sid = btn.getAttribute('data-sid');
          this.openAgentTab(sid, `${TAB_ID}:${sid}`);
        });
      });

      container.querySelectorAll('.horus-sb-del').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.deleteSession(btn.getAttribute('data-sid'));
        });
      });
    }

    openAgentTab(chatId, customTabId = TAB_ID) {
      const targetId = chatId || this.getActiveSession().id;
      this.activeSessionId = targetId;

      const existing = window.editorManager?.getFile?.(customTabId, 'id');
      if (existing) {
        existing.makeActive();
        const rec = this.tabs.get(customTabId);
        if (rec) {
          rec.chatId = targetId;
          this.renderTab(rec);
        }
        return;
      }

      let EditorFile;
      try { EditorFile = acode.require('EditorFile'); } catch {}
      if (!EditorFile) {
        try { EditorFile = acode.require('editorFile'); } catch {}
      }
      if (!EditorFile) {
        alert('EditorFile API tidak tersedia di versi Acode ini.');
        return;
      }

      const root = document.createElement('div');
      root.className = 'horus-agent-root';

      const styles = getPluginStyles();
      const file = new EditorFile(PLUGIN_NAME, {
        id: customTabId,
        render: true,
        type: 'page',
        content: root,
        tabIcon: `icon ${ICON_CLASS}`,
        hideQuickTools: true,
        stylesheets: [styles],
      });

      const record = { file, root, chatId: targetId, pickerMode: null };
      this.tabs.set(customTabId, record);

      file.onfocus = () => {
        this.activeSessionId = record.chatId;
        this.renderTab(record);
        this.renderSidebarContent();
      };
      file.onclose = () => {
        this.tabs.delete(customTabId);
      };

      this.renderTab(record);
    }

    refreshActiveTabs() {
      for (const [, rec] of this.tabs) {
        rec.chatId = this.activeSessionId;
        this.renderTab(rec);
      }
    }

    async fetchJsonWithTimeout(url, options = {}, timeoutMs = 10000) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(url, { ...options, signal: ctrl.signal });
        const text = await res.text();
        let data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = null;
        }
        return { ok: res.ok, status: res.status, data, text };
      } finally {
        clearTimeout(timer);
      }
    }

    async pingServer() {
      try {
        const ocRes = await this.fetchJsonWithTimeout(`${this.serverUrl}/api/opencode/session`, {}, 4500);
        if (ocRes.ok && Array.isArray(ocRes.data)) {
          this.serverOnline = true;
          this.refreshActiveTabs();
          return;
        }
        const hRes = await this.fetchJsonWithTimeout(`${this.serverUrl}/api/health`, {}, 3500);
        this.serverOnline = Boolean(hRes.ok && hRes.data?.status === 'ready');
      } catch {
        this.serverOnline = false;
      }
      this.refreshActiveTabs();
    }

    captureActiveFile() {
      const em = window.editorManager;
      if (!em?.activeFile || em.activeFile.type === 'page') return null;
      const f = em.activeFile;
      let content = '';
      try {
        if (em.editor?.state?.doc) {
          content = em.editor.state.doc.toString();
        } else if (f.session?.getValue) {
          content = f.session.getValue();
        }
      } catch {}
      return {
        path: f.name || 'untitled.js',
        uri: f.uri || '',
        content,
      };
    }

    async scanWorkspaceTree(maxFiles = 120) {
      const folder = this.getSelectedOrPrimaryFolder();
      if (!folder) return [];
      let fsOp;
      try { fsOp = acode.require('fsOperation'); } catch {}
      if (!fsOp) return [];

      const results = [];
      const queue = [{ url: folder.url, prefix: '' }];
      const skip = new Set(['node_modules', '.git', 'dist', 'build', '.next']);

      while (queue.length > 0 && results.length < maxFiles) {
        const cur = queue.shift();
        try {
          const items = await fsOp(cur.url).lsDir();
          if (!Array.isArray(items)) continue;
          for (const item of items) {
            if (results.length >= maxFiles) break;
            if (!item?.name || skip.has(item.name)) continue;
            const rel = cur.prefix ? `${cur.prefix}/${item.name}` : item.name;
            if (item.isDirectory) {
              queue.push({ url: item.url, prefix: rel });
            } else {
              results.push({ path: rel, url: item.url });
            }
          }
        } catch {}
      }
      return results;
    }

    async readWorkspaceFileByUrl(url) {
      try {
        const fsOp = acode.require('fsOperation');
        if (!fsOp) return '';
        return await fsOp(url).readFile('utf8');
      } catch {
        return '';
      }
    }

    async applyFileEditToWorkspace(relPath, content) {
      const cleanRel = String(relPath || 'app.js').replace(/^\.\//, '').replace(/^\/+/, '');
      const em = window.editorManager;

      const openFiles = Array.isArray(em?.files) ? em.files : [];
      const openMatch = openFiles.find(
        (f) => f && f.type !== 'page' && (f.name === cleanRel || (f.uri && f.uri.endsWith('/' + cleanRel))),
      );
      if (openMatch) {
        try {
          if (openMatch === em.activeFile && em.editor?.dispatch) {
            const view = em.editor;
            view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content } });
          } else if (openMatch.session?.setValue) {
            openMatch.session.setValue(content);
          }
          if (typeof openMatch.save === 'function') {
            await openMatch.save().catch(() => {});
          }
        } catch {}
      }

      const folder = this.getSelectedOrPrimaryFolder();
      let fsOp;
      try { fsOp = acode.require('fsOperation'); } catch {}

      if (folder && fsOp) {
        try {
          const parts = cleanRel.split('/').filter(Boolean);
          let curUrl = folder.url.replace(/\/$/, '');
          for (let i = 0; i < parts.length - 1; i++) {
            const dirName = parts[i];
            const nextUrl = `${curUrl}/${dirName}`;
            const exists = await fsOp(nextUrl).exists().catch(() => false);
            if (!exists) {
              await fsOp(curUrl).createDirectory(dirName);
            }
            curUrl = nextUrl;
          }
          const fileName = parts[parts.length - 1];
          const targetUrl = `${curUrl}/${fileName}`;
          const fileExists = await fsOp(targetUrl).exists().catch(() => false);
          if (!fileExists) {
            await fsOp(curUrl).createFile(fileName, content);
          } else {
            await fsOp(targetUrl).writeFile(content);
          }
          if (!openMatch && typeof acode.newEditorFile === 'function') {
            acode.newEditorFile(fileName, { text: content, uri: targetUrl, render: false });
          }
          return true;
        } catch (err) {
          console.warn('fsOperation write fallback:', err);
        }
      }

      if (!openMatch && typeof acode.newEditorFile === 'function') {
        acode.newEditorFile(cleanRel.split('/').pop() || cleanRel, { text: content, render: true });
      }
      return true;
    }

    configureServerDialog() {
      const next = window.prompt('URL Horus Server (contoh: https://horus-1.ai.studio atau http://localhost:3000):', this.serverUrl);
      if (next && next.trim()) {
        this.serverUrl = next.trim().replace(/\/$/, '');
        localStorage.setItem(STORAGE_SERVER_KEY, this.serverUrl);
        void this.pingServer();
      }
    }

    renderProcessCardHtml(steps, thinking, elapsedSec, isRunning, isExpanded) {
      if ((!steps || steps.length === 0) && !thinking && !isRunning) return '';
      const doneCount = (steps || []).filter((s) => s.status === 'done').length;
      const titleText = isRunning
        ? (steps.find((s) => s.status === 'running')?.label || 'Horus sedang berpikir...')
        : `Thought for ${elapsedSec || '1.2'}s · ${doneCount} langkah proses`;

      return `
        <div class="horus-process-card">
          <button type="button" class="horus-process-head ${isRunning ? 'running' : ''}" data-toggle-process="1">
            <span class="horus-process-head-left">
              ${isRunning ? ICONS.spinner(14) : ICONS.brain(14)}
              <span>${escapeHtml(titleText)}</span>
            </span>
            <span>${isExpanded ? ICONS.chevronUp(14) : ICONS.chevronDown(14)}</span>
          </button>
          ${isExpanded ? `
            <div class="horus-process-body">
              ${steps && steps.length > 0 ? `
                <div class="horus-timeline">
                  ${steps.map((st) => `
                    <div class="horus-step-row">
                      <span class="horus-step-node ${st.status}">
                        ${st.status === 'running' ? ICONS.spinner(11) : st.status === 'error' ? ICONS.errorCircle(11) : ICONS.check(11)}
                      </span>
                      <div class="horus-step-text">
                        <span>${escapeHtml(st.label)}</span>
                        ${st.detail ? `<span class="horus-step-detail">${escapeHtml(st.detail)}</span>` : ''}
                      </div>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
              ${thinking ? `
                <div class="horus-thinking-box">
                  <div class="horus-thinking-label">${ICONS.brain(11)}<span>Thinking Process</span></div>
                  <div>${escapeHtml(thinking)}</div>
                </div>
              ` : ''}
            </div>
          ` : ''}
        </div>
      `;
    }

    updateLiveProgressDOM(record) {
      const slot = record.root.querySelector('#horus-live-slot');
      if (!slot || !this.liveState) return;
      const elapsed = ((Date.now() - this.liveState.startedAt) / 1000).toFixed(1);
      slot.innerHTML = this.renderProcessCardHtml(
        this.liveState.steps,
        this.liveState.thinking,
        elapsed,
        true,
        this.liveState.expanded !== false,
      );
      slot.querySelector('[data-toggle-process]')?.addEventListener('click', () => {
        if (!this.liveState) return;
        this.liveState.expanded = this.liveState.expanded === false;
        this.updateLiveProgressDOM(record);
      });
      const sb = record.root.querySelector('#horus-scroll-body');
      if (sb) sb.scrollTop = sb.scrollHeight;
    }

    openSheet(record, type) {
      this.activeSheet = type;
      const slot = record.root.querySelector('#horus-sheet-slot');
      if (!slot) return;

      if (type === 'model') {
        slot.innerHTML = `
          <div class="horus-sheet-backdrop" id="horus-sheet-bg">
            <div class="horus-sheet" id="horus-sheet-panel">
              <div class="horus-sheet-handle"></div>
              <div class="horus-sheet-title">
                <span style="display:flex;align-items:center;gap:7px;">${ICONS.cpu(16)}<span>Pilih Model Horus</span></span>
                <button type="button" id="horus-sheet-close" class="horus-icon-btn">${ICONS.close(16)}</button>
              </div>
              <div class="horus-sheet-list">
                ${HORUS_MODELS.map((m) => {
                  const active = m.id === this.model;
                  const iconSvg = ICONS[m.icon] ? ICONS[m.icon](18) : ICONS.spark(18);
                  return `
                    <button type="button" class="horus-model-opt" data-pick-model="${m.id}" style="${active ? `border-color:${m.border}!important;background:${m.bg}!important;` : ''}">
                      <div class="horus-model-opt-icon" style="background:${m.bg};color:${m.accent};border:1px solid ${m.border};">
                        ${iconSvg}
                      </div>
                      <div class="horus-model-opt-info">
                        <div class="horus-model-opt-top">
                          <span class="horus-model-opt-name" style="color:${active ? m.accent : 'var(--fg)'};">${escapeHtml(m.name)}</span>
                          <span class="horus-model-opt-role">${escapeHtml(m.role)}</span>
                        </div>
                        <div class="horus-model-opt-sub">${escapeHtml(m.subtitle)}</div>
                      </div>
                      ${active ? `<span style="color:${m.accent};display:flex;">${ICONS.check(16)}</span>` : ''}
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          </div>
        `;
      } else if (type === 'mode') {
        slot.innerHTML = `
          <div class="horus-sheet-backdrop" id="horus-sheet-bg">
            <div class="horus-sheet" id="horus-sheet-panel">
              <div class="horus-sheet-handle"></div>
              <div class="horus-sheet-title">
                <span style="display:flex;align-items:center;gap:7px;">${ICONS.sliders(15)}<span>Pilih Mode Agent</span></span>
                <button type="button" id="horus-sheet-close" class="horus-icon-btn">${ICONS.close(16)}</button>
              </div>
              <div class="horus-sheet-list">
                ${HORUS_MODES.map((md) => {
                  const active = md.id === this.mode;
                  return `
                    <button type="button" class="horus-model-opt" data-pick-mode="${md.id}" style="${active ? 'border-color:rgba(59,130,246,0.5)!important;background:rgba(59,130,246,0.12)!important;' : ''}">
                      <div class="horus-model-opt-icon" style="background:rgba(59,130,246,0.14);color:#60a5fa;">
                        ${md.id === 'build' ? ICONS.code(17) : md.id === 'ask' ? ICONS.eye(17) : ICONS.map(17)}
                      </div>
                      <div class="horus-model-opt-info">
                        <div class="horus-model-opt-top">
                          <span class="horus-model-opt-name">${escapeHtml(md.label)}</span>
                        </div>
                        <div class="horus-model-opt-sub">${escapeHtml(md.desc)}</div>
                      </div>
                      ${active ? `<span style="color:#60a5fa;display:flex;">${ICONS.check(16)}</span>` : ''}
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          </div>
        `;
      }

      const closeSheet = (afterCb) => {
        const bg = slot.querySelector('#horus-sheet-bg');
        if (!bg) {
          this.activeSheet = null;
          if (afterCb) afterCb();
          return;
        }
        bg.classList.add('closing');
        setTimeout(() => {
          this.activeSheet = null;
          slot.innerHTML = '';
          if (afterCb) afterCb();
        }, 170);
      };

      slot.querySelector('#horus-sheet-bg')?.addEventListener('click', (e) => {
        if (e.target.id === 'horus-sheet-bg') closeSheet();
      });
      slot.querySelector('#horus-sheet-close')?.addEventListener('click', () => closeSheet());

      slot.querySelectorAll('[data-pick-model]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = btn.getAttribute('data-pick-model');
          if (picked) {
            this.model = picked;
            localStorage.setItem(STORAGE_MODEL_KEY, picked);
          }
          closeSheet(() => this.renderTab(record));
        });
      });

      slot.querySelectorAll('[data-pick-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = btn.getAttribute('data-pick-mode');
          if (picked) {
            this.mode = picked;
            localStorage.setItem(STORAGE_MODE_KEY, picked);
          }
          closeSheet(() => this.renderTab(record));
        });
      });
    }

    renderTab(record) {
      const root = record.root;
      const session = this.sessions.find((s) => s.id === record.chatId) || this.getActiveSession();
      record.chatId = session.id;

      try {
        record.file.setCustomTitle(() => session.title || 'Horus AI Agent');
      } catch {}

      const prevDraft = root.querySelector('#horus-composer-input')?.value || '';
      const modeSpec = HORUS_MODES.find((m) => m.id === this.mode) || HORUS_MODES[0];
      const modelSpec = getModelSpec(this.model);
      const modelIconSvg = ICONS[modelSpec.icon] ? ICONS[modelSpec.icon](13) : ICONS.spark(13);

      root.innerHTML = `
        <style>${getPluginStyles()}</style>
        <div class="horus-topbar">
          <div class="horus-topbar-left">
            <span class="horus-status-dot ${this.serverOnline ? 'online' : ''}"></span>
            <div class="horus-topbar-title">${escapeHtml(session.title || 'New chat')}</div>
          </div>
          <div class="horus-topbar-actions">
            <button id="horus-tab-new" type="button" class="horus-icon-btn" title="New chat">${ICONS.plus(17)}</button>
            <button id="horus-tab-more" type="button" class="horus-icon-btn" title="Configure Horus Server">${ICONS.dots(17)}</button>
          </div>
        </div>

        <div id="horus-scroll-body" class="horus-scroll-body">
          ${session.messages.length === 0 ? `
            <div class="horus-hero">
              <div class="horus-hero-badge">${ICONS.agent(13)}<span>Horus AI Agent · v2.1</span></div>
              <h1>What should we work on?</h1>
              <p>Agent dapat membaca workspace, memikirkan solusi langkah demi langkah, dan menerapkan perubahan kode langsung di Acode.</p>
              <div class="horus-chip-row">
                <button id="horus-chip-map" type="button" class="horus-chip">${ICONS.map(14)}<span>Map the project</span></button>
                <button id="horus-chip-review" type="button" class="horus-chip">${ICONS.eye(14)}<span>Review the open file</span></button>
              </div>
              <div class="horus-conn-card">
                <div class="horus-conn-left">
                  <div class="horus-conn-icon">${ICONS.server(17)}</div>
                  <div style="min-width:0;">
                    <div class="horus-conn-title">${this.serverOnline ? 'Connected to Horus Server' : 'Horus Server'}</div>
                    <div class="horus-conn-sub">${escapeHtml(this.serverUrl)}</div>
                  </div>
                </div>
                <button id="horus-conn-cfg" type="button" class="horus-primary-btn">Configure</button>
              </div>
            </div>
          ` : session.messages.map((m, idx) => {
            if (m.role === 'user') {
              const attached = Array.isArray(m.files) ? m.files : [];
              return `
                <div class="horus-msg">
                  <div class="horus-msg-user-wrap">
                    ${attached.length > 0 ? `
                      <div class="horus-user-files">
                        ${attached.map((fp) => `<span class="horus-user-file-tag">${ICONS.file(10)}<span>${escapeHtml(fp)}</span></span>`).join('')}
                      </div>
                    ` : ''}
                    <div class="horus-msg-user">${escapeHtml(m.text)}</div>
                  </div>
                </div>
              `;
            }
            const edits = Array.isArray(m.edits) ? m.edits : [];
            const processHtml = this.renderProcessCardHtml(m.steps, m.thinking, m.elapsedSec, false, Boolean(m.showProcess));
            return `
              <div class="horus-msg" data-ai-msg-idx="${idx}">
                <div class="horus-msg-ai">
                  ${processHtml}
                  ${renderMarkdown(m.text)}
                  ${edits.length > 0 ? `
                    <div class="horus-edits-box">
                      <div class="horus-edits-header">
                        <span class="horus-edits-title">${ICONS.code(14)}<span>Proposed Changes (${edits.length} files)</span></span>
                        <button type="button" class="horus-apply-all" data-msg-idx="${idx}">${ICONS.check(12)}<span>Apply All</span></button>
                      </div>
                      ${edits.map((ed, eIdx) => `
                        <div class="horus-edit-item">
                          <span class="horus-edit-path-wrap">
                            ${ICONS.file(13)}
                            <span class="horus-edit-path">${escapeHtml(ed.path)}</span>
                          </span>
                          <div class="horus-edit-btns">
                            <button type="button" class="horus-mini-btn preview-edit" data-msg-idx="${idx}" data-edit-idx="${eIdx}">${ICONS.eye(11)}<span>Open</span></button>
                            <button type="button" class="horus-mini-btn ${ed.applied ? 'applied' : 'apply'} apply-edit" data-msg-idx="${idx}" data-edit-idx="${eIdx}">
                              ${ed.applied ? `${ICONS.check(11)}<span>Applied</span>` : '<span>Apply</span>'}
                            </button>
                          </div>
                        </div>
                      `).join('')}
                    </div>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('')}
          <div id="horus-live-slot">${this.isBusy && this.liveState ? this.renderProcessCardHtml(this.liveState.steps, this.liveState.thinking, ((Date.now() - this.liveState.startedAt) / 1000).toFixed(1), true, this.liveState.expanded !== false) : ''}</div>
        </div>

        <div class="horus-composer-wrap">
          <div id="horus-picker-slot"></div>
          ${this.attachedFiles.length > 0 ? `
            <div class="horus-attached-row">
              ${this.attachedFiles.map((af, idx) => `
                <span class="horus-att-pill">
                  ${ICONS.file(11)}
                  <span>${escapeHtml(af.path)}</span>
                  <button type="button" class="horus-rem-att" data-att-idx="${idx}">${ICONS.close(11)}</button>
                </span>
              `).join('')}
            </div>
          ` : ''}
          <div class="horus-composer">
            <textarea id="horus-composer-input" class="horus-textarea" rows="1" placeholder="Ask anything... / commands @ files">${escapeHtml(prevDraft)}</textarea>
            <div class="horus-composer-bar">
              <div class="horus-bar-left">
                <button id="horus-btn-attach" type="button" class="horus-tool-btn" title="Attach active file">${ICONS.paperclip(16)}</button>
                <button id="horus-btn-at" type="button" class="horus-tool-btn" title="Mention workspace file">${ICONS.at(16)}</button>
                <button id="horus-btn-mode" type="button" class="horus-pill-btn">${ICONS.sliders(12)}<span>${escapeHtml(modeSpec.label)}</span></button>
                <button id="horus-btn-model" type="button" class="horus-pill-btn" style="color:${modelSpec.accent};border-color:${modelSpec.border}!important;">
                  ${modelIconSvg}
                  <span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(modelSpec.name)}</span>
                  ${ICONS.chevronUp(11)}
                </button>
              </div>
              <button id="horus-btn-send" type="button" class="horus-send-btn" ${this.isBusy ? 'disabled' : ''}>${ICONS.send(15)}</button>
            </div>
          </div>
        </div>
        <div id="horus-sheet-slot"></div>
      `;

      const scrollBody = root.querySelector('#horus-scroll-body');
      if (scrollBody) scrollBody.scrollTop = scrollBody.scrollHeight;

      root.querySelector('#horus-tab-new')?.addEventListener('click', () => this.createNewSession(true));
      root.querySelector('#horus-tab-more')?.addEventListener('click', () => this.configureServerDialog());
      root.querySelector('#horus-conn-cfg')?.addEventListener('click', () => this.configureServerDialog());
      root.querySelector('#horus-chip-map')?.addEventListener('click', () => {
        void this.sendPrompt(record, 'Map and summarize this project structure and key files.');
      });
      root.querySelector('#horus-chip-review')?.addEventListener('click', () => {
        const active = this.captureActiveFile();
        if (active && !this.attachedFiles.some((x) => x.path === active.path)) {
          this.attachedFiles.push(active);
        }
        void this.sendPrompt(record, 'Review the open file for bugs, improvements, and clean structure.');
      });

      // Accordion toggle on saved AI messages' thinking/process cards
      root.querySelectorAll('[data-ai-msg-idx]').forEach((msgEl) => {
        const idx = Number(msgEl.getAttribute('data-ai-msg-idx'));
        msgEl.querySelector('[data-toggle-process]')?.addEventListener('click', () => {
          const msgObj = session.messages[idx];
          if (!msgObj) return;
          msgObj.showProcess = !msgObj.showProcess;
          this.saveSessions();
          this.renderTab(record);
        });
      });

      // Accordion toggle on live process card
      root.querySelector('#horus-live-slot [data-toggle-process]')?.addEventListener('click', () => {
        if (!this.liveState) return;
        this.liveState.expanded = this.liveState.expanded === false;
        this.updateLiveProgressDOM(record);
      });

      root.querySelectorAll('.horus-copy-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(btn.getAttribute('data-copy-code') || '');
            btn.innerHTML = `${ICONS.check(11)}<span>Copied</span>`;
            setTimeout(() => { btn.innerHTML = `${ICONS.copy(11)}<span>Copy</span>`; }, 1500);
          } catch {}
        });
      });

      root.querySelectorAll('.apply-edit').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const mIdx = Number(btn.getAttribute('data-msg-idx'));
          const eIdx = Number(btn.getAttribute('data-edit-idx'));
          const edit = session.messages[mIdx]?.edits?.[eIdx];
          if (!edit) return;
          await this.applyFileEditToWorkspace(edit.path, edit.content);
          edit.applied = true;
          this.saveSessions();
          this.renderTab(record);
          if (typeof window.toast === 'function') window.toast(`Applied ${edit.path}`);
        });
      });

      root.querySelectorAll('.preview-edit').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mIdx = Number(btn.getAttribute('data-msg-idx'));
          const eIdx = Number(btn.getAttribute('data-edit-idx'));
          const edit = session.messages[mIdx]?.edits?.[eIdx];
          if (!edit) return;
          if (typeof acode.newEditorFile === 'function') {
            acode.newEditorFile(edit.path.split('/').pop() || edit.path, { text: edit.content, render: true });
          }
        });
      });

      root.querySelectorAll('.horus-apply-all').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const mIdx = Number(btn.getAttribute('data-msg-idx'));
          const edits = session.messages[mIdx]?.edits || [];
          for (const ed of edits) {
            await this.applyFileEditToWorkspace(ed.path, ed.content);
            ed.applied = true;
          }
          this.saveSessions();
          this.renderTab(record);
          if (typeof window.toast === 'function') window.toast(`Applied ${edits.length} files to Acode!`);
        });
      });

      root.querySelectorAll('.horus-rem-att').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.getAttribute('data-att-idx'));
          this.attachedFiles.splice(idx, 1);
          this.renderTab(record);
        });
      });

      const inputEl = root.querySelector('#horus-composer-input');
      const pickerSlot = root.querySelector('#horus-picker-slot');

      const showFilePicker = async () => {
        const openFiles = (window.editorManager?.files || []).filter((f) => f && f.type !== 'page');
        const tree = await this.scanWorkspaceTree(40);
        const candidates = [
          ...openFiles.map((f) => ({ path: f.name, url: f.uri || '', isOpen: true })),
          ...tree.filter((t) => !openFiles.some((o) => o.name === t.path)).map((t) => ({ ...t, isOpen: false })),
        ];
        if (!pickerSlot) return;
        if (candidates.length === 0) {
          pickerSlot.innerHTML = `<div class="horus-picker-popup"><div class="horus-picker-item"><span>No files open or folder added in Acode.</span></div></div>`;
          return;
        }
        pickerSlot.innerHTML = `
          <div class="horus-picker-popup">
            ${candidates.slice(0, 25).map((c, idx) => `
              <div class="horus-picker-item" data-pick-idx="${idx}">
                <span class="horus-picker-item-left">
                  ${c.isOpen ? '<span class="horus-open-dot"></span>' : ICONS.file(13)}
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(c.path)}</span>
                </span>
                <span style="color:var(--muted); font-size:11px;">Attach</span>
              </div>
            `).join('')}
          </div>
        `;
        pickerSlot.querySelectorAll('.horus-picker-item').forEach((item) => {
          item.addEventListener('click', async () => {
            const c = candidates[Number(item.getAttribute('data-pick-idx'))];
            pickerSlot.innerHTML = '';
            if (!c) return;
            let content = '';
            if (c.isOpen) {
              const found = openFiles.find((f) => f.name === c.path);
              content = found?.session?.getValue?.() || this.captureActiveFile()?.content || '';
            } else if (c.url) {
              content = await this.readWorkspaceFileByUrl(c.url);
            }
            if (!this.attachedFiles.some((x) => x.path === c.path)) {
              this.attachedFiles.push({ path: c.path, uri: c.url, content });
            }
            this.renderTab(record);
          });
        });
      };

      const showSlashPicker = () => {
        if (!pickerSlot) return;
        const cmds = [
          { cmd: '/map', desc: 'Map and summarize project files' },
          { cmd: '/review', desc: 'Review currently open file' },
          { cmd: '/fix', desc: 'Find and fix bugs in active file' },
          { cmd: '/server', desc: 'Configure Horus Server URL' },
          { cmd: '/new', desc: 'Start a new chat session' },
        ];
        pickerSlot.innerHTML = `
          <div class="horus-picker-popup">
            ${cmds.map((c) => `
              <div class="horus-picker-item" data-slash="${c.cmd}">
                <span class="horus-picker-item-left">${ICONS.terminal(13)}<strong>${c.cmd}</strong></span>
                <span style="color:var(--muted); font-size:11px;">${c.desc}</span>
              </div>
            `).join('')}
          </div>
        `;
        pickerSlot.querySelectorAll('.horus-picker-item').forEach((el) => {
          el.addEventListener('click', () => {
            const cmd = el.getAttribute('data-slash');
            pickerSlot.innerHTML = '';
            if (cmd === '/server') return this.configureServerDialog();
            if (cmd === '/new') return this.createNewSession(true);
            if (inputEl) {
              inputEl.value = cmd === '/map' ? 'Map and explain this project structure.' : cmd === '/review' ? 'Review my open file carefully.' : 'Fix any bugs or issues in this file.';
              inputEl.focus();
            }
          });
        });
      };

      inputEl?.addEventListener('input', () => {
        inputEl.style.height = 'auto';
        inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + 'px';
        const v = inputEl.value;
        if (v === '/') showSlashPicker();
        else if (v.endsWith('@')) void showFilePicker();
        else if (pickerSlot) pickerSlot.innerHTML = '';
      });

      root.querySelector('#horus-btn-attach')?.addEventListener('click', () => {
        const active = this.captureActiveFile();
        if (!active) {
          if (typeof window.toast === 'function') window.toast('Buka file di editor Acode terlebih dahulu.');
          return;
        }
        if (!this.attachedFiles.some((x) => x.path === active.path)) {
          this.attachedFiles.push(active);
          this.renderTab(record);
        }
      });

      root.querySelector('#horus-btn-at')?.addEventListener('click', () => {
        if (pickerSlot?.innerHTML) pickerSlot.innerHTML = '';
        else void showFilePicker();
      });

      root.querySelector('#horus-btn-mode')?.addEventListener('click', () => {
        this.openSheet(record, 'mode');
      });

      root.querySelector('#horus-btn-model')?.addEventListener('click', () => {
        this.openSheet(record, 'model');
      });

      root.querySelector('#horus-btn-send')?.addEventListener('click', () => {
        const text = (inputEl?.value || '').trim();
        if (!text || this.isBusy) return;
        inputEl.value = '';
        void this.sendPrompt(record, text);
      });
    }

    async sendPrompt(record, text) {
      if (this.isBusy) return;
      const session = this.sessions.find((s) => s.id === record.chatId) || this.getActiveSession();

      if (session.messages.length === 0) {
        session.title = text.slice(0, 36);
      }

      const active = this.captureActiveFile();
      const filesContext = [...this.attachedFiles];
      if (active && !filesContext.some((f) => f.path === active.path)) {
        filesContext.unshift(active);
      }

      session.messages.push({
        role: 'user',
        text,
        files: filesContext.map((f) => f.path),
      });
      session.updatedAt = Date.now();
      this.isBusy = true;

      this.liveState = {
        startedAt: Date.now(),
        expanded: true,
        thinking: '',
        steps: [
          { id: 'scan', label: 'Memindai workspace Acode', status: 'running', detail: '' },
        ],
      };

      this.saveSessions();
      this.renderSidebarContent();
      this.renderTab(record);

      try {
        const folder = this.getSelectedOrPrimaryFolder();
        const tree = await this.scanWorkspaceTree(120);
        this.liveState.steps[0].status = 'done';
        this.liveState.steps[0].detail = `${tree.length} file ditemukan${folder?.title ? ` · ${folder.title}` : ''}`;

        this.liveState.steps.push({
          id: 'ctx',
          label: 'Menyiapkan konteks kode & file',
          status: 'done',
          detail: filesContext.length > 0 ? filesContext.map((f) => f.path).join(', ') : 'Tanpa file aktif',
        });

        this.liveState.steps.push({
          id: 'think',
          label: `Menjalankan ${getModelSpec(this.model).name}`,
          status: 'running',
          detail: 'Menunggu penalaran Horus Engine...',
        });
        this.updateLiveProgressDOM(record);

        const payload = {
          prompt: text,
          mode: this.mode,
          model: this.model,
          workspaceName: folder?.title || session.workspaceName,
          workspaceTree: tree.map((t) => t.path),
          filesContext: filesContext.slice(0, 8),
          filename: active?.path || 'app.js',
          code: active?.content || '',
          history: session.messages.slice(-8).map((m) => ({ role: m.role, text: m.text })),
        };

        let resultData = null;

        // 1. Prefer live streaming/polling via /api/opencode so Thinking & Process steps animate in real time
        try {
          resultData = await this.askViaOpencodeDirect(payload, record);
        } catch (ocErr) {
          // 2. Fallback to /api/acode/ask if direct /api/opencode is unavailable
          const askRes = await this.fetchJsonWithTimeout(
            `${this.serverUrl}/api/acode/ask`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            },
            65000,
          );
          if (askRes.ok && askRes.data && typeof askRes.data.explanation === 'string') {
            resultData = askRes.data;
          } else {
            throw ocErr;
          }
        }

        const elapsedSec = ((Date.now() - this.liveState.startedAt) / 1000).toFixed(1);
        const finalSteps = (resultData.steps && resultData.steps.length > 0)
          ? resultData.steps
          : this.liveState.steps.map((s) => ({ ...s, status: 'done' }));
        const finalThinking = resultData.thinking || this.liveState.thinking || '';

        this.serverOnline = true;
        session.messages.push({
          role: 'assistant',
          text: resultData.explanation || 'Selesai.',
          edits: Array.isArray(resultData.edits) ? resultData.edits : [],
          thinking: finalThinking,
          steps: finalSteps,
          elapsedSec,
          showProcess: false,
        });
      } catch (err) {
        const elapsedSec = ((Date.now() - this.liveState.startedAt) / 1000).toFixed(1);
        const errSteps = this.liveState.steps.map((s) => (s.status === 'running' ? { ...s, status: 'error', detail: err.message } : s));
        session.messages.push({
          role: 'assistant',
          text: `Gagal terhubung ke Horus Server (${this.serverUrl}): ${err.message}\n\nPastikan Horus aktif atau ketuk menu titik tiga di kanan atas untuk mengatur URL server.`,
          edits: [],
          thinking: this.liveState.thinking || '',
          steps: errSteps,
          elapsedSec,
          showProcess: true,
        });
      } finally {
        this.isBusy = false;
        this.liveState = null;
        this.saveSessions();
        this.renderSidebarContent();
        this.renderTab(record);
      }
    }

    async askViaOpencodeDirect(payload, record) {
      const sesRes = await this.fetchJsonWithTimeout(
        `${this.serverUrl}/api/opencode/session`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: `Acode: ${payload.workspaceName || payload.filename || 'Agent'}` }),
        },
        15000,
      );
      if (!sesRes.ok || !sesRes.data?.id) {
        throw new Error(sesRes.data?.error || `Session HTTP ${sesRes.status}`);
      }
      const sessionId = sesRes.data.id;

      const modelMap = {
        'horus/lite': { providerID: 'opencode', modelID: 'nemotron-3.5-lightning-free' },
        'horus/coder': { providerID: 'opencode', modelID: 'deepseek-v4.1-flash-free' },
        'horus/analyst': { providerID: 'opencode', modelID: 'nemotron-3.5-super-vl-free' },
        'horus/auto': { providerID: 'opencode', modelID: 'deepseek-v4.1-flash-free' },
      };
      const chosenModel = modelMap[payload.model] || { providerID: 'opencode', modelID: 'deepseek-v4.1-flash-free' };

      const systemPrompt =
        payload.mode === 'ask'
          ? 'You are Horus AI Agent inside Acode (Android IDE). Think step-by-step concisely, then answer clearly in the user language based on workspace and open files.'
          : payload.mode === 'plan'
            ? 'You are Horus AI Agent in Planning mode inside Acode (Android IDE). Write a crisp implementation plan in the user language.'
            : 'You are Horus AI Agent inside Acode (Android IDE). Think through the architecture briefly, then for any file edits or new files, ALWAYS output them inside:\n```acode-file:path/to/file.ext\n<full updated file content>\n```\nDo not use external bash/write tools; return complete file code inside ```acode-file:...``` blocks so Acode applies them straight to the Android workspace.';

      const blocks = [];
      if (payload.workspaceName || payload.workspaceTree?.length) {
        blocks.push(`Workspace: ${payload.workspaceName || 'Open Project'}\nFiles:\n${(payload.workspaceTree || []).join('\n')}`);
      }
      if (payload.filesContext?.length) {
        for (const f of payload.filesContext) {
          blocks.push(`--- FILE: ${f.path} ---\n${String(f.content || '').slice(0, 16000)}`);
        }
      }
      if (payload.history?.length) {
        blocks.push(
          '--- RECENT CHAT ---\n' +
            payload.history.map((h) => `${h.role === 'user' ? 'User' : 'Horus'}: ${String(h.text || '').slice(0, 900)}`).join('\n'),
        );
      }

      const userText = [blocks.join('\n\n'), `User Request:\n${payload.prompt}`].filter(Boolean).join('\n\n');

      const promptRes = await this.fetchJsonWithTimeout(
        `${this.serverUrl}/api/opencode/session/${sessionId}/prompt_async`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: chosenModel,
            system: systemPrompt,
            parts: [{ type: 'text', text: userText }],
          }),
        },
        15000,
      );
      if (!promptRes.ok) {
        throw new Error(promptRes.data?.error || `Prompt HTTP ${promptRes.status}`);
      }

      const started = Date.now();
      let assistantText = '';
      let reasoningText = '';
      const baseSteps = this.liveState ? this.liveState.steps.slice(0, 2) : [];

      while (Date.now() - started < 65000) {
        const msgRes = await this.fetchJsonWithTimeout(
          `${this.serverUrl}/api/opencode/session/${sessionId}/message`,
          {},
          10000,
        );
        const msgs = Array.isArray(msgRes.data) ? msgRes.data : [];
        const last = msgs[msgs.length - 1];

        if (last && last.info?.role === 'assistant') {
          const parts = Array.isArray(last.parts) ? last.parts : [];
          reasoningText = parts
            .filter((p) => p.type === 'reasoning')
            .map((p) => p.text || '')
            .join('\n')
            .trim();

          const rawText = parts
            .filter((p) => p.type === 'text')
            .map((p) => p.text || '')
            .join('\n');

          // Also extract inline <think>...</think> if model used inline tags
          const thinkMatch = rawText.match(/<think>([\s\S]*?)(?:<\/think>|$)/i);
          if (thinkMatch && !reasoningText) {
            reasoningText = thinkMatch[1].trim();
          }

          const toolSteps = parts
            .filter((p) => p.type === 'tool')
            .map((p, idx) => ({
              id: `tool_${idx}`,
              label: `Proses: ${p.tool || 'tool'}`,
              status: p.state?.status === 'error' ? 'error' : p.state?.status === 'completed' ? 'done' : 'running',
              detail: p.state?.title || '',
            }));

          const isDone = Boolean(last.info?.time?.completed);
          const mergedSteps = [
            ...baseSteps,
            {
              id: 'think',
              label: `Penalaran ${getModelSpec(payload.model).name}`,
              status: isDone || rawText.length > 0 ? 'done' : 'running',
              detail: reasoningText ? `${reasoningText.length} karakter penalaran` : 'Menganalisa permintaan...',
            },
            ...toolSteps,
            {
              id: 'compose',
              label: payload.mode === 'build' ? 'Menyusun kode & file perubahan' : 'Menyusun jawaban',
              status: isDone ? 'done' : rawText.length > 0 ? 'running' : 'running',
              detail: rawText.length > 0 ? `${rawText.length} karakter dihasilkan` : '',
            },
          ];

          if (this.liveState) {
            this.liveState.thinking = reasoningText;
            this.liveState.steps = mergedSteps;
            this.updateLiveProgressDOM(record);
          }

          if (isDone) {
            assistantText = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 420));
      }

      if (!assistantText) {
        throw new Error('Timeout menunggu respon Horus AI.');
      }

      const edits = [];
      const acodeRe = /```(?:acode-file|[a-zA-Z0-9_-]+):([^\r\n]+)\r?\n([\s\S]*?)```/g;
      let m;
      while ((m = acodeRe.exec(assistantText)) !== null) {
        const filePath = m[1].trim().replace(/^\.\//, '');
        const fileContent = m[2].replace(/\n$/, '');
        if (filePath) edits.push({ path: filePath, content: fileContent, action: 'write' });
      }

      if (edits.length === 0 && payload.mode === 'build') {
        const codeMatch = assistantText.match(/```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)```/);
        if (codeMatch && codeMatch[1].trim()) {
          const hinted = (payload.prompt + '\n' + assistantText).match(
            /\b([a-zA-Z0-9_./-]+\.(?:html|css|js|jsx|ts|tsx|json|py|md|vue|svelte))\b/i,
          );
          edits.push({
            path: hinted?.[1]?.replace(/^\.\//, '') || payload.filename || 'app.js',
            content: codeMatch[1].trim(),
            action: 'write',
          });
        }
      }

      const finalSteps = this.liveState
        ? this.liveState.steps.map((s) => ({
            ...s,
            status: 'done',
            detail: s.id === 'compose' && edits.length > 0 ? `${edits.length} file siap diterapkan` : s.detail,
          }))
        : [];

      const explanation =
        assistantText.replace(/```(?:acode-file|[a-zA-Z0-9_-]+):[^\r\n]+\r?\n[\s\S]*?```/g, '').trim() ||
        'Perubahan siap diterapkan ke workspace Acode Anda.';

      return {
        explanation,
        edits,
        thinking: reasoningText,
        steps: finalSteps,
      };
    }
  }

  if (typeof acode !== 'undefined') {
    const pluginInstance = new HorusAiAgentPlugin();
    acode.setPluginInit(PLUGIN_ID, (baseUrl, $page, options) => {
      void pluginInstance.init(baseUrl, $page, options);
    });
    acode.setPluginUnmount(PLUGIN_ID, () => {
      pluginInstance.destroy();
    });
  }
})();

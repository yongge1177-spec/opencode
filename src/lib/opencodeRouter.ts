export interface SlotAssignmentRule {
  slotId: number;
  slug: string;
  name: string;
  keywords: string[];
}

export const SLOT_ROUTER_RULES: SlotAssignmentRule[] = [
  {
    slotId: 3,
    slug: 'backend',
    name: 'OpenCode 03 · Backend',
    keywords: ['backend', 'server', 'node', 'express', 'database', 'sql', 'firestore', 'api', 'route', 'endpoint', 'auth', 'jwt'],
  },
  {
    slotId: 2,
    slug: 'frontend',
    name: 'OpenCode 02 · Frontend',
    keywords: ['frontend', 'ui', 'ux', 'react', 'tailwind', 'component', 'css', 'html', 'landing', 'design', 'modal', 'sidebar'],
  },
  {
    slotId: 4,
    slug: 'mobile',
    name: 'OpenCode 04 · Mobile',
    keywords: ['acode', 'android', 'apk', 'capacitor', 'mobile', 'kotlin', 'gradle', 'phone', 'touch'],
  },
  {
    slotId: 5,
    slug: 'auditor',
    name: 'OpenCode 05 · Auditor',
    keywords: ['debug', 'fix', 'error', 'bug', 'review', 'audit', 'test', 'lint', 'broken', 'gagal'],
  },
  {
    slotId: 8,
    slug: 'security',
    name: 'OpenCode 08 · Security',
    keywords: ['security', 'secure', 'oauth', 'token', 'crypt', 'hash', 'permission', 'rules', 'firewall'],
  },
  {
    slotId: 9,
    slug: 'cli',
    name: 'OpenCode 09 · CLI & Build',
    keywords: ['build', 'script', 'cli', 'npm', 'deploy', 'vite', 'compile', 'bundle', 'config'],
  },
];

export function determineSlotForPrompt(promptText: string): { slotId: number; name: string } {
  const text = promptText.toLowerCase();
  for (const rule of SLOT_ROUTER_RULES) {
    for (const kw of rule.keywords) {
      if (text.includes(kw)) {
        return { slotId: rule.slotId, name: rule.name };
      }
    }
  }
  return { slotId: 1, name: 'OpenCode 01 · Core' };
}

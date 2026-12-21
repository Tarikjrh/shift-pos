import fs from 'node:fs';
import path from 'node:path';
import { it, expect, describe } from 'vitest';

import { cspDirectives, contentSecurityPolicy } from './content-security-policy.js';

const vercel = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'));
const header = (key) =>
  vercel.headers.find((h) => h.source === '/(.*)').headers.find((h) => h.key === key)?.value;

describe('content security policy', () => {
  it('vercel.json sends the same policy as the module', () => {
    expect(header('Content-Security-Policy')).toBe(contentSecurityPolicy({ web: true }));
  });

  it('runs only our own scripts: no inline scripts, no eval', () => {
    for (const web of [true, false]) {
      const scripts = cspDirectives({ web })['script-src'];
      expect(scripts).toContain("'self'");
      expect(scripts).not.toContain("'unsafe-inline'");
      expect(scripts).not.toContain("'unsafe-eval'");
      expect(cspDirectives({ web })['object-src']).toEqual(["'none'"]);
    }
  });

  it('frames are refused on the web; the desktop policy has no header-only directives', () => {
    expect(cspDirectives({ web: true })['frame-ancestors']).toEqual(["'none'"]);
    expect(cspDirectives()['frame-ancestors']).toBeUndefined();
    expect(header('X-Frame-Options')).toBe('DENY');
    expect(header('X-Content-Type-Options')).toBe('nosniff');
  });
});

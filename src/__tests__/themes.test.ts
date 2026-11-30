import { describe, expect, it } from 'vitest';
import { contrast, THEMES } from '../theme/themes';

describe('theme contrast (WCAG AA 4.5:1 for text)', () => {
  for (const t of THEMES) {
    it(`${t.name} meets AA for key text pairs`, () => {
      const k = t.tokens;
      const pairs: [string, string, string][] = [
        ['text/surface', k.text, k.surface],
        ['text/raised', k.text, k['surface-raised']],
        ['text/sunken', k.text, k['surface-sunken']],
        ['muted/surface', k['text-muted'], k.surface],
        ['muted/raised', k['text-muted'], k['surface-raised']],
        ['muted/sunken', k['text-muted'], k['surface-sunken']],
        ['on-primary/primary-strong', k['on-primary'], k['primary-strong']],
        ['titlebar/from', k['on-titlebar'], k['titlebar-from']],
        ['titlebar/to', k['on-titlebar'], k['titlebar-to']],
        ['danger/surface', k.danger, k.surface],
      ];
      for (const [name, fg, bg] of pairs) {
        expect(contrast(fg, bg), `${t.id} ${name} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
  it('offers at least Bubblegum, Silver Cyber and Minimal', () => {
    expect(THEMES.map((t) => t.id)).toEqual(expect.arrayContaining(['bubblegum', 'silver', 'minimal']));
  });
});

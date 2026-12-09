import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../../src/app/globals.css', import.meta.url), 'utf8');
const pairs = [
  ['foreground', 'background'],
  ['foreground', 'card'],
  ['muted-foreground', 'card'],
  ['primary', 'card'],
  ['primary-foreground', 'primary'],
  ...['info', 'success', 'warning', 'danger', 'learning'].map((tone) => [
    tone + '-ink',
    tone + '-surface',
  ]),
];

function luminance(hex) {
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
    const value = Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
    return sum + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  }, 0);
}

test('workspace text tokens meet 4.5:1 in both themes', () => {
  for (const theme of [':root', '.dark']) {
    const rules = css.slice(css.indexOf(theme + ' {')).split('}')[0];
    const values = Object.fromEntries(
      [...rules.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, key, value]) => [key, value]),
    );
    for (const [text, surface] of pairs) {
      const levels = [luminance(values[text]), luminance(values[surface])];
      const contrast = (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
      assert.ok(
        contrast >= 4.5,
        theme + ' ' + text + ' on ' + surface + ' has ' + contrast.toFixed(2),
      );
    }
  }
});

// WCAG contrast maths and the deterministic nudge that keeps every emitted token colour at AA (4.5:1)
// against both the code background and the tinted (highlighted-range) background of its theme.

export type Mode = 'light' | 'dark';
export interface ThemeSurface { bg: string; bgTint: string; fg: string }
export interface CodeTheme { light: ThemeSurface; dark: ThemeSurface }

export const AA = 4.5;

export function parseHex(hex: string): [number, number, number, number] {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(h)) throw new Error(`Not a hex colour: ${hex}`);
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
}

export function toHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** Lower-case #rrggbb; alpha is flattened onto `over`. */
export function normalizeHex(hex: string, over: string): string {
  const [r, g, b, a] = parseHex(hex);
  if (a >= 1) return toHex(r, g, b);
  const [br, bg, bb] = parseHex(over);
  return toHex(r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a));
}

export function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255];
}

export function passes(color: string, surface: ThemeSurface): boolean {
  return contrast(color, surface.bg) >= AA && contrast(color, surface.bgTint) >= AA;
}

const STEP = 0.005;

/**
 * Returns `color` unchanged when it already reaches AA on both backgrounds. Otherwise walks HSL
 * lightness in fixed 0.5% steps (darker in light mode, lighter in dark mode), keeping hue and
 * saturation, and returns the first colour that passes. Pure and deterministic.
 */
export function nudge(color: string, surface: ThemeSurface, mode: Mode): string {
  const start = normalizeHex(color, surface.bg);
  if (passes(start, surface)) return start;
  const [r, g, b] = parseHex(start);
  const [h, s, l0] = rgbToHsl(r, g, b);
  const dir = mode === 'light' ? -1 : 1;
  for (let l = l0 + dir * STEP; l >= -STEP && l <= 1 + STEP; l += dir * STEP) {
    const candidate = toHex(...hslToRgb(h, s, Math.max(0, Math.min(1, l))));
    if (passes(candidate, surface)) return candidate;
  }
  // Unreachable for sane backgrounds: black on a light surface / white on a dark one always passes.
  const last = mode === 'light' ? '#000000' : '#ffffff';
  if (!passes(last, surface)) throw new Error(`No ${mode} colour reaches AA on ${surface.bg} / ${surface.bgTint}`);
  return last;
}

/** Build assertion: throws when any colour fails AA on its theme. */
export function assertContrast(colors: Iterable<string>, surface: ThemeSurface, mode: Mode): void {
  const failing: string[] = [];
  for (const c of colors) {
    if (!passes(c, surface)) failing.push(`${c} (${contrast(c, surface.bg).toFixed(2)} on bg, ${contrast(c, surface.bgTint).toFixed(2)} on bgTint)`);
  }
  if (failing.length) throw new Error(`Contrast assertion failed for ${mode} theme: ${failing.join('; ')}`);
}

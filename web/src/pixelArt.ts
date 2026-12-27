import type { Settings } from './settings'

type Theme = Settings['theme']
export type PixelScene = 'hills' | 'ship' | 'cabin' | 'nook' | 'clouds'

/** Background, text and accent colour of each theme. */
const TONE: Record<Theme, { b: string; t: string; a: string }> = {
  charcoal: { b: '#17181A', t: '#EFF0F1', a: '#7F8FA8' },
  plum: { b: '#1F1420', t: '#F4EFF4', a: '#B06FB8' },
  espresso: { b: '#1E1712', t: '#F4F0EC', a: '#C08A5A' },
  teal: { b: '#0D2127', t: '#EDF4F5', a: '#4FA3B5' },
  soft: { b: '#F6F7F9', t: '#1A1D23', a: '#6F9CC8' },
};
const mix = (a: string, b: string, k: number) => {
  const v = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const p = v(a), q = v(b);
  return 'rgb(' + p.map((x, i) => Math.round(x + (q[i] - x) * k)).join() + ')';
};

/** Draws one pixel scene. Ground is anchored to the bottom right, the moon and stars to the top. */
export function draw(g: CanvasRenderingContext2D, W: number, H: number, name: PixelScene, theme: Theme, thumb: boolean) {
  const { b, t, a } = TONE[theme], day = theme === 'soft';
  const M = (c: string, k: number) => mix(b, c, k);
  const drop = thumb ? 0 : { hills: 0, ship: 18, cabin: 18, nook: 14, clouds: 0 }[name];
  const dy = H - 105 + drop, dx = W - 160;
  const R = (x: number, y: number, w: number, h: number, c: string) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };
  const r = (x: number, y: number, w: number, h: number, c: string) => R(x + dx, y + dy, w, h, c);
  const sky = (bottom: number, ks: number[]) => {
    const s = bottom / ks.length;
    ks.forEach((k, i) => {
      const y = Math.round(i * s);
      R(0, y, W, Math.ceil(s) + 1, M(a, k));
      if (i) for (let x = 0; x < W; x += 2) { R(x, y - 1, 1, 1, M(a, k)); if (x % 4) R(x + 1, y - 3, 1, 1, M(a, k)); }
    });
  };
  const stars = (y: number) => { if (!day) for (let i = 0; i < W * y / 190; i++) R((i * 67 + i * i * 3) % W, (i * 29 + i * i) % y, 1, 1, M(t, i % 4 ? 0.45 : 0.9)); };
  const disc = (cx: number, cy: number, n: number, c: string) => { for (let y = -n; y <= n; y++) { const w = Math.round(Math.sqrt(n * n - y * y)); R(cx - w, cy + y, w * 2, 1, c); } };
  const moon = day ? '#F2C14E' : '#F3E7B8';
  const moonAt = (x = 0, y = 0, n = 0) => { if (thumb) disc(x + dx, y + dy, n, moon); else disc(Math.round(W * 0.56), 15, 9, moon); };
  const hill = (f: (x: number) => number, c: string) => { for (let x = -dx; x < 160; x += 2) { const y = Math.round(f(x) / 2) * 2; r(x, y, 2, H, c); } };
  const tree = (x: number, y: number, s: number, c: string) => { for (let i = 0; i < s; i++) { const w = 1 + 2 * Math.floor((i % 4) * 0.7 + i * 0.28); r(x - (w - 1) / 2, y - s + i, w, 1, c); } r(x, y, 1, 3, c); };
  const row = (step: number, f: (x: number, i: number) => void) => { for (let i = 0, x = -Math.ceil(dx / step) * step; x < 160; x += step, i++) f(x, i); };
  if (name === 'hills') {
    sky(dy + 80, [0.06, 0.1, 0.15, 0.2, 0.28, 0.36]); stars(dy + 55); moonAt(136, 24, 10);
    hill((x) => 66 + 7 * Math.sin(x / 17) + 4 * Math.sin(x / 7), M(a, 0.5));
    hill((x) => 80 + 5 * Math.sin(x / 21 + 2), M(a, day ? 0.68 : 0.24));
    row(12, (x, i) => tree(x + 6 + (i * 3) % 4, 93 + (i * 5) % 6, 14 + (i * 7) % 9, M(a, day ? 0.85 : 0.1)));
    hill((x) => 95 + 2 * Math.sin(x / 9), M(a, day ? 0.85 : 0.1));
  }
  if (name === 'ship') {
    const ice = day ? '#A9C8E2' : '#8FB4CC', floe = day ? '#C2DAEC' : '#C9DDE8', hull = day ? '#5A4636' : '#2A1D16';
    sky(dy + 68, [0.08, 0.13, 0.18, 0.25, 0.32]); stars(dy + 48); moonAt(98, 20, 6);
    hill((x) => 68 - Math.max(0, 18 - Math.abs(x - 60) * 0.7) - Math.max(0, 24 - Math.abs(x - 104)) - Math.max(0, 20 - Math.abs(x - 14) * 0.6), M(ice, 0.55));
    r(-dx, 68, W, H, M(a, 0.45));
    r(118, 70, 36, 3, hull); r(120, 73, 32, 3, hull); r(124, 76, 24, 2, hull);
    r(128, 40, 1, 30, hull); r(138, 34, 1, 36, hull); r(147, 42, 1, 28, hull);
    [[124, 44, 9], [133, 39, 11], [143, 46, 9]].forEach(([x, y, w]) => { r(x, y, w, 9, M('#E8DCC0', day ? 1 : 0.8)); r(x - 1, y + 11, w + 2, 10, M('#D9C9A6', day ? 1 : 0.7)); });
    r(138, 32, 5, 2, '#B5523B'); r(131, 71, 2, 1, '#FFD166'); r(140, 71, 2, 1, '#FFD166');
    [82, 90, 98].forEach((y, n) => row(58, (x, i) => { const w = 28 + (i * 17 + n * 9) % 22; r(x + n * 19, y, w, 3, M(floe, 0.85)); r(x + n * 19 + 2, y + 3, w - 4, 2, M(ice, 0.7)); }));
  }
  if (name === 'cabin') {
    const wood = day ? '#8A5A3C' : '#5C3A28', leaf = '#2F6B52';
    sky(dy + 62, [0.1, 0.16, 0.23, 0.32, 0.42]); stars(dy + 38); moonAt(100, 18, 6);
    hill((x) => 56 + 6 * Math.sin(x / 15), M(a, 0.52));
    row(10, (x, i) => tree(x + 4, 66, 13 + (i * 5) % 10, M(leaf, day ? 0.75 : 0.42)));
    r(-dx, 66, W, 5, M(leaf, day ? 0.85 : 0.55));
    r(124, 50, 26, 17, wood); for (let y = 52; y < 67; y += 3) r(124, y, 26, 1, mix(wood, '#000000', 0.25));
    for (let i = 0; i < 8; i++) r(121 + i * 2, 49 - i, 32 - i * 4, 1, '#7A2E3A');
    r(143, 38, 4, 8, '#4A3A38'); r(144, 33, 3, 2, M(t, 0.35)); r(147, 29, 4, 2, M(t, 0.25)); r(151, 25, 5, 2, M(t, 0.16));
    r(129, 55, 6, 6, '#FFD166'); r(140, 56, 6, 11, '#2A1A14');
    r(-dx, 71, W, H, M(a, 0.34));
    for (let i = 0; i < W / 5; i++) r(-dx + (i * 37 + i * i) % W, 74 + (i * 11) % 30, 8 + (i * 3) % 8, 1, M(a, 0.55));
    [74, 78, 82, 86].forEach((y, i) => r(128 + i % 2, y, 8 - i, 1, M('#FFD166', 0.75)));
    row(34, (x, n) => { for (let i = 0; i < 9; i++) r(x + i * 2, 86 - (i * 7 + n * 3) % 9, 1, 24, M(leaf, day ? 0.8 : 0.6)); });
  }
  if (name === 'nook') {
    const wood = day ? '#A9764E' : '#5E3D2A', cat = day ? '#3A3438' : '#0D0B0E';
    const spines = ['#C9A24B', '#2F5D50', '#8FA7B8', '#7A2E3A', '#2C4F7C', '#B5523B', '#D8D3C4', '#5B4A6E'];
    R(0, 0, W, H, M(a, 0.14)); for (let x = 0; x < W; x += 8) R(x, 0, 1, H, M(a, 0.19));
    r(-dx, 84, W, H, mix(wood, b, 0.35)); for (let y = 89; y < 125; y += 5) r(-dx, y, W, 1, mix(wood, b, 0.55));
    r(118, 10, 34, 40, wood); r(120, 12, 30, 36, M(a, 0.5));
    if (!day) [[124, 17], [131, 30], [145, 38], [128, 41]].forEach(([x, y]) => r(x, y, 1, 1, '#FFFFFF'));
    disc(142 + dx, 21 + dy, 4, moon); r(134, 12, 2, 36, wood); r(120, 29, 30, 2, wood); r(115, 50, 40, 3, wood);
    r(122, 42, 9, 8, cat); r(120, 37, 7, 6, cat); r(120, 35, 2, 2, cat); r(125, 35, 2, 2, cat); r(131, 47, 6, 2, cat); r(136, 44, 1, 4, cat); r(121, 39, 1, 1, '#FFD166'); r(124, 39, 1, 1, '#FFD166');
    const from = thumb ? 64 : -dx + 46; r(from, 60, 160 - from, 3, wood); r(from, 84, 160 - from, 3, wood);
    for (let x = from + 2, i = 0; x < 154; i++) { const w = 4 + (i * 3) % 4, h = 13 + (i * 5) % 7; r(x, 84 - h, w, h, spines[i % 8]); r(x + 1, 86 - h, Math.max(1, w - 2), 1, '#F0D58C'); x += w + 1; }
    r(98, 57, 10, 3, '#7A5A34'); r(102, 48, 2, 9, '#7A5A34'); r(97, 41, 12, 7, '#FFD166'); r(95, 46, 16, 2, '#F0B84E');
  }
  if (name === 'clouds') {
    sky(H, [0.08, 0.12, 0.16, 0.21, 0.26, 0.31, 0.36, 0.4]); stars(Math.round(H * 0.6)); if (!thumb) moonAt();
    const n = thumb ? 8 : 26;
    for (let i = 0; i < n; i++) {
      const x = (i * 61 + 12) % (W + 20) - 14, y = Math.round((i + 0.6) * (H - 6) / n), k = 0.25 + 0.4 * y / H;
      const c = day ? '#FFFFFF' : M(t, k * 0.55), d = day ? M(a, 0.3) : M(t, k * 0.32);
      R(x + 6, y, 10, 3, c); R(x + 3, y + 3, 20, 3, c); R(x, y + 6, 28, 4, c); R(x + 2, y + 10, 24, 1, d);
    }
  }
}

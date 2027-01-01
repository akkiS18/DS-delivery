/**
 * A phone number as a QR code: the phone's camera reads it and offers to call (owner decision 2026-12-30). Byte mode, error level L, mask 0;
 * version 1 holds "tel:+998XXXXXXXXX" exactly (17 bytes), version 2 everything the server accepts as a phone. Made here, so no number leaves the computer.
 */
const VERSIONS = [{ size: 21, data: 19, ec: 7, max: 17 }, { size: 25, data: 34, ec: 10, max: 32 }] as const;

const EXP: number[] = [], LOG: number[] = [];
for (let i = 0, v = 1; i < 255; i++) { EXP[i] = v; LOG[v] = i; v <<= 1; if (v > 255) v ^= 285; }
const mul = (a: number, b: number): number => (a && b ? EXP[(LOG[a]! + LOG[b]!) % 255]! : 0);

export function errorBytes(data: number[], count: number): number[] {
  let gen = [1];
  for (let i = 0; i < count; i++) {
    const next: number[] = Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => { next[j]! ^= c; next[j + 1]! ^= mul(c, EXP[i]!); });
    gen = next;
  }
  const rest = [...data, ...Array<number>(count).fill(0)];
  for (let i = 0; i < data.length; i++) { const c = rest[i]!; if (c) gen.forEach((g, j) => { rest[i + j]! ^= mul(g, c); }); }
  return rest.slice(data.length);
}

/** true = dark. null when the text does not fit. */
export function qrMatrix(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)];
  const v = VERSIONS.find(x => bytes.length <= x.max);
  if (!v) return null;
  const bin = (n: number): string => n.toString(2).padStart(8, '0');
  let bits = `0100${bin(bytes.length)}${bytes.map(bin).join('')}0000`.slice(0, v.data * 8);
  while (bits.length % 8) bits += '0';
  const data = (bits.match(/.{8}/g) ?? []).map(b => parseInt(b, 2));
  for (let i = 0; data.length < v.data; i++) data.push(i % 2 ? 17 : 236);
  const stream = [...data, ...errorBytes(data, v.ec)].map(bin).join('');

  const n = v.size;
  const m: Array<Array<boolean | null>> = Array.from({ length: n }, () => Array<boolean | null>(n).fill(null));
  const finder = (row: number, col: number): void => {
    for (let i = -1; i < 8; i++) for (let j = -1; j < 8; j++) {
      const y = row + i, x = col + j;
      if (y < 0 || x < 0 || y >= n || x >= n) continue;
      const d = Math.max(Math.abs(i - 3), Math.abs(j - 3));
      m[y]![x] = d === 3 || d <= 1;
    }
  };
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
  if (n === 25) for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) m[18 + i]![18 + j] = Math.max(Math.abs(i), Math.abs(j)) !== 1;
  for (let i = 8; i < n - 8; i++) { m[6]![i] = i % 2 === 0; m[i]![6] = i % 2 === 0; }
  m[n - 8]![8] = true;
  const format = '111011111000100'; // level L, mask 0
  for (let i = 0; i < 15; i++) {
    const on = format[i] === '1';
    if (i < 6) m[8]![i] = on; else if (i === 6) m[8]![7] = on; else if (i === 7) m[8]![8] = on; else if (i === 8) m[7]![8] = on; else m[14 - i]![8] = on;
    if (i < 7) m[n - 1 - i]![8] = on; else m[8]![n - 15 + i] = on;
  }
  let k = 0, up = true;
  for (let x = n - 1; x > 0; x -= 2) {
    if (x === 6) x--;
    for (let t = 0; t < n; t++) {
      const y = up ? n - 1 - t : t;
      for (const c of [x, x - 1]) if (m[y]![c] === null) m[y]![c] = (stream[k++] === '1') !== ((y + c) % 2 === 0);
    }
    up = !up;
  }
  return m.map(r => r.map(Boolean));
}

/** SVG path of the dark squares, one unit each. */
export function qrPath(m: boolean[][]): string {
  let p = '';
  m.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      const from = x;
      while (row[x]) x++;
      p += `M${from} ${y}h${x - from}v1h${from - x}z`;
    }
  });
  return p;
}

/** The parts of a bubble slide (owner pick 2026-12-23): a big name, a small line, one of the ready colours, the dish on a transparent ground. */

/** Ready colours only: the app knows a readable text colour for each of them. Keep equal to the DB CHECK "Banner_tone_check" and `.bub-<tone>` in the Mini App. */
export const BANNER_TONES = ['BROWN', 'AMBER', 'BLUE', 'GREEN', 'PURPLE', 'LIME', 'RED'] as const;
export type BannerTone = (typeof BANNER_TONES)[number];
export const isBannerTone = (t: string | null | undefined): t is BannerTone => BANNER_TONES.includes(t as BannerTone);

export const HEADLINE_MAX = 18;
export const SUBLINE_MAX = 24;

/** One line of slide text: spaces tidied, '' = nothing. Too long is refused, never cut: the slide has room for one line. */
export function cleanLine(text: string, max: number): string | null {
  const s = text.trim().replace(/\s+/g, ' ');
  if (s.length > max) throw new Error('MATN_UZUN');
  return s || null;
}

/**
 * True when the picture can be see-through: a PNG with an alpha channel, or an extended WebP with its alpha flag. A photo with a solid ground
 * (every JPEG) would show as a box inside the slide, so it is refused.
 */
export function hasAlpha(b: Buffer): boolean {
  if (b.length > 26 && b.readUInt32BE(0) === 0x89504e47) return b[25] === 4 || b[25] === 6 || b.includes('tRNS', 26, 'latin1');
  if (b.length > 25 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = b.toString('latin1', 12, 16);
    if (chunk === 'VP8X') return (b[20]! & 0x10) !== 0;
    if (chunk === 'VP8L') return (b[24]! & 0x10) !== 0;
  }
  return false;
}

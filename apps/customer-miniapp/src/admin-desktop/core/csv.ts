/**
 * A table for Excel: ";" and a byte order mark, because Excel of a Russian or Uzbek Windows splits columns only by ";" and guesses the letters wrong without the mark.
 * A cell that starts like a formula (a customer may call themselves "=1+1") is shown as text.
 */
const cell = (v: string | number | null): string => {
  if (v === null) return '';
  if (typeof v === 'number') return String(v);
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: ReadonlyArray<ReadonlyArray<string | number | null>>): string => `\uFEFF${rows.map(r => r.map(cell).join(';')).join('\r\n')}\r\n`;

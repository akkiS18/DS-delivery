/** Line icons of the approved mockup (24 x 24, one stroke). */
const P = {
  map: 'M9 4 3 6.5v13L9 17l6 2.5 6-2.5V4l-6 2.5L9 4zM9 4v13M15 6.5v13', chat: 'M4 5h16v11H9l-5 4V5z', list: 'M5 4h14v16H5zM9 9h6M9 13h6',
  bag: 'M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.500V7M5 7h14v13H5zM5 12h14', shop: 'M4 10v10h16V10M3 10l2-6h14l2 6M3 10h18M10 20v-5h4v5',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c1-4 4-5.500 8-5.500s7 1.500 8 5.500', gear: 'M4 7h8M18 7h2M4 17h2M12 17h8M15 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM9 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4.500 4.500', x: 'M6 6l12 12M18 6 6 18', phone: 'M6 3h3l1.500 5-2 1.500a12 12 0 0 0 6 6l1.500-2 5 1.500v3a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z',
  pin: 'M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', check: 'M5 12.500 10 17.500 19.500 7',
  bell: 'M6 17V11a6 6 0 1 1 12 0v6l1.500 2h-15L6 17zM10 21h4', pot: 'M5 10h14v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-8zM3 10h18M9 6c0-1.500 1.500-1.500 1.500-3M13.500 6c0-1.500 1.500-1.500 1.500-3',
  car: 'M4 16v-4l2-5h12l2 5v4M4 16h16M4 16v2.500M20 16v2.500M7 13h1M16 13h1', walk: 'M13 5.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3zM12 8l-2 6 3 3 1 5M10 14l-3 7M12 8l4 3 2.500-.5M12 8 8.500 10 8 13',
  card: 'M3 6h18v12H3zM3 10h18', chart: 'M4 20h16M7 20v-7M12 20V5M17 20v-10', undo: 'M8 5 4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11h-4', layers: 'M12 3 3 8l9 5 9-5-9-5zM3 13l9 5 9-5', send: 'M4 12 20 4l-5 16-3.500-6.500L4 12z', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  more: 'M5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM19 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z', warn: 'M12 4 2.500 20h19L12 4zM12 10v4.500M12 17.200v.01', min: 'M6 12h12', max: 'M6 6h12v12H6z',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', left: 'M14.500 6 8.500 12l6 6', right: 'M9.500 6l6 6-6 6', down: 'M6 9.500l6 6 6-6', calendar: 'M4 6h16v14H4zM4 10.500h16M8 3.500V7M16 3.500V7', file: 'M6 3h8l4 4v14H6zM14 3v4.500h4',
  pen: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4', key: 'M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM11 12l8-8M16 7l3 3', picture: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.500 9.500v.01', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', bolt: 'M13 3 5 14h6l-1 7 8-11h-6l1-7z', tag: 'M4 4h8l8 8-8 8-8-8V4zM8.500 8.500v.01', up: 'M6 14.500l6-6 6 6',
  star: 'M12 4l2.500 5.200 5.500.800-4 4 1 5.600-5-2.700-5 2.700 1-5.600-4-4 5.500-.800z',
} as const;
export type IconName = keyof typeof P;
export const iconPath = (n: IconName): string => P[n];
export const Icon = ({ n, s = 20, w = 1.8 }: { n: IconName; s?: number; w?: number }): JSX.Element => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
);

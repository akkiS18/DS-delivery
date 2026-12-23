import type { ReactNode } from 'react';

/**
 * The tab bar's own icons, drawn as one family (owner 2026-12-23: the stock ones looked cheap): the same round corners, one line weight, one height.
 * Idle = a fine line with a breath of fill; current = the solid shape with its detail cut out in the colour of the pill. Colours: `.ti-*` in styles.css.
 */
export type TabIconName = 'home' | 'orders' | 'support' | 'profile';

/** `body` is filled when current; `cut` is the detail inside it; `line` stays a line in both states (the bag's handle). */
const SHAPES: Record<TabIconName, { body: ReactNode; cut?: ReactNode; line?: ReactNode }> = {
  home: {
    body: <path d="M3.6 11.35c0-1.07.5-2.08 1.35-2.73l5.02-3.8a3.36 3.36 0 0 1 4.06 0l5.02 3.8c.85.65 1.35 1.66 1.35 2.73v5.55a3.9 3.9 0 0 1-3.9 3.9H7.5a3.9 3.9 0 0 1-3.9-3.9Z" />,
    cut: <path d="M8.4 14.5c2.05 2.05 5.15 2.05 7.2 0" pathLength={1} />,
  },
  orders: {
    body: <path d="M4.72 10.2A2.9 2.9 0 0 1 7.6 7.55h8.8a2.9 2.9 0 0 1 2.88 2.65l.55 6.95a3.35 3.35 0 0 1-3.34 3.65H7.51a3.35 3.35 0 0 1-3.34-3.65Z" />,
    line: <path d="M8.6 7.3V6.6a3.4 3.4 0 0 1 6.8 0v.7" />,
    cut: <path d="m9.05 14.3 2.1 2.05 3.85-4.1" pathLength={1} />,
  },
  support: {
    body: <path d="M12 3.4c-5.05 0-8.9 3.5-8.9 8.05 0 2.3.98 4.32 2.6 5.77.27.24.4.6.33.96l-.32 1.62c-.17.86.7 1.56 1.5 1.2l2.42-1.1c.24-.1.5-.13.76-.08.52.1 1.06.14 1.61.14 5.05 0 8.9-3.7 8.9-8.51S17.05 3.4 12 3.4Z" />,
    cut: <path d="M8.35 11.7h.01M12 11.7h.01M15.65 11.7h.01" className="dots" />,
  },
  profile: {
    body: (
      <>
        <circle cx="12" cy="7.75" r="4.35" />
        <path d="M12 14.6c-4.2 0-7.45 1.75-7.45 4.15 0 1.3 1.02 2.05 2.35 2.05h10.2c1.33 0 2.35-.75 2.35-2.05 0-2.4-3.25-4.15-7.45-4.15Z" />
      </>
    ),
  },
};

export function TabIcon({ name }: { name: TabIconName }) {
  const s = SHAPES[name];
  return (
    <svg className="ti" width="26" height="26" viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable={false}>
      {s.line && <g className="ti-line">{s.line}</g>}
      <g className="ti-body">{s.body}</g>
      {s.cut && <g className="ti-cut">{s.cut}</g>}
    </svg>
  );
}

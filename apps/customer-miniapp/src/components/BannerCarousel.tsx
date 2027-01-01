import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api } from '../lib/api';
import { useAppSlide } from '../lib/appSlide';
import { bubbleAt, countPrice, DRAG_PX, dishBox, HOLD_S, releaseTarget, slideFrame, springStep, wrap } from '../lib/bubble';
import { FLAT_PRICING, referenceUnitPrice } from '../lib/fee';
import { groups } from '../lib/format';
import { mediaUrl } from '../lib/platform';
import type { Route } from '../lib/router';
import { haptic } from '../lib/telegram';
import type { AppConfig, Banner, HomeFare, PublicPricing } from '../lib/types';
import { PROMO_CATEGORY } from '../screens/Menu';
import { AppSlideArt, AppSlideGround, AppSlideText, appRest, appSlides, type Slide } from './AppSlides';
import { BannerCarouselSkeleton } from './Skeletons';
import { t } from '../i18n';

const RING = 2 * Math.PI * 41;

/**
 * Where a tap on a slide goes: the restaurant's menu, on its "Chegirmalar" group for a 1+1 offer, on its "AKSIYA" group when the server names one
 * (`categoryId`). A slide without a target is not clickable.
 */
export const bannerRoute = (b: Banner): Route | null =>
  b.target ? { name: 'menu', id: b.target.restaurantId, ...(b.target.promo ? { cat: PROMO_CATEGORY } : b.target.categoryId ? { cat: b.target.categoryId } : {}) } : null;

/** A slide that opens nothing is a notice to everybody ("closed for the holidays"): it goes before the "new app version" slides too. */
const isNotice = (b: Banner): boolean => b.target === null;

/** The price of the way is only one slide's business: it never holds the others back for longer than this. */
const FARE_WAIT_MS = 1500;
const homeFare = (signal: AbortSignal): Promise<HomeFare | null> => Promise.race([
  api.homeFare(signal).then(r => r.fare, () => null),
  new Promise<null>(done => { window.setTimeout(() => done(null), FARE_WAIT_MS); }),
]);

/**
 * News and offers above the restaurant list (owner decision 2026-11-01; bubble slider since 2026-12-23). Nothing is shown (no gap either) when there
 * are no slides or they cannot be loaded: the page simply starts with the restaurants. The "new app version" slides come first (AppSlides.tsx), even alone.
 */
export function BannerCarousel({ go, config = null }: { go: (r: Route) => void; config?: AppConfig | null }) {
  const [feed, setFeed] = useState<{ banners: Banner[]; pricing?: PublicPricing | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const { kind, open } = useAppSlide(config);
  const [fare, setFare] = useState<HomeFare | null>(null);
  const slides = useMemo<Slide[]>(() => {
    const banners = feed?.banners ?? [];
    return [...banners.filter(isNotice), ...(kind ? appSlides(kind, fare) : []), ...banners.filter(b => !isNotice(b))];
  }, [kind, fare, feed]);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    // Together, so the slides do not change under the customer's finger.
    void Promise.all([api.banners(ac.signal).catch(() => null), kind ? homeFare(ac.signal) : null]).then(([r, f]) => {
      if (ac.signal.aborted) return;
      if (r) setFeed(r);
      setFare(f); setLoading(false);
    });
    return () => ac.abort();
  }, [kind]);

  if (loading && !feed) return <BannerCarouselSkeleton />;
  if (slides.length === 0) return null;
  // The key starts the slider from its first slide again when the app's slide comes or goes.
  return <BubbleSlider key={kind ?? 'offers'} banners={slides} pricing={feed?.pricing ?? FLAT_PRICING} go={go} openApp={open} />;
}

const toneOf = (b: Slide | undefined, scene: Banner['scene']): string => (b?.app ? `tone-app-${b.app.art.toLowerCase()}` : scene ? `tone-${scene.tone.toLowerCase()}` : 'flat');

/** The moving parts of one slide, written to directly on every frame (React only renders when the current slide changes). */
interface Parts { slide: HTMLElement; dish: HTMLElement; text: HTMLElement | null; price: HTMLElement | null; line: HTMLElement | null }

function BubbleSlider({ banners, pricing, go, openApp }: { banners: Slide[]; pricing: PublicPricing; go: (r: Route) => void; openApp: () => void }) {
  const count = banners.length;
  // Two slides are shown twice: the slide on its way out must also be the one waiting in the next bubble.
  const slides = useMemo(() => (count === 2 ? [...banners, ...banners] : banners), [banners, count]);
  const n = slides.length;
  const [index, setIndex] = useState(0);
  /** Pictures are fetched as they come near: the current slide, the bubble and the one after it. */
  const [near, setNear] = useState(2);
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const stage = useRef<HTMLElement>(null);
  const nextRef = useRef<(step: number) => void>(() => undefined);
  const prices = useMemo(() => slides.map(b => {
    const s = b.scene;
    if (!s || s.priceSom === null) return null;
    return { now: referenceUnitPrice(s.priceSom, pricing), old: s.oldPriceSom === null ? null : referenceUnitPrice(s.oldPriceSom, pricing) };
  }), [slides, pricing]);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const one = <T extends Element>(root: Element, s: string) => root.querySelector<T>(s);
    const parts: Parts[] = [...el.querySelectorAll<HTMLElement>('.bub-slide')].map(slide => ({
      slide, dish: one<HTMLElement>(slide, '.bub-dish')!, text: one<HTMLElement>(slide, '.bub-text'), price: one<HTMLElement>(slide, '.bub-now'), line: one<HTMLElement>(slide, '.bub-old i'),
    }));
    const ring = one<HTMLElement>(el, '.bub-ring');
    const arc = one<SVGCircleElement>(el, '.bub-arc');
    const calm = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    let w = 358, h = 332;
    let pos = 0, to = 0, v = 0, clock = 0, shown = 0, raf = 0, last = 0;
    let held = false, moved = false, inView = true;
    /** Slides moved on by themselves; after one full round the slider rests, so it never runs on for a customer who is reading below it. */
    let autoSteps = 0;

    const setArc = (part: number) => arc?.setAttribute('stroke-dasharray', `${(RING * part).toFixed(1)} ${RING.toFixed(1)}`);
    const draw = () => {
      const b = bubbleAt(w, h);
      const p = pos - Math.floor(pos + 1e-6);
      parts.forEach((x, i) => {
        const f = slideFrame(i, n, pos, w, h, slides[i]!.app ? appRest(slides[i]!.app!.art, w, h) : dishBox(w, h, Boolean(slides[i]!.scene?.subline)));
        x.slide.style.visibility = f.visible ? 'visible' : 'hidden';
        if (!f.visible) return;
        x.slide.style.zIndex = String(f.z);
        const clip = `circle(${f.radius.toFixed(1)}px at ${b.x}px ${b.y}px)`;
        x.slide.style.clipPath = clip;
        x.slide.style.setProperty('-webkit-clip-path', clip);
        x.dish.style.transform = `translate(${f.x.toFixed(1)}px, ${f.y.toFixed(1)}px) rotate(${f.rotate.toFixed(1)}deg) scale(${f.scale.toFixed(3)})`;
        if (x.text) { x.text.style.opacity = f.text.toFixed(3); x.text.style.transform = `translateY(${f.textY.toFixed(1)}px)`; }
        const price = prices[i];
        if (x.price && price) {
          const text = groups(countPrice(price.old, price.now, f.price));
          if (x.price.textContent !== text) x.price.textContent = text;
        }
        if (x.line) x.line.style.transform = `scaleX(${f.price.toFixed(3)})`;
      });
      if (ring) ring.style.opacity = Math.max(0, 1 - p * 5, (p - 0.9) * 10).toFixed(2);
      if (p > 0.02) setArc(0);
      const now = Math.round(pos);
      if (now !== shown) { shown = now; setIndex(wrap(now, n)); setNear(x => Math.max(x, wrap(now, n) + 2, now < 0 ? n - 1 : 0)); }
    };

    const resting = () => Math.abs(to - pos) < 0.0004 && Math.abs(v) < 0.002;
    const timed = () => n > 1 && autoSteps < count && !calm?.matches;
    const tick = (at: number) => {
      raf = 0;
      const dt = Math.min(0.034, (at - last) / 1000 || 0);
      last = at;
      if (held) return;
      if (calm?.matches) { pos = to; v = 0; draw(); return; }
      if (!resting()) {
        ({ pos, v } = springStep(pos, v, to, dt));
        draw();
      } else {
        if (pos !== to) { pos = to; v = 0; draw(); }
        if (!timed()) { setArc(1); return; }
        clock += dt;
        setArc(Math.min(1, clock / HOLD_S));
        if (clock > HOLD_S) { autoSteps++; aim(to + 1); }
      }
      wake();
    };
    /** Frames are asked for only while something moves and the slider can be seen: a still slider costs the phone nothing. */
    const wake = () => { if (!raf && inView && !document.hidden) { if (last === 0) last = performance.now(); raf = requestAnimationFrame(tick); } };
    const aim = (target: number) => { to = target; clock = 0; setNear(x => Math.max(x, wrap(target, n) + 2, target < 0 ? n - 1 : 0)); };
    const start = () => { last = 0; wake(); };
    nextRef.current = step => { aim(Math.round(to) + step); start(); };

    let id = -1, x0 = 0, from = 0, lx = 0, lt = 0, vx = 0;
    const down = (e: PointerEvent) => {
      if (n < 2 || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
      held = true; moved = false; id = e.pointerId; x0 = lx = e.clientX; lt = e.timeStamp; vx = 0; from = pos; v = 0;
    };
    const move = (e: PointerEvent) => {
      if (!held || e.pointerId !== id) return;
      const dx = e.clientX - x0;
      if (!moved && Math.abs(dx) > 6) { moved = true; try { el.setPointerCapture(id); } catch { /* the finger is already gone */ } }
      if (!moved) return;
      vx = 0.7 * vx + 0.3 * ((e.clientX - lx) / Math.max(1, e.timeStamp - lt));
      lx = e.clientX; lt = e.timeStamp;
      pos = to = Math.max(Math.round(from) - 1, Math.min(Math.round(from) + 1, from - dx / DRAG_PX));
      draw();
    };
    const up = (e: PointerEvent) => {
      if (!held || e.pointerId !== id) return;
      held = false;
      if (moved) {
        // A finger that stopped before it let go did not flick.
        if (e.timeStamp - lt > 90) vx = 0;
        v = -vx * 1000 / DRAG_PX;
        aim(releaseTarget(from, pos, vx));
      } else clock = 0;
      start();
    };
    /** The click that ends a swipe opens nothing. */
    const click = (e: MouseEvent) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } };
    const seen = () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else start(); };

    const measure = () => { if (el.clientWidth > 0 && el.clientHeight > 0) { w = el.clientWidth; h = el.clientHeight; } draw(); };
    const size = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    const view = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(r => { inView = r[r.length - 1]!.isIntersecting; if (inView) start(); else { cancelAnimationFrame(raf); raf = 0; } }, { threshold: 0.3 }) : null;
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('click', click, true);
    document.addEventListener('visibilitychange', seen);
    measure(); size?.observe(el); view?.observe(el); start();
    return () => {
      cancelAnimationFrame(raf); raf = -1; size?.disconnect(); view?.disconnect();
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.removeEventListener('click', click, true);
      document.removeEventListener('visibilitychange', seen);
      nextRef.current = () => undefined;
    };
  }, [slides, prices, n, count, broken]);

  return (
    <section ref={stage} className="bub" aria-label={t('Yangiliklar va chegirmalar')} aria-roledescription="carousel"
      onKeyDown={e => { if (n > 1 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); nextRef.current(e.key === 'ArrowRight' ? 1 : -1); } }}>
      {slides.map((b, i) => {
        const route = bannerRoute(b);
        const scene = b.scene && !broken.has(b.id) ? b.scene : null;
        const price = prices[i];
        const current = i === index;
        const tap = b.app ? () => { haptic.tap(); openApp(); } : route ? () => go(route) : null;
        const src = i > near ? undefined : mediaUrl(scene ? scene.cutoutUrl : b.imageUrl, scene ? undefined : 1024) ?? undefined;
        const box = dishBox(100, 100, Boolean(scene?.subline));
        return (
          <div key={`${b.id}-${i}`} className={`bub-slide ${toneOf(b, scene)} ${b.app ? 'bub-app' : ''} ${current ? 'on' : ''}`} aria-hidden={!current} style={{ visibility: 'hidden' }}>
            {b.app ? <AppSlideGround art={b.app.art} /> : <span className="bub-sun" aria-hidden />}
            <div className="bub-dish">
              {b.app ? <AppSlideArt art={b.app.art} fare={b.app.fare} /> : <img src={src} alt="" decoding="async" draggable={false} referrerPolicy="no-referrer"
                style={scene ? { '--dw': `${box.w}%`, '--dh': `${box.h}%` } as CSSProperties : undefined}
                onError={() => { if (scene) setBroken(s => new Set(s).add(b.id)); }} />}
            </div>
            <button type="button" className="bub-text" tabIndex={current && tap ? 0 : -1} disabled={!tap} aria-label={scene || b.app ? undefined : b.title} onClick={() => tap?.()}>
              {b.app && <AppSlideText {...b.app} />}
              {scene && (
                <>
                  <span className="bub-top">
                    {scene.place && <span className="bub-place">{scene.place}</span>}
                    <span className="bub-title">{scene.headline}</span>
                    {scene.subline && <span className="bub-sub">{scene.subline}</span>}
                  </span>
                  {price && (
                    <span className="bub-price">
                      {price.old !== null && <span className="bub-old"><s>{groups(price.old)}</s><i aria-hidden /></span>}
                      <span className="bub-sum"><span className="bub-now">{groups(price.now)}</span> <small>{t('so‘m')}</small></span>
                    </span>
                  )}
                </>
              )}
            </button>
          </div>
        );
      })}
      {n > 1 && (
        <button type="button" className={`bub-ring ${toneOf(slides[index], slides[index]?.scene)}`} aria-label={t('Keyingi taklif')} onClick={() => nextRef.current(1)}>
          <svg width="92" height="92" viewBox="0 0 92 92" aria-hidden>
            <circle cx="46" cy="46" r="41" fill="none" stroke="currentColor" strokeOpacity=".32" strokeWidth="4" />
            <circle className="bub-arc" cx="46" cy="46" r="41" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeDasharray={`0 ${RING.toFixed(1)}`} transform="rotate(-90 46 46)" />
          </svg>
        </button>
      )}
    </section>
  );
}

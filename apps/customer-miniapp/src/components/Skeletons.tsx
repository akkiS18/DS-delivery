import { UtensilsCrossed } from 'lucide-react';
import { t } from '../i18n';

const busyProps = () => ({ 'aria-busy': true as const, 'aria-label': t('Yuklanmoqda') });

export function BannerCarouselSkeleton() {
  return (
    <div className="sk-banners" {...busyProps()}>
      <div className="sk-banner-track" aria-hidden>
        <div className="sk-banner-slide img-shimmer" />
        <div className="sk-banner-peek img-shimmer" />
      </div>
      <div className="sk-banner-dots" aria-hidden>
        <span className="on" /><span /><span />
      </div>
    </div>
  );
}

export function HomeRestaurantsSkeleton() {
  return (
    <section className="stack" style={{ gap: 12 }} {...busyProps()}>
      <div className="row between sec-row" aria-hidden>
        <div className="sk-bar deep" style={{ width: 118, height: 22 }} />
        <div className="sk-bar" style={{ width: 92, height: 16 }} />
      </div>
      {[0, 1].map(i => (
        <div key={i} className="card sk-rcard" aria-hidden>
          <div className="sk-rphoto img-shimmer">
            <span className="sk-rphoto-badge" />
            <span className="sk-rphoto-rate" />
          </div>
          <div className="sk-rbody">
            <div className="sk-bar deep" style={{ width: i === 0 ? '54%' : '62%', height: 20 }} />
            <div className="sk-bar" style={{ width: '36%', height: 14 }} />
          </div>
        </div>
      ))}
      <div className="sk-rclosed" aria-hidden>
        <div className="img-shimmer" style={{ width: 56, height: 56, borderRadius: 14, flex: 'none' }} />
        <div className="grow stack" style={{ gap: 7 }}>
          <div className="sk-bar deep" style={{ width: '58%', height: 16 }} />
          <div className="sk-bar" style={{ width: '40%', height: 13 }} />
        </div>
      </div>
    </section>
  );
}

export function HomeBootSkeleton() {
  return (
    <div {...busyProps()}>
      <div className="sk-home-head" aria-hidden>
        <div className="sk-bar on-dark" style={{ width: 210, height: 40 }} />
        <div className="sk-bar on-dark" style={{ width: '68%', height: 28 }} />
        <div className="sk-bar on-mint" style={{ width: '100%', height: 52, borderRadius: 16 }} />
      </div>
      <div className="page">
        <BannerCarouselSkeleton />
        <HomeRestaurantsSkeleton />
      </div>
    </div>
  );
}

export function SearchResultsSkeleton() {
  return (
    <div className="stack" style={{ gap: 10 }} {...busyProps()}>
      <div className="sk-bar" style={{ width: 112, height: 13 }} aria-hidden />
      {[0, 1, 2, 3].map(i => (
        <div key={i} className="sk-srow" aria-hidden>
          <div className="img-shimmer" style={{ width: 48, height: 48, borderRadius: 14, flex: 'none' }} />
          <div className="grow stack" style={{ gap: 6 }}>
            <div className="sk-bar deep" style={{ width: i % 2 === 0 ? '62%' : '48%', height: 15 }} />
            <div className="sk-bar" style={{ width: '38%', height: 12 }} />
          </div>
          <div className="sk-bar deep" style={{ width: 68, height: 22 }} />
        </div>
      ))}
    </div>
  );
}

export function MenuCategoriesSkeleton() {
  return (
    <div {...busyProps()}>
      <div className="sk-rest-head" aria-hidden>
        <div className="sk-circle" style={{ width: 44, height: 44, background: 'rgba(255, 255, 255, 0.16)' }} />
        <div className="stack" style={{ gap: 10 }}>
          <div className="sk-bar on-dark" style={{ width: 190, height: 28 }} />
          <div className="row" style={{ gap: 8 }}>
            <div className="sk-bar on-dark" style={{ width: 126, height: 26 }} />
            <div className="sk-bar on-dark" style={{ width: 62, height: 26 }} />
          </div>
        </div>
      </div>
      <div className="page" style={{ gap: 14 }}>
        <div className="sk-bar deep" style={{ width: 184, height: 22, marginTop: 4 }} aria-hidden />
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="sk-cat-card" aria-hidden>
            <div className="stack" style={{ gap: 8 }}>
              <div className="sk-bar on-mint" style={{ width: i % 2 === 0 ? 156 : 132, height: 22 }} />
              <div className="sk-bar on-mint" style={{ width: 76, height: 13 }} />
            </div>
            <div className="sk-circle" style={{ width: 72, height: 72, background: 'rgba(255, 255, 255, 0.42)' }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function MenuDishesSkeleton() {
  return (
    <div {...busyProps()}>
      <div className="sk-menu-top" aria-hidden>
        <div className="menu-top-row">
          <div className="sk-circle img-shimmer" style={{ width: 44, height: 44 }} />
          <div className="grow stack" style={{ gap: 6 }}>
            <div className="sk-bar deep" style={{ width: 156, height: 20 }} />
            <div className="sk-bar" style={{ width: 108, height: 13 }} />
          </div>
        </div>
        <div className="sk-menu-pills">
          <div className="sk-pill" style={{ width: 96, height: 40, background: 'var(--primary)' }} />
          <div className="sk-pill img-shimmer" style={{ width: 104, height: 40 }} />
          <div className="sk-pill img-shimmer" style={{ width: 88, height: 40 }} />
          <div className="sk-pill img-shimmer" style={{ width: 94, height: 40 }} />
        </div>
      </div>
      <div className="page" style={{ gap: 10 }}>
        <div className="row between" aria-hidden>
          <div className="sk-bar deep" style={{ width: 140, height: 22 }} />
          <div className="sk-bar" style={{ width: 64, height: 14 }} />
        </div>
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="card sk-dish" aria-hidden>
            <div className="sk-dish-photo img-shimmer"><UtensilsCrossed size={26} strokeWidth={1.8} /></div>
            <div className="grow stack" style={{ gap: 6 }}>
              <div className="sk-bar deep" style={{ width: i % 2 === 0 ? '72%' : '60%', height: 18 }} />
              <div className="sk-bar" style={{ width: '92%', height: 12 }} />
              <div className="sk-bar" style={{ width: '58%', height: 12 }} />
              <div className="row between" style={{ marginTop: 'auto' }}>
                <div className="sk-bar deep" style={{ width: 86, height: 18 }} />
                <div className="sk-circle img-shimmer" style={{ width: 44, height: 44 }} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function OrdersListSkeleton({ n = 3 }: { n?: number }) {
  return (
    <div className="stack" {...busyProps()}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="sk-ocard" aria-hidden>
          <div className="row between">
            <div className="sk-bar deep" style={{ width: '56%', height: 17 }} />
            <div className="sk-bar deep" style={{ width: 78, height: 17 }} />
          </div>
          <div className="row between">
            <div className="row" style={{ gap: 10 }}>
              <div className="sk-circle img-shimmer" style={{ width: 32, height: 32 }} />
              <div className="sk-bar" style={{ width: 124, height: 15 }} />
            </div>
            <div className="sk-bar" style={{ width: 64, height: 14 }} />
          </div>
          <div className="sk-prog">
            <div className="sk-bar deep" style={{ height: 5 }} />
            <div className="sk-bar deep" style={{ height: 5 }} />
            <div className="sk-bar" style={{ height: 5 }} />
            <div className="sk-bar" style={{ height: 5 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function OrderDetailSkeleton() {
  return (
    <div className="flow" {...busyProps()}>
      <div className="fhead" aria-hidden><div className="sk-circle img-shimmer" style={{ width: 46, height: 46 }} /></div>
      <div className="ostat" aria-hidden>
        <div className="fring"><div className="sk-circle img-shimmer" style={{ width: '100%', height: '100%' }} /></div>
        <div className="sk-bar deep" style={{ width: '62%', height: 34, marginTop: 28 }} />
        <div className="sk-bar" style={{ width: '78%', height: 16, marginTop: 14 }} />
      </div>
    </div>
  );
}

export function CheckoutSkeleton() {
  return (
    <div className="flow" {...busyProps()}>
      <div className="fhead" aria-hidden><div className="sk-circle img-shimmer" style={{ width: 46, height: 46 }} /></div>
      <div className="co-q" aria-hidden><div className="sk-bar deep" style={{ width: 230, height: 24, margin: '0 4px 14px' }} /><div className="co-card"><div className="co-load" /></div></div>
      <div className="co-q" aria-hidden><div className="sk-bar deep" style={{ width: 200, height: 24, margin: '0 4px 14px' }} /><div className="co-card"><div className="co-load" style={{ height: 116 }} /></div></div>
    </div>
  );
}

export function ProfileSkeleton() {
  return (
    <div className="page" {...busyProps()}>
      <div className="sk-bar deep" style={{ width: 120, height: 26, margin: '6px 0' }} aria-hidden />
      {[0, 1, 2].map(i => (
        <div key={i} className="card stack" style={{ gap: 10 }} aria-hidden>
          <div className="row between">
            <div className="sk-bar deep" style={{ width: '42%', height: 18 }} />
            <div className="sk-bar" style={{ width: 68, height: 16 }} />
          </div>
          <div className="sk-bar" style={{ width: '76%', height: 14 }} />
          {i === 1 && <div className="sk-bar" style={{ width: '54%', height: 14 }} />}
        </div>
      ))}
    </div>
  );
}

export function ListCardsSkeleton({ n = 3 }: { n?: number }) {
  return (
    <div className="stack" {...busyProps()}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="card stack" style={{ gap: 10 }} aria-hidden>
          <div className="row between">
            <div className="sk-bar deep" style={{ width: '52%', height: 17 }} />
            <div className="sk-bar" style={{ width: 74, height: 22 }} />
          </div>
          <div className="sk-bar" style={{ width: '82%', height: 14 }} />
          <div className="sk-bar" style={{ width: '44%', height: 12 }} />
        </div>
      ))}
    </div>
  );
}

export function ChatThreadSkeleton() {
  return (
    <div className="page chat" style={{ gap: 12 }} {...busyProps()}>
      <div className="screen-head" style={{ padding: 0 }} aria-hidden>
        <div className="sk-circle img-shimmer" style={{ width: 44, height: 44 }} />
        <div className="grow stack" style={{ gap: 6 }}>
          <div className="sk-bar deep" style={{ width: 148, height: 18 }} />
          <div className="sk-bar" style={{ width: 92, height: 13 }} />
        </div>
      </div>
      <div className="stack" style={{ gap: 10 }} aria-hidden>
        <div className="sk-chat-bubble in"><div className="sk-bar deep" style={{ width: 210, height: 14 }} /><div className="sk-bar" style={{ width: 140, height: 13 }} /></div>
        <div className="sk-chat-bubble out"><div className="sk-bar deep" style={{ width: 180, height: 14 }} /><div className="sk-bar" style={{ width: 96, height: 13 }} /></div>
        <div className="sk-chat-bubble in"><div className="sk-bar deep" style={{ width: 164, height: 14 }} /></div>
      </div>
    </div>
  );
}

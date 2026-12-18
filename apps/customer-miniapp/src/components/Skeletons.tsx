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
    <div {...busyProps()}>
      <div className="screen-head" aria-hidden>
        <div className="sk-circle img-shimmer" style={{ width: 44, height: 44 }} />
        <div className="grow stack" style={{ gap: 6 }}>
          <div className="sk-bar deep" style={{ width: 154, height: 20 }} />
          <div className="sk-bar" style={{ width: 118, height: 13 }} />
        </div>
        <div className="sk-circle img-shimmer" style={{ width: 44, height: 44 }} />
      </div>
      <div className="page" style={{ paddingTop: 4 }}>
        <div className="card stack" style={{ alignItems: 'center', padding: 18 }} aria-hidden>
          <div className="sk-circle img-shimmer" style={{ width: 64, height: 64 }} />
          <div className="sk-bar deep" style={{ width: 196, height: 22 }} />
          <div className="sk-bar" style={{ width: 228, height: 14 }} />
          <div className="sk-prog">
            <div className="sk-bar" style={{ height: 6, background: 'var(--primary)' }} />
            <div className="sk-bar" style={{ height: 6, background: 'var(--primary)' }} />
            <div className="sk-bar" style={{ height: 6 }} />
            <div className="sk-bar" style={{ height: 6 }} />
          </div>
        </div>
        <div className="card stack" style={{ gap: 14 }} aria-hidden>
          <div className="sk-bar deep" style={{ width: 128, height: 16 }} />
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="row" style={{ gap: 12 }}>
              <div className="sk-circle" style={{ width: 22, height: 22, background: i === 0 ? 'var(--primary)' : 'var(--skel-a)' }} />
              <div className="grow stack" style={{ gap: 5 }}>
                <div className="sk-bar" style={{ width: `${65 - i * 8}%`, height: 14 }} />
                <div className="sk-bar" style={{ width: 84, height: 11 }} />
              </div>
            </div>
          ))}
        </div>
        <div className="card stack" style={{ gap: 12 }} aria-hidden>
          {[168, 138, 152].map((w, i) => (
            <div key={i} className="row between">
              <div className="sk-bar" style={{ width: w, height: 14 }} />
              <div className="sk-bar deep" style={{ width: 64, height: 14 }} />
            </div>
          ))}
          <div className="divider" />
          <div className="row between">
            <div className="sk-bar deep" style={{ width: 84, height: 18 }} />
            <div className="sk-bar deep" style={{ width: 96, height: 18 }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function DeliveryTilesSkeleton() {
  return (
    <div className="sk-tiles" {...busyProps()}>
      {[0, 1, 2].map(i => (
        <div key={i} className={`sk-tile ${i === 0 ? 'on' : ''}`} aria-hidden>
          <div className="sk-circle img-shimmer" style={{ width: 24, height: 24 }} />
          <div className="sk-bar deep" style={{ width: '68%', height: 12 }} />
          <div className="sk-bar" style={{ width: '50%', height: 10 }} />
        </div>
      ))}
    </div>
  );
}

export function CheckoutSkeleton() {
  return (
    <div {...busyProps()}>
      <div className="screen-head" aria-hidden>
        <div className="sk-circle img-shimmer" style={{ width: 44, height: 44 }} />
        <div className="sk-bar deep" style={{ width: 164, height: 22 }} />
      </div>
      <div className="page co-page" style={{ paddingTop: 4 }}>
        <div className="card row" style={{ gap: 12 }} aria-hidden>
          <div className="sk-circle img-shimmer" style={{ width: 40, height: 40 }} />
          <div className="grow stack" style={{ gap: 6 }}>
            <div className="sk-bar deep" style={{ width: '64%', height: 15 }} />
            <div className="sk-bar" style={{ width: '44%', height: 12 }} />
          </div>
          <div className="sk-bar deep" style={{ width: 62, height: 28 }} />
        </div>
        <div className="card stack" aria-hidden>
          <div className="sk-bar deep" style={{ width: 138, height: 16 }} />
          <DeliveryTilesSkeleton />
        </div>
        <div className="card stack" aria-hidden>
          <div className="sk-bar deep" style={{ width: 116, height: 16 }} />
          <div className="sk-pay-row">
            {[0, 1].map(i => (
              <div key={i} className="sk-pay-opt">
                <div className="sk-circle img-shimmer" style={{ width: 24, height: 24 }} />
                <div className="sk-bar deep" style={{ width: '60%', height: 14 }} />
              </div>
            ))}
          </div>
        </div>
        <div className="card stack" aria-hidden>
          <div className="row between"><div className="sk-bar" style={{ width: 132, height: 14 }} /><div className="sk-bar deep" style={{ width: 72, height: 14 }} /></div>
          <div className="row between"><div className="sk-bar" style={{ width: 110, height: 14 }} /><div className="sk-bar deep" style={{ width: 68, height: 14 }} /></div>
          <div className="divider" />
          <div className="row between"><div className="sk-bar deep" style={{ width: 72, height: 18 }} /><div className="sk-bar deep" style={{ width: 96, height: 18 }} /></div>
        </div>
      </div>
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

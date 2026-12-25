import { Download } from 'lucide-react';
import icon from '../assets/ds-icon.webp';
import logo from '../assets/ds-logo-white.webp';
import type { AppSlideKind } from '../lib/appSlide';
import { kmText } from '../lib/deliveryFare';
import { groups } from '../lib/format';
import type { Banner, HomeFare } from '../lib/types';
import { t } from '../i18n';
import { Icon } from './ui';

/**
 * The first slides of the home slider: "get the new app" (owner picked these three and their order 2026-12-25: the icon, the notification, the
 * courier price). One idea each. Made here and not on the server: only the phone knows whether it needs them (lib/appSlide.ts).
 */
export type AppArt = 'STORE' | 'PUSH' | 'PRICE';
export interface AppSlideInfo { kind: AppSlideKind; art: AppArt; fare: HomeFare | null }
export type Slide = Banner & { app?: AppSlideInfo };

/** No price from the server (tariff off, older server, no network) = no price slide: never an invented sum. */
export const appSlides = (kind: AppSlideKind, fare: HomeFare | null): Slide[] =>
  (['STORE', 'PUSH', ...(fare ? ['PRICE'] : [])] as AppArt[]).map(art => ({ id: `ds-app-${art}`, title: '', imageUrl: '', target: null, app: { kind, art, fare } }));

/** Where the picture rests, in parts of the slide; the bubble carries it there. */
const REST: Record<AppArt, { x: number; y: number }> = { STORE: { x: 0.5, y: 0.45 }, PUSH: { x: 0.5, y: 0.52 }, PRICE: { x: 0.5, y: 0.48 } };
export const appRest = (art: AppArt, w: number, h: number): { x: number; y: number } => ({ x: w * REST[art].x, y: h * REST[art].y });

export const AppSlideGround = ({ art }: { art: AppArt }) => (art === 'STORE' ? <img className="app-mark" src={logo} alt="" draggable={false} /> : null);

/** The moving picture. Its words are read out with the slide's button, so it is hidden from screen readers. */
export function AppSlideArt({ art, fare }: { art: AppArt; fare: HomeFare | null }) {
  if (art === 'STORE') return <div className="app-art app-icon" aria-hidden><img src={icon} alt="" draggable={false} /></div>;
  if (art === 'PUSH') {
    return (
      <div className="app-art app-push" aria-hidden>
        <div className="app-push-card">
          <img src={icon} alt="" draggable={false} />
          <div>
            <p><b>{t('Taomingiz tayyor')}</b><span>{t('hozir')}</span></p>
            <p>{t('Restoran buyurtmani tayyorladi. Kuryer olib boradi.')}</p>
          </div>
        </div>
      </div>
    );
  }
  if (!fare) return null;
  const sum = groups(fare.som);
  return (
    <div className="app-art app-price" aria-hidden>
      <p className={`app-sum ${sum.length > 6 ? 'long' : ''}`}><b>{sum}</b> <span>{fare.exact ? t('so‘m') : t('so‘mdan')}</span></p>
      {fare.exact
        ? <p className="app-way"><span className="app-from">{fare.restaurant}</span><i /><span>{kmText(fare.roadM)}</span><i /><span>{t('Sizgacha')}</span></p>
        : <p className="app-way">{t('Narxi manzilingizga qarab chiqadi')}</p>}
    </div>
  );
}

const APP = { app: 'DS Dostavka' };
export function AppSlideText({ kind, art, fare }: AppSlideInfo) {
  return (
    <>
      <span className="bub-title">
        {art === 'STORE' ? t('{app} yangilandi', APP) : art === 'PUSH' ? t('Taom tayyor. Telefon aytadi.') : t('Kuryer narxi oldindan ko‘rinadi')}
      </span>
      {art === 'PRICE' && fare && <span className="sr-only">{groups(fare.som)} {fare.exact ? t('so‘m') : t('so‘mdan')}</span>}
      <span className="bub-cta"><Icon as={Download} size={20} />{kind === 'UPDATE' ? t('Yangilash') : t('Yuklab olish')}</span>
    </>
  );
}

import { ArrowDown, ArrowUp, Check, Compass, Copy, Ellipsis, SquarePlus, AlignLeft, Share, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import icon from '../assets/web-icon.png';
import { copyText, currentInstallKind, PHONE_WORDS, phoneLang, type InstallKind, type PhoneLang } from '../lib/install';
import { openPlayStore } from '../lib/playStore';
import { haptic } from '../lib/telegram';
import { useApp } from '../state';
import { t } from '../i18n';
import { Button, Icon, Sheet } from './ui';

const PHONE = 'iPhone', SAFARI = 'Safari', INSTAGRAM = 'Instagram';

/** Home, in a phone's browser only (approved mockup 2026-12-27): one quiet card. iPhone: the picture guide; Android: Play Market. The menu below works either way. */
export function InstallCard() {
  const [kind] = useState(currentInstallKind);
  const [open, setOpen] = useState(false);
  if (!kind) return null;
  const android = kind === 'android';
  return (
    <>
      <section className="card install" aria-label={t('Ilovani o‘rnatish')}>
        <img src={icon} alt="" width={58} height={58} />
        <div className="install-text">
          <span className="install-title">{android ? t('DS ilovasini telefonga o‘rnating') : t('DS ilovasini {phone}’ga qo‘ying', { phone: PHONE })}</span>
          <span className="sub small">{android ? t('{store}da bor, bepul', { store: 'Play Market' }) : t('{store} kerak emas', { store: 'App Store' })}</span>
        </div>
        <button type="button" className="install-go" onClick={() => { haptic.tap(); if (android) openPlayStore(); else setOpen(true); }}>{t('O‘rnatish')}</button>
      </section>
      {open && !android && <InstallGuide kind={kind} onClose={() => setOpen(false)} />}
    </>
  );
}

function Step({ n, icon: glyph, title, hint }: { n: number; icon: LucideIcon; title: string; hint?: string | undefined }) {
  return (
    <li className="istep">
      <span className="istep-n" aria-hidden>{n}</span>
      <span className="istep-ico" aria-hidden><Icon as={glyph} size={24} /></span>
      <span className="istep-text"><b>{title}</b>{hint && <span className="sub small">{hint}</span>}</span>
    </li>
  );
}

/** The first button to press, as it looks and where it is in this browser. */
const first = (kind: Exclude<InstallKind, 'android' | 'inapp'>): { icon: LucideIcon; title: string; hint: string } => {
  switch (kind) {
    case 'menu27': return { icon: AlignLeft, title: t('Pastdagi shu tugmani bosing'), hint: t('{safari} manzilining chap tomonida', { safari: SAFARI }) };
    case 'menu26': return { icon: Ellipsis, title: t('Pastdagi uch nuqtani bosing'), hint: t('{safari} manzilining o‘ng tomonida', { safari: SAFARI }) };
    case 'share': return { icon: Share, title: t('Pastdagi o‘rta tugmani bosing'), hint: t('Qutidan chiqqan strelka') };
    case 'top': return { icon: Share, title: t('Tepadagi shu tugmani bosing'), hint: t('Manzil qatorining o‘ng tomonida') };
  }
};

export function InstallGuide({ kind, onClose }: { kind: Exclude<InstallKind, 'android'>; onClose: () => void }) {
  const { toast } = useApp();
  const [lang, setLang] = useState<PhoneLang>(() => phoneLang(navigator.language));
  const words = PHONE_WORDS[lang];
  const press = (name: string): string => t('{name} ni bosing', { name });
  const language = (
    <div className="row between ilang">
      <span className="sub small">{t('{phone}’ingiz tili', { phone: PHONE })}</span>
      <div className="ilang-pick" role="group" aria-label={t('{phone}’ingiz tili', { phone: PHONE })}>
        {(['ru', 'en'] as const).map(l => <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>{l === 'ru' ? t('Ruscha') : t('Inglizcha')}</button>)}
      </div>
    </div>
  );

  if (kind === 'inapp') {
    const copy = async () => { toast(await copyText(`${window.location.origin}/`) ? t('Havola nusxalandi. {safari}’da oching.', { safari: SAFARI }) : t('Nusxalab bo‘lmadi')); };
    return (
      <>
        <div className="iarrow-top" aria-hidden><span>{t('Shu yer')}</span><i><Icon as={ArrowUp} size={26} /></i></div>
        <Sheet title={t('Avval {safari}’da oching', { safari: SAFARI })} onClose={onClose}>
          <div className="stack">
            <p className="sub">{t('{app} yoki boshqa ilova ichidan {phone}’ga qo‘yib bo‘lmaydi.', { app: INSTAGRAM, phone: PHONE })}</p>
            {language}
            <ol className="isteps">
              <Step n={1} icon={Ellipsis} title={t('Tepadagi uch nuqtani bosing')} hint={t('O‘ng burchakda')} />
              <Step n={2} icon={Compass} title={t('Brauzerda ochishni tanlang')} hint={words.browser} />
            </ol>
            <Button onClick={() => void copy()}><Icon as={Copy} size={20} />{t('Havolani nusxalash')}</Button>
            <Button variant="secondary" onClick={onClose}>{t('O‘rnatmasdan buyurtma berish')}</Button>
          </div>
        </Sheet>
      </>
    );
  }

  const start = first(kind);
  const viaMenu = kind === 'menu27' || kind === 'menu26'; // Apple hides "Share" one level deeper there
  let n = 1;
  return (
    <Sheet title={t('{phone}’ga o‘rnatish', { phone: PHONE })} onClose={onClose}>
      <div className="stack">
        {language}
        <ol className="isteps">
          <Step n={n++} icon={start.icon} title={start.title} hint={start.hint} />
          {viaMenu && <Step n={n++} icon={Share} title={press(words.share)} hint={t('Bu belgi pastda ko‘rinib tursa, shundan boshlang')} />}
          <Step n={n++} icon={SquarePlus} title={press(words.home)} hint={t('Ko‘rinmasa, ro‘yxatni pastga suring')} />
          <Step n={n} icon={Check} title={press(words.add)} hint={t('Tepada, o‘ng burchakda')} />
        </ol>
        {kind !== 'top' && <div className={`iarrow ${kind}`} aria-hidden><i><Icon as={ArrowDown} size={26} /></i><span>{t('Shu tugma')}</span></div>}
      </div>
    </Sheet>
  );
}

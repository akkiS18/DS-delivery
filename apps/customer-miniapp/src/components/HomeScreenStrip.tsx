import { Smartphone, X } from 'lucide-react';
import { hideHomeStrip, putOnHomeScreen, useHomeScreenOffer } from '../lib/homeScreen';
import { haptic } from '../lib/telegram';
import { t } from '../i18n';
import { Icon } from './ui';

/** Home header, iPhones in Telegram: one thin line that puts the Mini App's icon on the phone's home screen; the cross puts it away for a month. */
export function HomeScreenStrip() {
  const { strip } = useHomeScreenOffer();
  if (!strip) return null;
  return (
    <div className="play-strip">
      <button type="button" className="play-strip-go" onClick={() => { haptic.tap(); putOnHomeScreen(); }}>
        <Icon as={Smartphone} size={20} /><span>{t('Telefon ekraniga qo‘shish')}</span>
      </button>
      <button type="button" className="play-strip-x" onClick={hideHomeStrip} aria-label={t('Yopish')}><Icon as={X} size={18} /></button>
    </div>
  );
}

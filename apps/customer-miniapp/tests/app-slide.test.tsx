// @vitest-environment jsdom
/** "A new app version" is the first slide of the home slider, and only for the phones that can use it. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const phone = { offered: true };
const openPlayStore = vi.fn();
vi.mock('../src/lib/playStore', async orig => ({ ...(await orig<typeof import('../src/lib/playStore')>()), offersAndroidApp: () => phone.offered, openPlayStore: () => openPlayStore() }));

import { BannerCarousel } from '../src/components/BannerCarousel';
import { api } from '../src/lib/api';
import { appSlideKind } from '../src/lib/appSlide';
import type { AppConfig, Banner } from '../src/lib/types';

const config = { paymentMode: 'MOCK', mockPaymentAvailable: false, currency: 'UZS', androidApp: { latestVersionCode: 31, minVersionCode: null } } as unknown as AppConfig;
const banner: Banner = { id: 'a', title: 'Slayd a', imageUrl: '/a', target: { restaurantId: 'r-a', promo: false } };

describe('who sees the new version slide', () => {
  it('an old APK always; a Telegram Android phone until Play Market was opened, again for the next version', () => {
    expect(appSlideKind(true, false, 31, 31)).toBe('UPDATE');
    expect(appSlideKind(false, false, null, 31)).toBeNull();
    expect(appSlideKind(false, true, null, null)).toBe('INSTALL');
    expect(appSlideKind(false, true, 0, null)).toBeNull();
    expect(appSlideKind(false, true, 31, 31)).toBeNull();
    expect(appSlideKind(false, true, 31, 32)).toBe('INSTALL');
  });
});

describe('the slide', () => {
  beforeEach(() => { phone.offered = true; vi.spyOn(api, 'homeFare').mockResolvedValue({ fare: { som: 14_500, exact: true, roadM: 4100, restaurant: 'Temurbek' } }); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('not offered (iOS, computer): only the offers', async () => {
    phone.offered = false;
    vi.spyOn(api, 'banners').mockResolvedValue({ banners: [banner], pricing: null });
    const { container } = render(<BannerCarousel go={vi.fn()} config={config} />);
    await waitFor(() => expect(container.querySelector('.bub')).toBeTruthy());
    expect(container.querySelector('.bub-app')).toBeNull();
  });

  it('shows even when the offers cannot be loaded', async () => {
    vi.spyOn(api, 'banners').mockRejectedValue(new Error('offline'));
    render(<BannerCarousel go={vi.fn()} config={config} />);
    expect(await screen.findByText('DS Dostavka yangilandi')).toBeTruthy();
  });

  const texts = (c: HTMLElement) => [...c.querySelectorAll('.bub-slide')].map(s => s.className.replace(/.*tone-(\S+).*/, '$1'));
  it('icon, notification, price, then the offers; the price is the server\'s', async () => {
    vi.spyOn(api, 'banners').mockResolvedValue({ banners: [banner], pricing: null });
    const { container } = render(<BannerCarousel go={vi.fn()} config={config} />);
    await waitFor(() => expect(container.querySelectorAll('.bub-slide')).toHaveLength(4));
    expect(texts(container).slice(0, 3)).toEqual(['app-store', 'app-push', 'app-price']);
    const price = container.querySelector('.app-price')!.textContent!;
    for (const part of ['14 500', 'so‘m', 'Temurbek', '4,1']) expect(price).toContain(part);
  });

  it('a notice (a slide that opens nothing) comes before the app slides', async () => {
    vi.spyOn(api, 'banners').mockResolvedValue({ banners: [banner, { ...banner, id: 'n', title: 'Bayram', target: null }], pricing: null });
    vi.spyOn(api, 'homeFare').mockResolvedValue({ fare: null });
    const { container } = render(<BannerCarousel go={vi.fn()} config={config} />);
    await waitFor(() => expect(container.querySelector('.bub')).toBeTruthy());
    expect(container.querySelector('.bub-slide img')!.getAttribute('src')).toContain('/a');
    expect([...container.querySelectorAll('.bub-text')].map(b => b.getAttribute('aria-label'))).toEqual(['Bayram', null, null, 'Slayd a']);
  });

  it('no address: the lowest price, said so; no tariff or no answer: no price slide', async () => {
    vi.spyOn(api, 'banners').mockResolvedValue({ banners: [], pricing: null });
    vi.spyOn(api, 'homeFare').mockResolvedValue({ fare: { som: 10_000, exact: false } });
    const a = render(<BannerCarousel go={vi.fn()} config={config} />);
    await waitFor(() => expect(a.container.querySelector('.app-price')?.textContent).toContain('10 000 so‘mdan'));
    a.unmount();
    vi.spyOn(api, 'homeFare').mockRejectedValue(new Error('404'));
    const b = render(<BannerCarousel go={vi.fn()} config={config} />);
    await waitFor(() => expect(b.container.querySelector('.app-push')).toBeTruthy());
    expect(b.container.querySelector('.app-price')).toBeNull();
  });

  // Last: once Play Market was opened, the slides stay away.
  it('comes first; a tap opens Play Market, not a menu, and then the offers start the slider', async () => {
    vi.spyOn(api, 'banners').mockResolvedValue({ banners: [banner], pricing: null });
    const go = vi.fn();
    const { container } = render(<BannerCarousel go={go} config={config} />);
    await waitFor(() => expect(container.querySelector('.bub-slide.on')?.className).toContain('bub-app'));
    expect(container.querySelector('.bub-cta')!.textContent).toBe('Yuklab olish');
    await act(async () => { fireEvent.click(container.querySelector('.bub-slide.on .bub-text')!); });
    expect(openPlayStore).toHaveBeenCalledTimes(1);
    expect(go).not.toHaveBeenCalled();
    expect(container.querySelector('.bub-app')).toBeNull();
    expect(container.querySelector('.bub-slide.on')).toBeTruthy();
  });
});

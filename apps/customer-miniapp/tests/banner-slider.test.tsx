// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BannerCarousel } from '../src/components/BannerCarousel';
import { api } from '../src/lib/api';
import type { Banner, PublicPricing } from '../src/lib/types';

const scene = (x: Partial<NonNullable<Banner['scene']>> = {}): NonNullable<Banner['scene']> =>
  ({ headline: 'Lavash 1+1', subline: null, tone: 'BLUE', cutoutUrl: '/api/v1/miniapp/banners/a/cutout?v=1', place: 'Sifat Food', priceSom: 49_000, oldPriceSom: 60_000, ...x });
const banner = (id: string, s: Banner['scene'] | undefined): Banner => ({ id, title: `Slayd ${id}`, imageUrl: `/api/v1/miniapp/banners/${id}/image?v=1`, target: { restaurantId: `r-${id}`, promo: false, categoryId: `c-${id}` }, ...(s === undefined ? {} : { scene: s }) });
const show = async (banners: Banner[], pricing: PublicPricing | null = null) => {
  vi.spyOn(api, 'banners').mockResolvedValue({ banners, pricing });
  const go = vi.fn();
  const r = render(<BannerCarousel go={go} />);
  await waitFor(() => expect(r.container.querySelector('.bub')).toBeTruthy());
  return { go, ...r };
};
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('bubble slider', () => {
  it('shows name, place and both prices; a tap opens the right group of the menu', async () => {
    const { go, container } = await show([banner('a', scene()), banner('b', scene({ headline: 'Donar' })), banner('c', null)]);
    const slide = container.querySelector('.bub-slide.on')!;
    expect(slide.className).toContain('tone-blue');
    expect(slide.textContent).toContain('Sifat Food');
    expect(slide.querySelector('.bub-now')!.textContent).toBe('49 000');
    expect(slide.querySelector('.bub-old')!.textContent).toBe('60 000');
    fireEvent.click(slide.querySelector('.bub-text')!);
    expect(go).toHaveBeenCalledWith({ name: 'menu', id: 'r-a', cat: 'c-a' });
  });

  it('shows the price the menu shows, service fee included', async () => {
    const pricing: PublicPricing = { mode: 'PERCENT', percentBp: 1000, kneeSom: 0, lowBp: 0, highBp: 0, milestonesSom: [] };
    const { container } = await show([banner('a', scene({ priceSom: 50_000, oldPriceSom: null }))], pricing);
    expect(container.querySelector('.bub-now')!.textContent).toBe('55 000');
    expect(container.querySelector('.bub-old')).toBeNull();
  });

  it('a slide without parts (or from an older server) shows its flat picture, with its title for screen readers', async () => {
    const { container } = await show([banner('a', undefined)]);
    expect(container.querySelector('.bub-slide.flat img')!.getAttribute('src')).toContain('/banners/a/image');
    expect(screen.getByLabelText('Slayd a')).toBeTruthy();
    expect(container.querySelector('.bub-ring')).toBeNull();
  });

  it('falls back to the flat picture when the cut-out cannot be loaded', async () => {
    const { container } = await show([banner('a', scene())]);
    fireEvent.error(container.querySelector('.bub-slide img')!);
    expect(container.querySelector('.bub-slide.flat img')!.getAttribute('src')).toContain('/banners/a/image');
  });

  it('the bubble moves to the next slide, and only the current one can be focused', async () => {
    const { container } = await show([banner('a', scene()), banner('b', scene({ headline: 'Donar' })), banner('c', scene({ headline: 'Pitsa' }))]);
    fireEvent.click(screen.getByLabelText('Keyingi taklif'));
    await waitFor(() => expect(container.querySelector('.bub-slide.on')!.textContent).toContain('Donar'), { timeout: 3000 });
    expect([...container.querySelectorAll('.bub-text')].map(e => (e as HTMLElement).tabIndex)).toEqual([-1, 0, -1]);
  });

  it('two slides are repeated so the bubble always has a next one', async () => {
    const { container } = await show([banner('a', scene()), banner('b', scene())]);
    expect(container.querySelectorAll('.bub-slide')).toHaveLength(4);
  });
});

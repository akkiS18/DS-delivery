// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BannerCarouselSkeleton,
  ChatThreadSkeleton,
  CheckoutSkeleton,
  DeliveryTilesSkeleton,
  HomeBootSkeleton,
  HomeRestaurantsSkeleton,
  ListCardsSkeleton,
  MenuCategoriesSkeleton,
  MenuDishesSkeleton,
  OrderDetailSkeleton,
  OrdersListSkeleton,
  ProfileSkeleton,
  SearchResultsSkeleton,
} from '../src/components/Skeletons';
import { SmoothImage } from '../src/components/SmoothImage';
import { BannerCarousel } from '../src/components/BannerCarousel';
import { api } from '../src/lib/api';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Skeleton components & SmoothImage', () => {
  it('renders every skeleton variant with aria-busy="true"', () => {
    const components = [
      <HomeBootSkeleton key="hb" />,
      <BannerCarouselSkeleton key="bc" />,
      <HomeRestaurantsSkeleton key="hr" />,
      <SearchResultsSkeleton key="sr" />,
      <MenuCategoriesSkeleton key="mc" />,
      <MenuDishesSkeleton key="md" />,
      <OrdersListSkeleton key="ol" />,
      <OrderDetailSkeleton key="od" />,
      <CheckoutSkeleton key="co" />,
      <DeliveryTilesSkeleton key="dt" />,
      <ProfileSkeleton key="pr" />,
      <ListCardsSkeleton key="lc" />,
      <ChatThreadSkeleton key="ct" />,
    ];
    for (const el of components) {
      const { container, unmount } = render(el);
      expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
      unmount();
    }
  });

  it('SmoothImage starts faded and becomes loaded on load event', () => {
    render(<SmoothImage src="/test.webp" alt="Test" />);
    const img = screen.getByAltText('Test');
    expect(img.className).toContain('img-fade');
    expect(img.className).not.toContain('loaded');
    fireEvent.load(img);
    expect(img.className).toContain('loaded');
  });

  it('BannerCarousel shows skeleton while loading then collapses when empty', async () => {
    let resolveBanners!: (v: { banners: [] }) => void;
    vi.spyOn(api, 'banners').mockImplementation(() => new Promise(res => { resolveBanners = res; }));

    const { container } = render(<BannerCarousel go={() => undefined} />);
    expect(container.querySelector('.sk-banners')).toBeTruthy();

    resolveBanners({ banners: [] });
    await waitFor(() => {
      expect(container.querySelector('.sk-banners')).toBeNull();
      expect(container.innerHTML).toBe('');
    });
  });
});

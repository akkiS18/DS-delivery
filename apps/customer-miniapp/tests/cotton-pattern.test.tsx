// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CottonPattern, isWinterSeason } from '../src/components/CottonPattern';

afterEach(cleanup);

describe('isWinterSeason', () => {
  it('returns true for December, January, and February', () => {
    expect(isWinterSeason(new Date(2026, 11, 17))).toBe(true);
    expect(isWinterSeason(new Date(2026, 0, 15))).toBe(true);
    expect(isWinterSeason(new Date(2026, 1, 28))).toBe(true);
  });

  it('returns false for spring, summer, and autumn months', () => {
    expect(isWinterSeason(new Date(2026, 2, 1))).toBe(false);
    expect(isWinterSeason(new Date(2026, 5, 15))).toBe(false);
    expect(isWinterSeason(new Date(2026, 8, 10))).toBe(false);
    expect(isWinterSeason(new Date(2026, 10, 30))).toBe(false);
  });
});

describe('CottonPattern seasonal rendering', () => {
  it('renders snowflake pattern when season is winter', () => {
    const { container } = render(<CottonPattern id="testWinter" season="winter" />);
    const svg = container.querySelector('svg.home-head-pattern');
    expect(svg?.getAttribute('data-season')).toBe('winter');
    expect(container.querySelectorAll('g[stroke="#dff4ff"]').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('g[fill="#b8e8cf"]')).toBeNull();
  });

  it('renders cotton-boll pattern when season is default', () => {
    const { container } = render(<CottonPattern id="testCotton" season="default" />);
    const svg = container.querySelector('svg.home-head-pattern');
    expect(svg?.getAttribute('data-season')).toBe('default');
    expect(container.querySelector('g[fill="#b8e8cf"]')).not.toBeNull();
    expect(container.querySelector('g[stroke="#dff4ff"]')).toBeNull();
  });
});

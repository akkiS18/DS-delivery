// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { TabBar } from '../src/components/ui';

afterEach(cleanup);

it('every tab has its own icon, a readable name and its count; one tab is current', () => {
  const { container } = render(<TabBar route={{ name: 'orders' }} go={() => undefined} orders={2} />);
  const bodies = [...container.querySelectorAll('.ti-body')].map(e => e.innerHTML);
  expect(new Set(bodies).size).toBe(4);
  expect([...container.querySelectorAll('.lbl')].map(e => e.textContent)).toEqual(['Asosiy', 'Buyurtma', 'Yordam', 'Profil']);
  expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  expect(container.querySelector('button.on')!.textContent).toContain('Buyurtma');
  expect(screen.getByText('2').className).toBe('dot');
});

// @vitest-environment jsdom
/**
 * Full-screen map picker contract (design of 2026-12-22):
 * - one question, one field, one button; the "save for next time" switch only where the caller asks for it (checkout)
 * - the search is a page of its own: a chosen landmark fills the address and closes it
 * - a too short address is not saved: the field gets the focus and says why
 * - the back button at the top left leaves without saving
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  easeTo: vi.fn(),
  setPadding: vi.fn(),
  landmarks: [
    { id: 'l1', name: 'Paxtachi Dehqon Bozori', kind: 'MARKET', lat: 40.031, lng: 65.668 },
    { id: 'l2', name: 'Tuman hokimiyati', kind: 'GOV', lat: 40.032, lng: 65.669 },
  ],
}));

vi.mock('maplibre-gl', () => {
  class MockMap {
    touchZoomRotate = { disableRotation: () => undefined };
    private handlers = new Map<string, Array<(e?: unknown) => void>>();
    on(ev: string, cb: (e?: unknown) => void) {
      const list = this.handlers.get(ev) ?? [];
      list.push(cb);
      this.handlers.set(ev, list);
      if (ev === 'load') queueMicrotask(() => cb());
    }
    setPadding = mock.setPadding;
    getCenter() { return { lat: 40.0305, lng: 65.6672 }; }
    getZoom() { return 16; }
    easeTo = mock.easeTo;
    project() { return { x: 180, y: 200 }; }
    getLayer() { return undefined; }
    setLayoutProperty() { /* noop */ }
    setStyle() { /* noop */ }
    remove() { /* noop */ }
  }
  class MockMarker {
    setLngLat() { return this; }
    addTo() { return this; }
    remove() { /* noop */ }
  }
  return { Map: MockMap, Marker: MockMarker };
});

vi.mock('../src/lib/pmtilesMap', () => ({
  loadPaxtachiArchive: async () => 'pmtiles://mock',
  buildVectorStyle: () => ({}),
  isDarkTheme: () => false,
}));

vi.mock('../src/lib/api', async orig => {
  const real = await orig<typeof import('../src/lib/api')>();
  return {
    ...real,
    api: {
      ...real.api,
      landmarks: async () => ({ landmarks: mock.landmarks }),
    },
  };
});

import MapPicker from '../src/components/MapPicker';

const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });

describe('MapPicker full-screen Yandex-style sheet', () => {
  beforeEach(() => {
    mock.easeTo.mockClear();
    mock.setPadding.mockClear();
  });
  afterEach(() => {
    cleanup();
    document.body.style.overflow = '';
  });

  it('asks one thing, with no switch unless the caller wants it', async () => {
    const props = { value: null, addressText: '', onSave: vi.fn(), onCancel: vi.fn() };
    const { rerender } = render(<MapPicker {...props} />);
    await flush();
    expect(screen.getByRole('dialog', { name: 'Xarita' })).toBeTruthy();
    expect(screen.getByText('Uyingiz qayerda?')).toBeTruthy();
    expect(screen.getByLabelText('Manzil (qo‘lda yozish)')).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    const onKeep = vi.fn();
    rerender(<MapPicker {...props} keep onKeep={onKeep} />);
    fireEvent.click(screen.getByRole('switch'));
    expect(onKeep).toHaveBeenCalledWith(false);
  });

  it('search page: picking a landmark fills the address and closes it; so does choosing on the map', async () => {
    render(<MapPicker value={null} addressText="" onSave={vi.fn()} onCancel={vi.fn()} />);
    await flush();
    const open = () => fireEvent.click(screen.getByText('Joy yoki mo‘ljal qidirish'));
    open();
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.click(screen.getByText('Xaritadan qo‘lda belgilash'));
    expect(screen.queryByRole('listbox')).toBeNull();
    open();
    fireEvent.change(screen.getByPlaceholderText('Joy yoki mo‘ljal qidirish'), { target: { value: 'Bozor' } });
    fireEvent.click(screen.getByText('Paxtachi Dehqon Bozori'));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect((screen.getByLabelText('Manzil (qo‘lda yozish)') as HTMLInputElement).value).toBe('Paxtachi Dehqon Bozori');
    expect(mock.easeTo).toHaveBeenCalled();
  });

  it('saves only a usable address, with its point; back leaves without saving', async () => {
    const onSave = vi.fn(); const onCancel = vi.fn();
    render(<MapPicker value={{ lat: 40.031, lng: 65.668 }} addressText="" onSave={onSave} onCancel={onCancel} />);
    await flush();
    fireEvent.click(screen.getByText('Uy yoki mo‘ljalni yozing'));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText('Manzilni to‘liqroq yozing (kamida 3 belgi)')).toBeTruthy();
    const field = screen.getByLabelText('Manzil (qo‘lda yozish)');
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: 'Ziyovuddin ko‘chasi, 45-uy' } });
    fireEvent.click(screen.getByText('Shu manzilni saqlash'));
    expect(onSave).toHaveBeenCalledWith({ addressText: 'Ziyovuddin ko‘chasi, 45-uy', lat: 40.031, lng: 65.668 });
    fireEvent.click(screen.getByRole('button', { name: 'Yopish' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

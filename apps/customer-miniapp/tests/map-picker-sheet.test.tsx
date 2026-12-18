// @vitest-environment jsdom
/**
 * Full-screen Yandex-style MapPicker UI contract:
 * - opens full-screen without "Yaqin joylar" chips
 * - search input expands results, selecting a landmark fills address & closes search
 * - manual address input validates and passes edited text + coordinates to onSave
 * - "Bekor qilish" and top-left Back button invoke onCancel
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

  it('opens full-screen with search, manual address, cancel and save, and no Yaqin joylar', async () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    render(<MapPicker value={null} addressText="" onSave={onSave} onCancel={onCancel} />);
    await flush();

    expect(screen.getByRole('dialog', { name: 'Xarita' })).toBeTruthy();
    expect(screen.getByPlaceholderText('Joy yoki mo‘ljal qidirish...')).toBeTruthy();
    expect(screen.getByLabelText('Manzil (qo‘lda yozish)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bekor qilish' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Saqlash' })).toBeTruthy();
    expect(screen.queryByText('Yaqin joylar')).toBeNull();
  });

  it('focusing search lists landmarks, picking one fills address and closes search, and pick-on-map closes search', async () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    render(<MapPicker value={null} addressText="" onSave={onSave} onCancel={onCancel} />);
    await flush();

    const search = screen.getByPlaceholderText('Joy yoki mo‘ljal qidirish...');
    fireEvent.focus(search);
    expect(screen.getByRole('listbox')).toBeTruthy();
    expect(screen.getByText('Paxtachi Dehqon Bozori')).toBeTruthy();

    fireEvent.click(screen.getByText('Xaritadan qo‘lda belgilash'));
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'Bozor' } });
    fireEvent.click(screen.getByText('Paxtachi Dehqon Bozori'));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect((screen.getByLabelText('Manzil (qo‘lda yozish)') as HTMLInputElement).value).toBe('Paxtachi Dehqon Bozori');
    expect(mock.easeTo).toHaveBeenCalled();
  });

  it('validates manual address and calls onSave with edited text and coordinates, or onCancel on cancel/back', async () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    render(<MapPicker value={{ lat: 40.031, lng: 65.668 }} addressText="" onSave={onSave} onCancel={onCancel} />);
    await flush();

    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText('Manzilni to‘liqroq yozing (kamida 3 belgi)')).toBeTruthy();

    const addrInput = screen.getByLabelText('Manzil (qo‘lda yozish)');
    fireEvent.change(addrInput, { target: { value: 'Ziyovuddin ko‘chasi, 45-uy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Saqlash' }));
    expect(onSave).toHaveBeenCalledWith({
      addressText: 'Ziyovuddin ko‘chasi, 45-uy',
      lat: 40.031,
      lng: 65.668,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Bekor qilish' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yopish' }));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});

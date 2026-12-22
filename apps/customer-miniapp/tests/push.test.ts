// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { enableOrderPush } from '../src/lib/push';

const plugin = (r: { on: boolean; token: string | null; supported?: boolean }) => ({ enable: vi.fn(async (_: { ask: boolean }) => ({ supported: true, ...r })) });

describe('order push', () => {
  beforeEach(() => localStorage.clear());

  it('asks Android only once, and never on a plain start', async () => {
    const p = plugin({ on: true, token: 'tok' });
    const send = vi.fn(async () => {});
    await enableOrderPush(false, p, send);
    await enableOrderPush(true, p, send);
    await enableOrderPush(true, p, send);
    expect(p.enable.mock.calls.map(c => c[0].ask)).toEqual([false, true, false]);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('a build without Firebase does not use up the one question', async () => {
    const send = vi.fn(async () => {});
    await enableOrderPush(true, plugin({ supported: false, on: false, token: null }), send);
    const p = plugin({ on: true, token: 'tok' });
    await enableOrderPush(true, p, send);
    expect(p.enable).toHaveBeenCalledWith({ ask: true });
  });

  it('sends nothing when notifications are off or there is no token, and swallows errors', async () => {
    const send = vi.fn(async () => {});
    expect(await enableOrderPush(true, plugin({ on: false, token: null }), send)).toBe(false);
    expect(await enableOrderPush(true, plugin({ on: true, token: null }), send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(await enableOrderPush(false, plugin({ on: true, token: 'tok' }), async () => { throw new Error('offline'); })).toBe(false);
  });
});

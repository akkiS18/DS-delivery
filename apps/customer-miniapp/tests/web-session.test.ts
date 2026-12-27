// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const tg = { initData: '' };
vi.mock('../src/lib/telegram', () => ({ getInitData: () => tg.initData }));

type Call = { url: string; init: { method: string; headers: Record<string, string>; credentials?: string } };
let calls: Call[] = [];
let answer: (url: string) => number;
const boots = () => calls.filter(c => c.url.endsWith('/guest/web-session')).length;
const client = async () => (await import('../src/lib/api')).api;

beforeEach(() => {
  vi.resetModules();
  window.localStorage.clear();
  tg.initData = ''; calls = [];
  answer = () => 200;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: Call['init']) => {
    calls.push({ url, init });
    const status = answer(url);
    return { ok: status < 400, status, headers: new Headers(), json: async () => (status < 400 ? {} : { error: 'X' }) };
  }));
});

describe('the app in a plain browser', () => {
  it('signs in once for parallel calls, then sends only the web mark: no credential is ever in a script\'s hands', async () => {
    const api = await client();
    await Promise.all([api.me(), api.config(), api.restaurants(undefined as never)]);
    expect(boots()).toBe(1);
    for (const c of calls) {
      expect(c.init.headers['X-DS-Web']).toBe('1');
      expect(c.init.headers.Authorization).toBeUndefined();
      expect(c.init.credentials).toBe('same-origin');
    }
    vi.resetModules(); calls = []; // the next visit
    await (await client()).me();
    expect(boots()).toBe(0);
  });

  it('an ended session is renewed once, however many calls fail together', async () => {
    window.localStorage.setItem('ds.web.v1', '1');
    let alive = false;
    answer = url => { if (url.endsWith('/web-session')) { alive = true; return 201; } return alive ? 200 : 401; };
    const api = await client();
    await Promise.all([api.me(), api.config(), api.restaurants(undefined as never)]);
    expect(boots()).toBe(1);
  });

  it('a browser that refuses cookies does not loop', async () => {
    answer = url => (url.endsWith('/web-session') ? 201 : 401);
    const api = await client();
    await expect(api.me()).rejects.toMatchObject({ status: 401 });
    expect(boots()).toBe(2);
  });

  it('on any other address the old "open in Telegram" answer stays; a busy server is not mistaken for it', async () => {
    for (const status of [403, 404]) { answer = () => status; await expect((await client()).me()).rejects.toMatchObject({ status: 401, code: 'NO_TELEGRAM' }); vi.resetModules(); }
    answer = () => 429;
    await expect((await client()).me()).rejects.toMatchObject({ status: 429, code: 'TOO_MANY_REQUESTS' });
  });

  it('inside Telegram nothing changes', async () => {
    tg.initData = 'signed';
    await (await client()).me();
    expect(boots()).toBe(0);
    expect(calls[0]!.init.headers).toMatchObject({ Authorization: 'tma signed' });
    expect(calls[0]!.init.headers['X-DS-Web']).toBeUndefined();
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installKind, isIos, phoneLang, type Device } from '../src/lib/install';

vi.mock('../src/state', () => ({ useApp: () => ({ toast: () => undefined }) }));

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const dev = (userAgent: string, more: Partial<Device> = {}): Device => ({ userAgent, touchPoints: 5, standalone: false, telegramWebview: false, ...more });
const safari = (v: string) => `${IPHONE} Version/${v} Mobile/15E148 Safari/604.1`;

describe('which install guide a phone gets', () => {
  it('Safari: by its own version, because the iOS number in the text is frozen', () => {
    expect(installKind(dev(safari('27.0')))).toBe('menu27');
    expect(installKind(dev(safari('26.1')))).toBe('menu26');
    expect(installKind(dev(safari('18.5')))).toBe('share');
    expect(installKind(dev(safari('16.6')))).toBe('share');
  });
  it('a page inside another app has to be opened in Safari first', () => {
    expect(installKind(dev(`${IPHONE} Mobile/15E148 Instagram 400.0.0 (iPhone15,2; iOS 18_7)`))).toBe('inapp');
    expect(installKind(dev(`${IPHONE} Mobile/15E148 [FBAN/FBIOS;FBAV/500.0]`))).toBe('inapp');
    expect(installKind(dev(`${IPHONE} Mobile/15E148`))).toBe('inapp'); // no Version/: some app's own page
    expect(installKind(dev(safari('26.0'), { telegramWebview: true }))).toBe('inapp');
  });
  it('iPad (which calls itself a Mac) and Chrome on an iPhone: the button at the top', () => {
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
    expect(installKind(dev(mac))).toBe('top');
    expect(installKind(dev(mac, { touchPoints: 0 }))).toBeNull(); // a real Mac
    expect(installKind(dev(`${IPHONE} CriOS/140.0 Mobile/15E148 Safari/604.1`))).toBe('top');
  });
  it('nothing when it is already opened from its icon, and nothing on a computer; Android goes to Play Market', () => {
    expect(installKind(dev(safari('26.0'), { standalone: true }))).toBeNull();
    expect(installKind(dev('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0', { touchPoints: 0 }))).toBeNull();
    expect(installKind(dev('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/140.0 Mobile'))).toBe('android');
    expect(isIos(dev('Mozilla/5.0 (Linux; Android 14; Pixel 8)'))).toBe(false);
  });
  it('button names: English phones in English, all others in Russian (an iPhone has no Uzbek)', () => {
    expect([phoneLang('en-US'), phoneLang('ru-RU'), phoneLang('uz-UZ'), phoneLang(undefined)]).toEqual(['en', 'ru', 'ru', 'ru']);
  });
});

describe('the guide', () => {
  afterEach(cleanup);
  it('four steps on a new iPhone, three on an older one, and the button names change with the language', async () => {
    const { InstallGuide } = await import('../src/components/InstallCard');
    const { rerender } = render(<InstallGuide kind="menu26" onClose={() => undefined} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Ruscha' }));
    expect(screen.getByText('«На экран „Домой“» ni bosing')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Inglizcha' }));
    expect(screen.getByText('“Add to Home Screen” ni bosing')).toBeTruthy();
    rerender(<InstallGuide kind="share" onClose={() => undefined} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });
  it('inside Instagram ordering stays one tap away', async () => {
    const { InstallGuide } = await import('../src/components/InstallCard');
    const close = vi.fn();
    render(<InstallGuide kind="inapp" onClose={close} />);
    fireEvent.click(screen.getByRole('button', { name: 'O‘rnatmasdan buyurtma berish' }));
    expect(close).toHaveBeenCalledOnce();
  });
});

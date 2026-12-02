"""
Google Play phone screenshots for the customer app (owner request 2026-12-02): each real phone screenshot from src/ sits in a phone frame on a
brand-coloured background with a short Uzbek headline (new alphabet: ö ğ ş ç), rendered by headless Chrome to out/NN-name.png, 1080x1920
(9:16, what Play wants for phone screenshots and for the larger "promotional" placements). out/preview.png shows all of them side by side.

    python docs/play-store/screenshots/build.py

To change a text or a colour, edit SHOTS below and run it again. The status bar of each screenshot is replaced by a clean one (9:41, full
battery). Source screenshots are 576x1280 from the owner's phone; "cover_from" hides everything below that height (the keyboard on the search shot).
"""
import pathlib, subprocess, tempfile
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
W, H = 1080, 1920

# name, source, headline (two lines max), sub line, background [dark, light], cover_from (source px or None)
SHOTS = [
    ("01-asosiy", "home.jpg", "Sevimli restoranlar<br>bir joyda", "Aksiyalar va yangi taomlar har kuni", ("#055b41", "#0e9369"), None),
    ("02-menyu", "menu.jpg", "Menyuni köring,<br>bir bosişda qöşing", "Rasmlar, narxlar va porsiyalar", ("#132425", "#335a5b"), None),
    ("03-savat", "cart.jpg", "Savatda hammasi<br>aniq", "Taomlar narxi va xizmat haqi oldindan körinadi", ("#8f5c12", "#cf9636"), None),
    ("04-qidiruv", "search.jpg", "Istagan taomingizni<br>toping", "Taom yoki restoran nomini yozing", ("#0f4f5a", "#23808c"), 804),
]

SRC_W, SRC_H, STATUS_H = 576, 1280, 46   # the phone's status bar is the top 46 px of the source
SCREEN_W = 612
SCALE = SCREEN_W / SRC_W
SCREEN_H = round(SRC_H * SCALE)

STATUS_ICONS = """
<svg width="128" height="26" viewBox="0 0 128 26" aria-hidden="true">
  <g fill="#1b3031">
    <rect x="0" y="17" width="5" height="7" rx="1.2"/><rect x="8" y="12" width="5" height="12" rx="1.2"/><rect x="16" y="7" width="5" height="17" rx="1.2"/><rect x="24" y="2" width="5" height="22" rx="1.2"/>
    <path d="M52 22.5l-4-4.4a5.8 5.8 0 0 1 8 0z"/><path d="M42.6 13.6a13 13 0 0 1 18.8 0l-2.6 2.8a9.3 9.3 0 0 0-13.6 0z"/><path d="M37.6 8.4a20 20 0 0 1 28.8 0l-2.6 2.8a16.3 16.3 0 0 0-23.6 0z"/>
    <rect x="78" y="5" width="42" height="18" rx="5" fill="none" stroke="#1b3031" stroke-width="2.4"/><rect x="81.5" y="8.5" width="35" height="11" rx="2.6"/><rect x="122" y="10" width="3.4" height="8" rx="1.4"/>
  </g>
</svg>"""


def page(shot):
    name, src, title, sub, (c1, c2), cover = shot
    cover_html = ""
    if cover:
        top = round(cover * SCALE)
        cover_html = f'<div class="cover" style="top:{top}px"></div>'
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
@font-face {{ font-family: Onest; src: url(fonts/onest-latin-wght-normal.woff2) format('woff2'); font-weight: 100 900;
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+2074, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }}
@font-face {{ font-family: Onest; src: url(fonts/onest-latin-ext-wght-normal.woff2) format('woff2'); font-weight: 100 900;
  unicode-range: U+0100-02AF, U+0304, U+0308, U+0329, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF; }}
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{ width: {W}px; height: {H}px; overflow: hidden; }}
body {{ font-family: Onest, sans-serif; color: #fff; position: relative;
  background: radial-gradient(circle at 85% 8%, rgba(255,255,255,.16) 0 220px, transparent 221px),
              radial-gradient(circle at 6% 62%, rgba(255,255,255,.07) 0 300px, transparent 301px),
              linear-gradient(160deg, {c2} 0%, {c1} 75%); }}
.brand {{ position: absolute; left: 84px; top: 84px; display: flex; align-items: center; gap: 16px; font-size: 32px; font-weight: 800; letter-spacing: -.01em; }}
.brand img {{ width: 60px; height: 60px; border-radius: 16px; box-shadow: 0 6px 16px rgba(0,0,0,.25); }}
h1 {{ position: absolute; left: 84px; right: 84px; top: 196px; font-size: 82px; line-height: 1.04; font-weight: 800; letter-spacing: -.025em; }}
p {{ position: absolute; left: 84px; right: 84px; top: 390px; font-size: 36px; line-height: 1.25; font-weight: 600; color: rgba(255,255,255,.86); }}
.phone {{ position: absolute; left: {(W - SCREEN_W - 36) // 2}px; top: 500px; width: {SCREEN_W + 36}px; height: {SCREEN_H + 36}px; padding: 18px;
  border-radius: 78px; background: #0d1616; box-shadow: 0 0 0 3px rgba(255,255,255,.14) inset, 0 50px 90px -20px rgba(0,0,0,.55); }}
.screen {{ position: relative; width: {SCREEN_W}px; height: {SCREEN_H}px; border-radius: 60px; overflow: hidden; background: #f5fbf7; }}
.screen > img {{ display: block; width: {SCREEN_W}px; height: {SCREEN_H}px; }}
.status {{ position: absolute; left: 0; right: 0; top: 0; height: {round(STATUS_H * SCALE)}px; background: #fafafa; display: flex; align-items: center;
  justify-content: space-between; padding: 0 44px 0 52px; color: #1b3031; font-size: 25px; font-weight: 700; }}
.status svg {{ width: 104px; height: 22px; }}
.punch {{ position: absolute; left: 50%; top: 13px; width: 24px; height: 24px; margin-left: -12px; border-radius: 50%; background: #0d1616; }}
.cover {{ position: absolute; left: 0; right: 0; bottom: 0; background: linear-gradient(to bottom, rgba(245,251,247,0) 0, #f5fbf7 4px); }}
</style></head><body>
<div class="brand"><img src="../icon-512.png" alt="">DS Buyurtma</div>
<h1>{title}</h1>
<p>{sub}</p>
<div class="phone"><div class="screen">
  <img src="src/{src}" alt="">
  {cover_html}
  <div class="status"><span>9:41</span>{STATUS_ICONS}</div>
  <span class="punch"></span>
</div></div>
</body></html>"""


def render(html_path, png_path, w, h):
    with tempfile.TemporaryDirectory() as profile:
        subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files",
                        f"--user-data-dir={profile}", "--force-device-scale-factor=1", f"--window-size={w},{h}",
                        "--virtual-time-budget=3000", f"--screenshot={png_path}", html_path.as_uri()], check=True, capture_output=True)
    im = Image.open(png_path).convert("RGB")
    if im.size != (w, h):
        im = im.crop((0, 0, w, h))
    im.save(png_path, optimize=True)


def main():
    out = ROOT / "out"
    out.mkdir(exist_ok=True)
    made = []
    for shot in SHOTS:
        html = ROOT / f"_{shot[0]}.html"
        html.write_text(page(shot), encoding="utf-8")
        png = out / f"{shot[0]}.png"
        try:
            render(html, png, W, H)
        finally:
            html.unlink(missing_ok=True)
        made.append(png)
        print(png.relative_to(ROOT), Image.open(png).size)
    # one picture with all of them, to look at quickly
    thumbs = [Image.open(p).resize((W // 3, H // 3)) for p in made]
    sheet = Image.new("RGB", (len(thumbs) * (W // 3 + 24) + 24, H // 3 + 48), "#e9efec")
    for i, t in enumerate(thumbs):
        sheet.paste(t, (24 + i * (W // 3 + 24), 24))
    sheet.save(out / "preview.png", optimize=True)
    print("out/preview.png")


if __name__ == "__main__":
    main()

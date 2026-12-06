"""Box-style deal-arithmetic reel (owner-approved 2026-12-05; ported from video/opportunity_sample/make_laura.py).

2026-12-06 owner: page 2 dropped (it was seen by ~10 % of viewers, 0 comments) - the reel is 9 s and ends on the
monthly total; the comment ask lives in the caption only. draw_cta_page is kept for reference but no longer used.
Was: Page 1 (0-8.7 s): white boxes with the buyer / seller / "You connected them." lines, a dark box with the
two numbers lines, an orange box with the monthly total (held ~2.5 s, cover frame at 7.8 s).
Page 2 (8.7-12 s): dimmed footage, orange "Buying or selling X?", "Comment below 👇", a white form card
(📦 What / ⚖️ How much / 📍 Where), then one line "🤝 Find your next buyer or seller here."
2026-12-05 owner: drop "We take no cut" (saying it makes people suspect it), fewer words, bigger form text.
Works on Windows (Segoe UI Emoji) and on the Ubuntu runner (Noto Color Emoji, a bitmap font that only
loads at size 109, so every emoji is drawn at 109 and scaled)."""
import os, subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
W, H = 1080, 1920
INTER = str(HERE / "fonts" / "Inter-VF.ttf")   # SIL OFL 1.1, see fonts/Inter-OFL.txt
MUSIC = str(HERE / "music" / "05_relaxing_musicforvideos.mp3")
EMOJI_FONTS = [os.environ.get("EMOJI_FONT", ""), "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf",
               "C:/Windows/Fonts/seguiemj.ttf"]
DUR = 9.0
THUMB_MS = 7800

_fc = {}
def F(wght, s):
    k = (wght, s)
    if k not in _fc:
        f = ImageFont.truetype(INTER, s); vals = []
        for ax in f.get_variation_axes():
            n = ax["name"] if isinstance(ax["name"], str) else ax["name"].decode()
            vals.append(wght if "eight" in n else (32 if "ptical" in n else ax.get("default", ax["minimum"])))
        f.set_variation_by_axes(vals); _fc[k] = f
    return _fc[k]

_emo_font = None
def _emoji_font():
    global _emo_font
    if _emo_font is None:
        for p in EMOJI_FONTS:
            if p and Path(p).exists():
                _emo_font = ImageFont.truetype(p, 109); break
        else:
            raise SystemExit("no colour emoji font found (apt install fonts-noto-color-emoji)")
    return _emo_font

_ei = {}
def emoji_img(ch, px):
    """the emoji as an RGBA image px tall"""
    k = (ch, px)
    if k not in _ei:
        f = _emoji_font(); im = Image.new("RGBA", (180, 180), (0, 0, 0, 0))
        ImageDraw.Draw(im).text((90, 90), ch, font=f, anchor="mm", embedded_color=True)
        bb = im.getbbox() or (0, 0, 1, 1); im = im.crop(bb)
        _ei[k] = im.resize((max(1, round(im.width * px / im.height)), px), Image.LANCZOS)
    return _ei[k]

def _isemo(ch): return ord(ch) >= 0x2190 and ch not in "’‘“”–—…"
def _runs(s):
    s = s.replace("\ufe0f", "").replace("\u200d", ""); out = []
    for ch in s:
        e = _isemo(ch)
        if out and out[-1][0] == e and not e: out[-1][1] += ch
        else: out.append([e, ch])
    return out
def _epx(font): return int(font.size * 0.98)
def rlen(d, s, font):
    return sum((emoji_img(t, _epx(font)).width + 10) if e else d.textlength(t, font=font) for e, t in _runs(s))
def rdraw(im, d, xy, s, font, fill, anchor="mm"):
    x, y = xy; w = rlen(d, s, font)
    if anchor[0] == "m": x -= w / 2
    for e, t in _runs(s):
        if e:
            g = emoji_img(t, _epx(font)); im.alpha_composite(g, (int(x), int(y - g.height / 2))); x += g.width + 10
        else:
            d.text((x, y), t, font=font, fill=fill, anchor="lm"); x += d.textlength(t, font=font)

def _wrap(d, text, font, maxw):
    out, cur = [], ""
    for w in text.split():
        t = (cur + " " + w).strip()
        if rlen(d, t, font) <= maxw: cur = t
        else: out.append(cur); cur = w
    out.append(cur); return out

def bal_wrap(d, text, font, maxw):
    if rlen(d, text, font) <= maxw: return [text]
    w = text.split(); best = None
    for i in range(1, len(w)):
        a, b = " ".join(w[:i]), " ".join(w[i:])
        m = max(rlen(d, a, font), rlen(d, b, font))
        if m <= maxw and (best is None or m < best[0]): best = (m, [a, b])
    return best[1] if best else _wrap(d, text, font, maxw)

def draw_cta_page(im, cta):
    cx = W // 2
    im.alpha_composite(Image.new("RGBA", (W, H), (0, 0, 0, 120)))
    d = ImageDraw.Draw(im)
    orange, ink, grey = (255, 140, 20, 245), (17, 17, 17), (85, 85, 85)
    for k, t in cta:
        if k == "cta":
            head, examples = t.split("|")
            fh = F(800, 74)
            while d.textlength(head, font=fh) > 900: fh = F(800, fh.size - 4)
            tw = d.textlength(head, font=fh)
            d.rounded_rectangle([cx - tw / 2 - 40, 400, cx + tw / 2 + 40, 520], 24, fill=orange)
            d.text((cx, 460), head, font=fh, fill=ink, anchor="mm")
            rdraw(im, d, (cx, 610), "Comment below 👇", F(800, 62), (255, 255, 255))
            rows = [("📦", "What", examples), ("⚖️", "How much", "tonnes a month"), ("📍", "Where", "port or country")]
            x0, x1, y0, rh = 80, 1000, 690, 150
            d.rounded_rectangle([x0, y0, x1, y0 + rh * 3 + 30], 28, fill=(255, 255, 255, 242))
            for i, (emo, lab, ex) in enumerate(rows):
                yc = y0 + 15 + rh * (i + 0.5)
                rdraw(im, d, (x0 + 40, yc), emo, F(700, 72), ink, anchor="lm")
                d.text((x0 + 150, yc - 28), lab, font=F(800, 56), fill=ink, anchor="lm")
                fe = F(600, 48)
                while d.textlength(ex, font=fe) > x1 - x0 - 190: fe = F(600, fe.size - 2)
                d.text((x0 + 150, yc + 32), ex, font=fe, fill=grey, anchor="lm")
                if i < 2: d.line([x0 + 150, y0 + 15 + rh * (i + 1), x1 - 40, y0 + 15 + rh * (i + 1)], fill=(220, 220, 220), width=2)
        else:
            f2 = F(800, 56)
            while rlen(d, t, f2) > 960: f2 = F(800, f2.size - 2)
            rdraw(im, d, (cx, 1290), t, f2, (255, 196, 90))

def state_png(ALL, lines, path):
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    fonts = {"big": F(650, 64), "small": F(700, 46), "total": F(800, 94)}
    lh = {"big": 78, "small": 62, "total": 124}
    padx, pady = 34, 22; cx = W // 2; maxw = 940
    cta = [(k, t) for _, k, t in lines if k.startswith("cta")]
    if cta:
        draw_cta_page(im, cta); im.save(path); return
    blocks = []
    smalls = [t for _, k, t in ALL if k == "small"]
    for _, k, t in ALL:
        if k == "big": blocks.append(("big", bal_wrap(d, t, fonts["big"], maxw), [t]))
        elif k == "total": blocks.append(("total", [t], [t]))
        elif k == "small" and t == smalls[0]: blocks.append(("small", smalls, smalls))
    gap_after = {"big": 22, "small": 70, "total": 0}
    hts = [len(l) * lh[k] + 2 * pady for k, l, _ in blocks]
    tops = {"small": 1070}
    y = 430
    shown = {t for _, _, t in lines}
    for (k, ls, keys), h in zip(blocks, hts):
        y = max(y, tops.get(k, 0))
        vis = [ln for ln in ls if ln in shown] if k == "small" else (ls if keys[0] in shown else [])
        if vis:
            w = max(rlen(d, ln, fonts[k]) for ln in ls) + 2 * padx + (20 if k == "total" else 0)
            fill = {"big": (255, 255, 255, 222), "small": (20, 22, 26, 200), "total": (255, 140, 20, 240)}[k]
            col = {"big": (17, 17, 17), "small": (250, 208, 80), "total": (17, 17, 17)}[k]
            bh = len(vis) * lh[k] + 2 * pady if k == "small" else h
            d.rounded_rectangle([cx - w / 2, y, cx + w / 2, y + bh], 22, fill=fill)
            for i, ln in enumerate(vis):
                rdraw(im, d, (cx, y + pady + lh[k] * (i + 0.5)), ln, fonts[k], col)
        y += h + gap_after[k]
    im.save(path)

def money(x): return f"${x:,.2f}" if x != int(x) else f"${int(x):,}"

def lines_for(row):
    t, fee = row["tonnes"], row["fee"]
    return [(0.0, "big", row["buyer"]), (1.5, "big", row["seller"]), (3.0, "big", "🤝 You connected them."),
            (4.5, "small", f"📦 {t:,} T EVERY MONTH"), (5.3, "small", f"💵 {money(fee)} PER TONNE FINDER'S FEE"),
            (6.2, "total", f"💰 {money(t * fee)} a month")]

def caption_for(row):
    plain = lambda x: x.split(" ", 1)[1]
    t, fee = row["tonnes"], row["fee"]
    return f"""{plain(row['buyer'])} {plain(row['seller'])} You connected them.

{t:,} t every month at {money(fee)} a tonne = {money(t * fee)} a month, for as long as the contract runs.

You never own the {row['product']}. Your job is to find both sides, check they are real and keep the paperwork moving.

(Example numbers, not a promise of earnings.)

Buying or selling {row['head']} right now? Put it in the comments 👇
• what you have or need ({row['ex']}…)
• how many tonnes a month
• which port or country

This is the place to find your next buyer or seller. Always check who you deal with."""

def render(row, shots, out, work):
    """shots: [(path, start_s, end_s), ...] adding up to DUR (9 s)"""
    work = Path(work); work.mkdir(parents=True, exist_ok=True)
    ALL = lines_for(row); pngs = []
    for i in range(len(ALL)):
        p = str(work / f"s{i}.png"); state_png(ALL, ALL[:i + 1], p); pngs.append(p)
    dur = sum(b - a for _, a, b in shots)
    args = ["ffmpeg", "-y", "-v", "error"]
    for clip, a, b in shots: args += ["-ss", str(a), "-t", str(b - a), "-i", str(clip)]
    for p in pngs: args += ["-loop", "1", "-t", str(dur), "-i", p]
    args += ["-i", MUSIC]
    n = len(shots); fc = ""
    for i in range(n):
        fc += f"[{i}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1[c{i}];"
    fc += "".join(f"[c{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0[base];"
    last = "base"
    for j, (t, _, _) in enumerate(ALL):
        end = ALL[j + 1][0] if j + 1 < len(ALL) else dur + 1
        fc += f"[{last}][{n + j}:v]overlay=0:0:enable='between(t,{t},{end - 0.001})'[o{j}];"; last = f"o{j}"
    fc += f"[{last}]format=yuv420p[v];[{n + len(pngs)}:a]atrim=0:{dur},afade=t=in:d=0.3,afade=t=out:st={dur - 0.8}:d=0.8[a]"
    args += ["-filter_complex", fc, "-map", "[v]", "-map", "[a]", "-t", str(dur), "-c:v", "libx264", "-crf", "19",
             "-preset", "medium", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(out)]
    subprocess.run(args, check=True)
    return out

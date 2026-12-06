"""Box-style deal-arithmetic reel, 9 s (owner-approved layout 2026-12-06; ported from video/opportunity_sample).

Orange headline "How does a commodity broker work?" from frame 0; white boxes with the buyer / seller /
"You connected them." lines (no emoji - owner: cleaner), a dark box with "N TONNES EVERY MONTH" and the fee,
an orange box with the monthly total, then from 6.8 s the comment ask written for brokers (they hold one side,
not the goods): white "Got a buyer or a seller? Comment it." + dark "The other side could be in the comments."
The deals are examples, so the ask never implies this deal is real. Footage changes every ~2.25 s (4 shots).
History: page 2 (comment form) dropped 2026-12-06 - reached ~10 % of viewers, 0 comments."""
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

def noemo(t):
    """drop a leading emoji (rows.json lines start with one; owner 2026-12-06: no emoji on screen)"""
    return t.split(" ", 1)[1] if t and _isemo(t[0]) else t

def pill(im, d, cy_top, text, font, fill, col, maxw=1000, pad=28):
    while rlen(d, text, font) + 2 * pad > maxw: font = F(800, font.size - 2)
    w = rlen(d, text, font) + 2 * pad; h = font.size + 36; cx = W // 2
    d.rounded_rectangle([cx - w / 2, cy_top, cx + w / 2, cy_top + h], 22, fill=fill)
    rdraw(im, d, (cx, cy_top + h / 2), text, font, col)

ORANGE, WHITE, DARK = (255, 140, 20, 240), (255, 255, 255, 240), (20, 22, 26, 215)

def state_png(ALL, lines, path):
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    fonts = {"big": F(650, 64), "small": F(700, 46), "total": F(800, 94)}
    lh = {"big": 78, "small": 62, "total": 124}
    padx, pady = 34, 22; cx = W // 2; maxw = 940
    shown = {t for _, _, t in lines}
    for _, k, t in ALL:
        if k == "head" and t in shown: pill(im, d, 205, t, F(800, 54), ORANGE, (17, 17, 17))
    blocks = []
    smalls = [t for _, k, t in ALL if k == "small"]
    for _, k, t in ALL:
        if k == "big": blocks.append(("big", bal_wrap(d, t, fonts["big"], maxw), [t]))
        elif k == "total": blocks.append(("total", [t], [t]))
        elif k == "small" and t == smalls[0]: blocks.append(("small", smalls, smalls))
    gap_after = {"big": 22, "small": 70, "total": 0}
    hts = [len(l) * lh[k] + 2 * pady for k, l, _ in blocks]
    tops = {"small": 930}
    y = 330            # stack sits high so the comment ask stays above Instagram's caption area
    for (k, ls, keys), h in zip(blocks, hts):
        y = max(y, tops.get(k, 0))
        vis = [ln for ln in ls if ln in shown] if k == "small" else (ls if keys[0] in shown else [])
        if vis:
            w = max(rlen(d, ln, fonts[k]) for ln in ls) + 2 * padx + (20 if k == "total" else 0)
            fill = {"big": (255, 255, 255, 222), "small": (20, 22, 26, 200), "total": ORANGE}[k]
            col = {"big": (17, 17, 17), "small": (250, 208, 80), "total": (17, 17, 17)}[k]
            bh = len(vis) * lh[k] + 2 * pady if k == "small" else h
            d.rounded_rectangle([cx - w / 2, y, cx + w / 2, y + bh], 22, fill=fill)
            for i, ln in enumerate(vis):
                rdraw(im, d, (cx, y + pady + lh[k] * (i + 0.5)), ln, fonts[k], col)
        y += h + gap_after[k]
    for _, k, t in ALL:
        if k == "cta" and t in shown:
            top = max(y + 30, 1370)
            pill(im, d, top, t, F(800, 56), WHITE, (17, 17, 17))
            for j, ln in enumerate(("The other side could be", "in the comments.")):
                pill(im, d, top + 114 + 78 * j, ln, F(700, 52), DARK, (255, 255, 255))
    im.save(path)

def money(x): return f"${x:,.2f}" if x != int(x) else f"${int(x):,}"

HEADLINE = "How does a commodity broker work?"   # owner 2026-12-06
CTA = "Got a buyer or a seller? Comment it."

def lines_for(row):
    t, fee = row["tonnes"], row["fee"]
    return [(0.0, "head", HEADLINE), (0.0, "big", noemo(row["buyer"])), (1.5, "big", noemo(row["seller"])),
            (3.0, "big", "You connected them."),
            (4.5, "small", f"{t:,} TONNES EVERY MONTH"), (5.3, "small", f"{money(fee)} PER TONNE FINDER'S FEE"),
            (6.2, "total", f"{money(t * fee)} a month"), (6.8, "cta", CTA)]

def caption_for(row):
    plain = lambda x: x.split(" ", 1)[1]
    t, fee = row["tonnes"], row["fee"]
    return f"""{plain(row['buyer'])} {plain(row['seller'])} You connected them.

{t:,} t every month at {money(fee)} a tonne = {money(t * fee)} a month, for as long as the contract runs.

You never own the {row['product']}. Your job is to find both sides, check they are real and keep the paperwork moving.

(Example numbers, not a promise of earnings.)

Got a buyer or a seller for {row['head']}? Put it in the comments 👇
• buyer or seller
• what exactly ({row['ex']}…)
• how many tonnes a month
• which port or country

The other side could be in the comments. Always check who you deal with."""

def render(row, shots, out, work):
    """shots: [(path, start_s, end_s), ...] adding up to DUR (9 s); 4 shots of 2.25 s"""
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

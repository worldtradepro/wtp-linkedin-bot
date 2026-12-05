"""Render one @worldtradepro.course carousel from a JSON spec (owner 2026-12-05: "完全自动发", every 3 days).

Layout copied from laura.commodities' carousels (cover hook, one item per slide with an action box, a red
"THE ONE QUESTION" slide, a last slide with a book line); look = the One Percent book (red / near-black / cream).
First hand-made sample: video/autopost/projects/_explainers/_carousel_course_01_fake_offer (owner OK, reviewed).

spec = {
  "id": "c02_...", "type": "avoid|concept|news|howto",
  "cover":    {"tag": "INDEPENDENT BROKERS · SAVE THIS", "title": "5 signs an offer is *fake.*", "sub": "...", "art": [ART, ...]},
  "items":    [{"label": "SIGN 01", "title": "...", "body": "...", "box_label": "Check", "box": "...", "art": ART}, ...],  # 4-6
  "question": {"title": "...", "weak_label": "...", "weak": "...", "real_label": "...", "real": "..."},
  "close":    {"tag": "...", "quote": "<one quote from quotes.json, *accent* allowed>"},
  "caption":  "..."
}
*text* = red italic accent. ART types: doc, chat, number, bars, chain, flow, invoice, news, term, compare (see ART_DOC).
Each slide grows/shrinks its type to fit; render() returns the slides that still overflow (the caller rewrites them).
    python render.py spec.json outdir"""
import html, json, os, re, shutil, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
RED, DARK, CREAM, INK, GREY, BOX = "#B3251D", "#141414", "#F4F0E8", "#141414", "#6E6A63", "#E9E1D3"
HANDLE = "@worldtradepro.course"

ART_DOC = """ART blocks (pick what makes the point visible; keep text short):
  {"type":"doc","title":"FULL CORPORATE OFFER","lines":[{"text":"Seller: our seller","mark":1},{"text":"Product: ICUMSA 45 sugar"}]}   a document, max 6 lines of <=34 chars; "mark": n rings the line with a number; [[text]] blacks that part out, e.g. "Seller: [[XXXXXXXXXXXX]]"
  {"type":"chat","messages":[{"text":"Pay the fee first.","mark":5}]}                     max 3 chat bubbles of <=70 chars
  {"type":"number","value":"150,000","unit":"t","caption":"12,500 t x 12 MONTHS"}        one big figure, value <=9 chars
  {"type":"bars","rows":[{"label":"LONDON PRICE, MAR 2023","value":"$566-630","pct":100},{"label":"THE OFFER","value":"$315-421","pct":60,"hi":true}]}   2-4 bars
  {"type":"chain","nodes":["YOU","BROKER","MANDATE"],"end":"SELLER"}                      stick figures in a row, max 5 nodes + end
  {"type":"flow","steps":[{"title":"Mine","note":"crushed ore"},{"title":"Port","note":"Beira"}]}   2-5 steps with arrows
  {"type":"invoice","title":"INVOICE","rows":[["Document fee","$1,500"]],"total":["DUE TODAY","$4,500"]}   max 4 rows
  {"type":"news","source":"MARKET NEWS · CHINA","text":"Supplier cuts 40/42% chrome offer by $10/t CIF"}   a headline card, <=110 chars
  {"type":"term","word":"FCO","full":"Full corporate offer"}                             one big term, word <=10 chars
  {"type":"compare","left":{"label":"Headline","text":"..."},"right":{"label":"On the ground","text":"..."}}   two short cards, <=90 chars each"""

CSS = """
@font-face { font-family: "Newsreader"; src: url("fonts/Newsreader-400-600-normal-latin.woff2") format("woff2"); font-weight: 400 600; }
@font-face { font-family: "Inter"; src: url("fonts/Inter-VF.ttf") format("truetype"); font-weight: 100 900; }
html, body { margin: 0; } * { box-sizing: border-box; }
#root { --k: 1; width: 1080px; height: 1350px; position: relative; overflow: hidden; font-family: "Inter", sans-serif; }
.dark { background: #141414; color: #fff; } .cream { background: #F4F0E8; color: #141414; } .redbg { background: #B3251D; color: #fff; }
.serif { font-family: "Newsreader", serif; font-weight: 600; letter-spacing: -0.015em; line-height: 1.05; }
.acc { color: #B3251D; font-style: italic; } .redbg .acc { color: #fff; }
#top { position: absolute; left: 72px; right: 72px; top: 58px; display: flex; justify-content: space-between; align-items: center; font-size: 26px; font-weight: 600; letter-spacing: 0.04em; }
.mark { display: flex; align-items: center; gap: 14px; }
.chip { width: 46px; height: 46px; border-radius: 50%; background: #B3251D; color: #fff; font-family: "Newsreader", serif; font-size: 26px; font-weight: 600; display: flex; align-items: center; justify-content: center; }
.redbg .chip { background: #fff; color: #B3251D; } .pg { opacity: 0.6; }
#main { position: absolute; left: 72px; right: 72px; top: 140px; bottom: 112px; display: flex; flex-direction: column; justify-content: center; gap: calc(var(--k) * 44px); }
#main.top { justify-content: flex-start; }
.tag { display: inline-block; font-size: calc(var(--k) * 24px); font-weight: 700; letter-spacing: 0.12em; border-radius: 30px; padding: 9px 20px 8px; background: rgba(179,37,29,0.14); color: #B3251D; }
.dark .tag { background: #B3251D; color: #fff; } .redbg .tag { background: rgba(0,0,0,0.22); color: #fff; }
.t1 { font-size: calc(var(--k) * 104px); margin-top: calc(var(--k) * 24px); }
.t2 { font-size: calc(var(--k) * 76px); margin-top: calc(var(--k) * 20px); }
.t3 { font-size: calc(var(--k) * 92px); margin-top: calc(var(--k) * 26px); }
.tq { font-size: calc(var(--k) * 70px); margin-top: calc(var(--k) * 26px); }
.body { font-size: calc(var(--k) * 36px); line-height: 1.38; font-weight: 450; margin-top: calc(var(--k) * 22px); }
.cream .body { color: #3D3A35; } .dark .body { color: #CFCAC2; } .redbg .body { color: #fff; }
.box { border-radius: 22px; padding: calc(var(--k) * 28px) 36px; font-size: calc(var(--k) * 35px); line-height: 1.32; font-weight: 650; margin-top: calc(var(--k) * 30px); }
.cream .box { background: #E9E1D3; color: #141414; } .dark .box { background: #262423; color: #fff; }
.box i { display: block; font-family: "Newsreader", serif; font-weight: 400; font-size: calc(var(--k) * 31px); color: #B3251D; margin-bottom: 8px; }
.dark .box i { color: #E8857E; }
#bot { position: absolute; left: 72px; right: 72px; top: 1262px; border-top: 2px solid currentColor; padding-top: 18px; display: flex; justify-content: flex-end; font-family: "Newsreader", serif; font-style: italic; font-size: 32px; opacity: 0.55; }
.card { background: #fff; color: #141414; border-radius: 18px; box-shadow: 0 16px 36px rgba(0,0,0,0.22); padding: calc(var(--k) * 30px) 40px; }
.cream .card { box-shadow: 0 10px 26px rgba(0,0,0,0.10); border: 3px solid #DDD5C6; }
.kick { font-weight: 700; font-size: calc(var(--k) * 24px); letter-spacing: 0.14em; color: #999; margin-bottom: 12px; }
.ln { font-family: "Courier New", monospace; font-size: calc(var(--k) * 33px); line-height: 1.55; color: #333; position: relative; padding-right: 64px; margin-top: 6px; }
.hl { background: rgba(179,37,29,0.13); outline: 4px solid #B3251D; border-radius: 6px; padding: 0 8px; }
.rd { background: #222; color: #222; border-radius: 4px; }
.num { position: absolute; right: 0; top: 50%; margin-top: -26px; width: 52px; height: 52px; border-radius: 50%; background: #B3251D; color: #fff; font: 700 28px "Inter"; display: flex; align-items: center; justify-content: center; }
.bub { position: relative; align-self: flex-end; width: 84%; background: #DCF8C6; color: #111; border-radius: 22px 22px 4px 22px; padding: calc(var(--k) * 18px) 76px calc(var(--k) * 18px) 26px; font-size: calc(var(--k) * 31px); font-weight: 550; line-height: 1.3; }
.bub.m { outline: 4px solid #B3251D; } .bub .num { right: 14px; }
.stack { display: flex; flex-direction: column; gap: calc(var(--k) * 18px); }
.bigv { font-family: "Newsreader", serif; font-weight: 600; font-size: calc(var(--k) * 190px); line-height: 1; text-align: center; letter-spacing: -0.02em; }
.bigv small { font-size: 0.42em; }
.cap { text-align: center; font-size: calc(var(--k) * 32px); font-weight: 600; letter-spacing: 0.06em; opacity: 0.75; margin-top: 10px; }
.brow { display: flex; align-items: center; gap: 22px; margin-top: calc(var(--k) * 8px); }
.blab { font-size: calc(var(--k) * 27px); font-weight: 600; opacity: 0.7; margin-top: calc(var(--k) * 16px); }
.bar { height: calc(var(--k) * 74px); border-radius: 12px; background: #9C978E; } .bar.hi { background: #B3251D; }
.bval { font-family: "Newsreader", serif; font-weight: 600; font-size: calc(var(--k) * 62px); white-space: nowrap; }
.chain { display: flex; justify-content: space-between; align-items: flex-end; }
.node { width: 150px; text-align: center; font-size: calc(var(--k) * 23px); font-weight: 600; opacity: 0.85; }
.node svg { display: block; margin: 0 auto 12px; }
.endq { width: 140px; text-align: center; font-size: calc(var(--k) * 23px); font-weight: 600; color: #E8857E; }
.cream .endq { color: #B3251D; }
.endq div { height: 180px; border: 6px dashed #B3251D; border-radius: 20px; font-family: "Newsreader", serif; font-size: 110px; line-height: 168px; color: #B3251D; margin-bottom: 12px; }
.flow { display: flex; align-items: stretch; gap: 0; }
.step { flex: 1; border-radius: 18px; padding: calc(var(--k) * 22px) 16px; text-align: center; }
.cream .step { background: #fff; border: 3px solid #DDD5C6; } .dark .step { background: #262423; }
.step b { display: block; font-family: "Newsreader", serif; font-size: calc(var(--k) * 40px); font-weight: 600; line-height: 1.1; }
.step span { display: block; font-size: calc(var(--k) * 24px); line-height: 1.3; opacity: 0.75; margin-top: 8px; }
.arr { width: 44px; display: flex; align-items: center; justify-content: center; color: #B3251D; font-size: 40px; font-weight: 700; }
.inv .row { display: flex; justify-content: space-between; font-family: "Courier New", monospace; font-size: calc(var(--k) * 32px); line-height: 1.6; color: #333; }
.inv .tot { color: #B3251D; font-weight: 700; border-top: 2px dashed #ccc; margin-top: 8px; padding-top: 6px; }
.news { font-size: calc(var(--k) * 40px); font-weight: 600; line-height: 1.3; }
.termw { font-family: "Newsreader", serif; font-weight: 600; font-size: calc(var(--k) * 170px); line-height: 1; color: #B3251D; }
.termf { font-family: "Newsreader", serif; font-style: italic; font-size: calc(var(--k) * 44px); opacity: 0.75; margin-top: 10px; }
.cmp { display: flex; gap: 22px; } .cmp > div { flex: 1; }
.cmp b { display: block; font-size: calc(var(--k) * 23px); font-weight: 700; letter-spacing: 0.1em; color: #B3251D; margin-bottom: 10px; text-transform: uppercase; }
.cmp p { margin: 0; font-size: calc(var(--k) * 30px); line-height: 1.35; }
.split { display: flex; gap: 24px; margin-top: calc(var(--k) * 54px); } .split .box { flex: 1; margin: 0; color: #fff; }
.book { display: flex; gap: 48px; align-items: center; margin-top: calc(var(--k) * 60px); }
.book img { width: calc(var(--k) * 300px); box-shadow: 0 18px 40px rgba(0,0,0,0.5); }
.btn { display: inline-block; margin-top: 30px; background: #B3251D; color: #fff; font-size: 36px; font-weight: 700; border-radius: 16px; padding: 20px 30px; }
"""

FIT_JS = """<script>(function(){var r=document.getElementById('root'),m=document.getElementById('main');
var k=1.12;function over(){return m.scrollHeight>m.clientHeight+2;}
r.style.setProperty('--k',k);while(over()&&k>0.62){k-=0.03;r.style.setProperty('--k',k.toFixed(2));}
document.body.setAttribute('data-k',k.toFixed(2));document.body.setAttribute('data-over',over()?'1':'0');})();</script>"""


def t(s):
    """escape, then *x* -> accent"""
    s = html.escape(str(s or ""), quote=False)
    s = re.sub(r"\[\[(.+?)\]\]", r"<span class='rd'>\1</span>", s)
    return re.sub(r"\*(.+?)\*", r"<span class='acc'>\1</span>", s)


def plain(s):
    s = re.sub(r"\[\[(.+?)\]\]", "(hidden)", str(s or ""))
    return re.sub(r"\*(.+?)\*", r"\1", s)


def figure(col):
    return (f'<svg width="110" height="186" viewBox="0 0 120 200"><circle cx="60" cy="42" r="36" fill="none" stroke="{col}" stroke-width="6"/>'
            f'<rect x="26" y="90" width="68" height="100" rx="30" fill="none" stroke="{col}" stroke-width="6"/></svg>')


def art(a, bg):
    if not a:
        return ""
    k = a.get("type")
    num = lambda n: f'<span class="num">{int(n)}</span>' if n else ""
    if k == "doc":
        lines = ""
        for ln in a.get("lines", [])[:6]:
            txt = t(ln.get("text"))
            if ln.get("redact"):
                txt = f'<span class="rd">{txt}</span>'
            if ln.get("mark"):
                txt = f'<span class="hl">{txt}</span>'
            lines += f'<div class="ln">{txt}{num(ln.get("mark"))}</div>'
        return f'<div class="card"><div class="kick">{t(a.get("title", ""))}</div>{lines}</div>'
    if k == "chat":
        return '<div class="stack">' + "".join(
            f'<div class="bub{" m" if m.get("mark") else ""}">{t(m.get("text"))}{num(m.get("mark"))}</div>' for m in a.get("messages", [])[:3]) + "</div>"
    if k == "number":
        u = f'<small> {t(a["unit"])}</small>' if a.get("unit") else ""
        return f'<div><div class="bigv">{t(a.get("value"))}{u}</div><div class="cap">{t(a.get("caption", ""))}</div></div>'
    if k == "bars":
        out = ""
        for r in a.get("rows", [])[:4]:
            w = max(8, min(100, float(r.get("pct", 50)))) * 6.2
            out += (f'<div class="blab">{t(r.get("label"))}</div><div class="brow"><div class="bar{" hi" if r.get("hi") else ""}" style="width:{w:.0f}px"></div>'
                    f'<div class="bval">{t(r.get("value"))}</div></div>')
        return f"<div>{out}</div>"
    if k == "chain":
        col = "#fff" if bg != "cream" else "#141414"
        nodes = "".join(f'<div class="node">{figure(col)}{t(n)}</div>' for n in a.get("nodes", [])[:5])
        end = f'<div class="endq"><div>?</div>{t(a.get("end", "SELLER"))}</div>' if a.get("end") else ""
        return f'<div class="chain">{nodes}{end}</div>'
    if k == "flow":
        steps = a.get("steps", [])[:5]
        parts = []
        for i, s in enumerate(steps):
            parts.append(f'<div class="step"><b>{t(s.get("title"))}</b><span>{t(s.get("note", ""))}</span></div>')
            if i < len(steps) - 1:
                parts.append('<div class="arr">&rarr;</div>')
        return f'<div class="flow">{"".join(parts)}</div>'
    if k == "invoice":
        rows = "".join(f'<div class="row"><span>{t(r[0])}</span><span>{t(r[1])}</span></div>' for r in a.get("rows", [])[:4])
        tot = a.get("total")
        tot = f'<div class="row tot"><span>{t(tot[0])}</span><span>{t(tot[1])}</span></div>' if tot else ""
        return f'<div class="card inv" style="transform:rotate(1.5deg);width:78%;align-self:center"><div class="kick">{t(a.get("title", "INVOICE"))}</div>{rows}{tot}</div>'
    if k == "news":
        return f'<div class="card"><div class="kick" style="color:{RED}">{t(a.get("source", "MARKET NEWS"))}</div><div class="news">{t(a.get("text"))}</div></div>'
    if k == "term":
        return f'<div><div class="termw">{t(a.get("word"))}</div><div class="termf">{t(a.get("full", ""))}</div></div>'
    if k == "compare":
        l, r = a.get("left", {}), a.get("right", {})
        return (f'<div class="cmp"><div class="card"><b>{t(l.get("label"))}</b><p>{t(l.get("text"))}</p></div>'
                f'<div class="card"><b>{t(r.get("label"))}</b><p>{t(r.get("text"))}</p></div></div>')
    return ""


def page(i, n, bg, main, swipe=True, top=False):
    bot = '<div id="bot">swipe &rarr;</div>' if swipe else ""
    return (f'<!doctype html><html><head><meta charset="utf-8"><style>{CSS}</style></head><body><div id="root" class="{bg}">'
            f'<div id="top"><div class="mark"><div class="chip">1%</div>{HANDLE}</div><div class="pg">{i:02d} / {n:02d}</div></div>'
            f'<div id="main" class="{"top" if top else ""}">{main}</div>{bot}</div>{FIT_JS}</body></html>')


def slides_html(spec):
    items = spec["items"]
    n = len(items) + 3
    out = []
    c = spec["cover"]
    out.append(page(1, n, "dark",
                    f'<div><span class="tag">{t(c.get("tag", "INDEPENDENT BROKERS · SAVE THIS"))}</span><div class="serif t1">{t(c["title"])}</div>'
                    f'<div class="body">{t(c.get("sub", ""))}</div></div>' + "".join(art(a, "dark") for a in (c.get("art") or [])[:2])))
    for j, it in enumerate(items):
        bg = "cream" if j % 2 == 0 else "dark"
        box = f'<div class="box"><i>{t(it.get("box_label", ""))}</i>{t(it.get("box", ""))}</div>' if it.get("box") else ""
        out.append(page(j + 2, n, bg, art(it.get("art"), bg) +
                        f'<div><span class="tag">{t(it.get("label", f"{j + 1:02d}"))}</span><div class="serif t2">{t(it["title"])}</div>'
                        f'<div class="body">{t(it.get("body", ""))}</div>{box}</div>'))
    q = spec["question"]
    out.append(page(n - 1, n, "redbg",
                    f'<div><span class="tag">THE ONE QUESTION</span><div class="serif t3">{t(q["title"])}</div>'
                    f'<div class="split"><div class="box" style="background:rgba(0,0,0,0.18)"><i style="color:#FFD9D5">{t(q.get("weak_label", "Fake"))}</i>{t(q.get("weak"))}</div>'
                    f'<div class="box" style="background:{DARK}"><i style="color:#E8857E">{t(q.get("real_label", "Real"))}</i>{t(q.get("real"))}</div></div></div>'))
    cl = spec["close"]
    out.append(page(n, n, "dark",
                    f'<div><span class="tag">{t(cl.get("tag", "FROM THE BOOK"))}</span><div class="serif tq">&ldquo;{t(cl["quote"])}&rdquo;</div>'
                    f'<div class="book"><img src="book_cover.png"><div><div class="serif" style="font-size:64px">One Percent</div>'
                    f'<div class="body">A beginner&rsquo;s guide for independent commodity brokers.</div><div class="btn">Link in bio</div></div></div></div>',
                    swipe=False))
    return out


def alt_texts(spec):
    alts = [f'{plain(spec["cover"]["title"])} {plain(spec["cover"].get("sub", ""))}']
    alts += [f'{plain(it["title"])} {plain(it.get("body", ""))} {plain(it.get("box", ""))}' for it in spec["items"]]
    q = spec["question"]
    alts.append(f'The one question: {plain(q["title"])}')
    alts.append(f'From the book One Percent: {plain(spec["close"]["quote"])}')
    return [a.strip()[:900] for a in alts]


def chrome():
    for c in (os.environ.get("CHROME"), r"C:\Program Files\Google\Chrome\Application\chrome.exe", shutil.which("google-chrome"),
              shutil.which("chromium"), shutil.which("chromium-browser")):
        if c and Path(c).exists():
            return c
    raise SystemExit("Chrome not found (set CHROME)")


def render(spec, outdir):
    """-> (png paths, list of 1-based slide numbers whose text still overflows at the smallest size)"""
    out = Path(outdir).resolve(); out.mkdir(parents=True, exist_ok=True)
    for f in ("book_cover.png",):
        shutil.copy(HERE / f, out / f)
    (out / "fonts").mkdir(exist_ok=True)
    for f in (HERE / "fonts").iterdir():
        shutil.copy(f, out / "fonts" / f.name)
    shutil.copy(HERE.parent / "course_reels" / "fonts" / "Inter-VF.ttf", out / "fonts" / "Inter-VF.ttf")
    ch = chrome(); base = ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-sandbox", "--force-device-scale-factor=1",
                           "--allow-file-access-from-files", "--window-size=1080,1350", "--virtual-time-budget=4000"]
    pngs, over = [], []
    for i, h in enumerate(slides_html(spec), 1):
        f = out / f"slide_{i}.html"; f.write_text(h, encoding="utf-8")
        png = out / f"slide_{i}.png"
        subprocess.run([ch, *base, f"--screenshot={png}", f.as_uri()], check=True, capture_output=True, timeout=120)
        dom = subprocess.run([ch, *base, "--dump-dom", f.as_uri()], check=True, capture_output=True, timeout=120, text=True, encoding="utf-8").stdout
        if 'data-over="1"' in dom:
            over.append(i)
        pngs.append(png)
    from PIL import Image
    ims = [Image.open(p).convert("RGB") for p in pngs]
    cols = 4; rows = (len(ims) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * 550 - 10, rows * 685 - 10), "white")
    for j, im in enumerate(ims):
        sheet.paste(im.resize((540, 675)), ((j % cols) * 550, (j // cols) * 685))
    sheet.save(out / "sheet.jpg", quality=88)
    return pngs, over


if __name__ == "__main__":
    sp = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    p, o = render(sp, sys.argv[2])
    print(len(p), "slides; overflow:", o)

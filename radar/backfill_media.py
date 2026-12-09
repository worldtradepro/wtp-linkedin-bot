# -*- coding: utf-8 -*-
"""
Media backfill 2026-07-31 .. 2026-10-24 (owner 2026-12-09: "Backfill it").

Why: from 2026-07-31 the cPanel server ran the radar with gpt-4o-mini and media rows fell from ~15 to ~6 a day until the move to
Actions + Haiku in late October/November. This re-reads those weeks from Google News (site: search per media source, name search
per company source, with after:/before: dates), screens them with the same keywords, extracts rows with the same analyzer
(Haiku), swaps Google's redirect link for the publisher's own URL, and APPENDS the rows to their real report date (never replaces
a day; a row whose article_id is already stored is skipped by the site).

Usage (on Actions, same env as radar/pipeline_actions.py):
  python radar/backfill_media.py 2026-08-01 2026-08-07 [write|dry]
dry = fetch, screen and extract, write nothing (counts and a sample to state/backfill_media_report.md).
"""
import os, re, sys, json, time, hashlib, datetime, logging, urllib.parse, urllib.request
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
SRV = os.path.join(HERE, "server")
ROOT = os.path.dirname(HERE)
START, END = sys.argv[1], sys.argv[2]
MODE = (sys.argv[3] if len(sys.argv) > 3 else "dry").lower()
LOCAL = os.environ.get("BACKFILL_LOCAL") == "1"            # local test: fetch + screen only, no model, no site
DECODE = os.environ.get("BACKFILL_DECODE") == "1"          # publisher URLs: Google refuses (429) runners, so off by default

sys.path.insert(0, SRV)
import feedparser
import fetcher

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [backfill] %(message)s", datefmt="%H:%M:%S")
log = logging.getLogger("backfill")
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
D = datetime.date.fromisoformat


def gn_url(q):
    return "https://news.google.com/rss/search?q=" + urllib.parse.quote_plus(q) + "&hl=en&gl=US&ceid=US:en"


def base_query(s):
    q = s.get("gn_query") or ""
    if q:
        return re.sub(r"\s*when:\d+[dh]\s*", " ", q).strip()
    if s["category"] == "Media" and "news.google" not in s["url"]:
        p = urllib.parse.urlparse(s["url"])
        host = p.netloc.lower()[4:] if p.netloc.lower().startswith("www.") else p.netloc.lower()
        return f"site:{host}"
    return f'"{s["name"]}"'


def search(q, a, b, depth=0):
    """Entries published in [a, b); a window that fills Google's 100-result cap is split in two (down to one day)."""
    f = feedparser.parse(gn_url(f"{q} after:{a.isoformat()} before:{b.isoformat()}"))
    time.sleep(1.0)
    if len(f.entries) >= 95 and (b - a).days > 1 and depth < 4:
        mid = a + datetime.timedelta(days=max(1, (b - a).days // 2))
        return search(q, a, mid, depth + 1) + search(q, mid, b, depth + 1)
    return list(f.entries)


def decode(gn_link):
    """news.google.com/rss/articles/<id> -> the publisher's URL (the same batchexecute call Google's page makes)."""
    aid = urllib.parse.urlparse(gn_link).path.rstrip("/").split("/")[-1]
    html = urllib.request.urlopen(urllib.request.Request(f"https://news.google.com/articles/{aid}", headers=UA), timeout=30).read().decode("utf-8", "replace")
    sg = re.search(r'data-n-a-sg="([^"]+)"', html)
    ts = re.search(r'data-n-a-ts="([^"]+)"', html)
    if not (sg and ts):
        return None
    req = ["Fbv4je", f'["garturlreq",[["X","X",["X","X"],null,null,1,1,"US:en",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],"{aid}",{ts.group(1)},"{sg.group(1)}"]']
    body = "f.req=" + urllib.parse.quote(json.dumps([[req]]))
    r = urllib.request.urlopen(urllib.request.Request("https://news.google.com/_/DotsSplashUi/data/batchexecute", data=body.encode(),
                               headers=dict(UA, **{"Content-Type": "application/x-www-form-urlencoded;charset=UTF-8"})), timeout=30).read().decode("utf-8", "replace")
    return json.loads(json.loads(r.split("\n\n", 1)[1])[:-2][0][2])[1]


def pub_date(e):
    t = e.get("published_parsed")
    return datetime.date(t.tm_year, t.tm_mon, t.tm_mday) if t else None


def collect():
    kw = fetcher.load_keywords(os.path.join(SRV, "keywords.txt"))
    sources = fetcher.load_sources(os.path.join(SRV, "source.txt"))
    a0, a1 = D(START), D(END) + datetime.timedelta(days=1)
    by_day, seen_title, stats = defaultdict(list), set(), defaultdict(int)
    for i, s in enumerate(sources, 1):
        q = base_query(s)
        try:
            entries = []
            w = a0
            while w < a1:                                   # weekly windows
                w2 = min(a1, w + datetime.timedelta(days=7))
                entries += search(q, w, w2)
                w = w2
        except Exception as e:
            log.warning(f"{s['name']}: {e}")
            continue
        kept = 0
        for e in entries:
            d = pub_date(e)
            if not d or not (a0 <= d < a1):
                continue
            pub = (e.get("source") or {}).get("title") or s["name"]
            title = re.sub(r"\s+-\s+" + re.escape(pub) + r"$", "", fetcher.clean_text(e.get("title", "")))
            key = re.sub(r"\W+", " ", title.lower()).strip()
            if not title or key in seen_title:
                continue
            ok, k = fetcher.passes_filter(title, "", kw)
            if not ok:
                continue
            seen_title.add(key)
            art = fetcher.make_article(s, fetcher.url_hash(e.link), title, title, e.link,
                                       datetime.datetime(d.year, d.month, d.day, 12, tzinfo=datetime.timezone.utc), "google_news", k)
            art["source_name"] = fetcher.clean_text(pub)[:80]
            by_day[d.isoformat()].append(art)
            kept += 1
        stats["entries"] += len(entries)
        stats["kept"] += kept
        if i % 25 == 0:
            log.info(f"[{i}/{len(sources)}] entries {stats['entries']} kept {stats['kept']}")
    log.info(f"collected: {stats['entries']} search results, {stats['kept']} pass the keyword screen, {len(by_day)} days")
    return by_day


def main():
    by_day = collect()
    if LOCAL:
        for d in sorted(by_day):
            print(d, len(by_day[d]))
        json.dump(by_day, open(os.path.join(ROOT, "backfill_local_articles.json"), "w", encoding="utf-8"), ensure_ascii=False)
        return
    import pipeline_actions as pa                           # Haiku hook, site calls, DATA_DIR (does not run its main())
    oa, rp = pa.oa, pa.rp
    oa.SYSTEM_PROMPT = oa.SYSTEM_PROMPT.replace(
        "- Historical events (FID already taken, project already built) UNLESS the article\n  was published within the past 36 hours AND reports a genuinely new development.\n  If the article is simply a republished or re-indexed old story, omit it.",
        "- This is a BACKFILL of past news: judge each article as of its Published date (it was new news on that day).\n  Omit only a republished or re-indexed old story.")
    assert "BACKFILL" in oa.SYSTEM_PROMPT, "prompt rule not found"
    a0 = (D(START) - datetime.timedelta(days=2)).isoformat()
    a1 = (D(END) + datetime.timedelta(days=2)).isoformat()
    rsp = pa.rx.site_call("GET", "/wp-json/wtp/v1/opportunities", params={"secret": os.environ["WP_OPPS_SECRET"], "from": a0, "to": a1,
                                                                          "limit": 10000, "include_dups": 1})
    have = [(r["report_date"], oa._normalize_name(r.get("project_name") or "")) for r in json.loads(rsp.text).get("items", [])]
    log.info(f"site already has {len(have)} rows {a0}..{a1}")

    def known(r, d):
        n = oa._normalize_name(r.get("project_name") or "")
        return any(abs((D(hd) - D(d)).days) <= 2 and oa._similarity(n, hn) >= 0.6 for hd, hn in have if hn)

    report = [f"## {START} .. {END} - {MODE} - {datetime.datetime.utcnow():%Y-%m-%d %H:%M} UTC", ""]
    tot = defaultdict(int)
    for d in sorted(by_day):
        arts = by_day[d]
        json.dump(arts, open(os.path.join(rp.DATA_DIR, f"articles_{d}.json"), "w", encoding="utf-8"), ensure_ascii=False)
        rows = oa.run(date_str=d) or []
        out = []
        for r in rows:                                       # publisher URL instead of Google's redirect; id = hash of that URL
            u = r.get("source_url") or ""
            if DECODE and "news.google." in u:
                try:
                    real = decode(u)
                except Exception as e:
                    real = None
                    log.warning(f"decode failed {r.get('project_name')}: {e}")
                time.sleep(1.0)
                if real:
                    r["source_url"] = real
                    r["article_id"] = fetcher.url_hash(real)
            out.append(r)
        json.dump(out, open(os.path.join(rp.DATA_DIR, f"opportunities_{d}.json"), "w", encoding="utf-8"), ensure_ascii=False)
        rp.step_classify(d)
        out = pa.rows_for(d)
        dup = [r for r in out if known(r, d)]
        out = [r for r in out if r not in dup]
        tot["skipped_known"] += len(dup)
        have.extend((d, oa._normalize_name(r.get("project_name") or "")) for r in out)
        tot["articles"] += len(arts)
        tot["rows"] += len(out)
        tot["decoded"] += sum(1 for r in out if "news.google." not in (r.get("source_url") or ""))
        res = ""
        if MODE == "write" and out:
            rsp = pa.rx.site_call("POST", "/wp-json/wtp/v1/opportunities", params={"secret": os.environ["WP_OPPS_SECRET"]},
                                  json={"report_type": "epc", "report_date": d, "append": True, "items": out})
            res = f" -> HTTP {rsp.status_code} {rsp.text[:120]}"
            if rsp.status_code < 300:
                try:
                    tot["inserted"] += int(json.loads(rsp.text).get("inserted") or 0)
                except Exception:
                    pass
        line = f"- {d}: {len(arts)} articles -> {len(out)} new rows ({len(dup)} already on the site){res}"
        log.info(line)
        report.append(line)
    report.insert(1, f"Totals: {dict(tot)}")
    rep = os.path.join(ROOT, "state", "backfill_media_report.md")
    old = open(rep, encoding="utf-8").read() if os.path.exists(rep) else "# Media backfill 2026-07-31 .. 2026-10-24\n"
    head, _, rest = old.partition("\n")
    open(rep, "w", encoding="utf-8").write(head + "\n\n" + "\n".join(report) + "\n" + rest[:80000])
    print("\n".join(report[:3]))


if __name__ == "__main__":
    main()

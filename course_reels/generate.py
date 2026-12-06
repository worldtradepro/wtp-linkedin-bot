"""Make the next @worldtradepro.course deal reels with no human in the loop (owner 2026-12-05:
"每天在 GitHub 上，你自动生成视频，然后自动发送，一天发两个").

For each run: while fewer than --keep reels wait unbooked in R2 op_dream/queue.json (max --max per run):
  1. take the next row of rows.json that is not done (state in R2 op_dream/gen_state.json)
  2. search Pixabay (+ Pexels if PEXELS_API_KEY is set) for a buyer shot (4.5 s) and a product shot (7.5 s); never reuse a clip
  3. show Claude (Claude Code CLI on the owner's subscription, CLAUDE_CODE_OAUTH_TOKEN) the candidates as
     frames cropped to the 9:16 view and keep only footage that shows exactly what the line says
     (owner's footage rules: exact subject, close not wide, no brands/logos/text, no paintings)
  4. render the box-style reel, upload it to R2 op_dream/, append it to op_dream/queue.json as "queued"
worldtradepro/autopost-scheduler book_course_reels.py (04:10 UTC) then books queued reels at 01:00 / 13:00 UTC.
A row whose footage fails the check is skipped and retried once on a later day with fresh results.
    python course_reels/generate.py [--dry-run] [--keep 4] [--max 3] [--row 17]"""
import argparse, io, json, os, re, shutil, subprocess, sys, tempfile, time, urllib.parse, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from PIL import Image, ImageDraw, ImageFont
import render

QUEUE_KEY = "op_dream/queue.json"
STATE_KEY = "op_dream/gen_state.json"
SEED_STATE = {   # batch 1 + the first three reels, all made by hand on 2026-12-04/05
    "done_ids": [1, 3, 9, 12, 27, 28, 34, 35, 45, 46],
    "used_clips": [38834456, 33459364, 41111555, 12469953, 5090777, 35168475, 37151630, 19950822, 28496106, 31111118,
                   31025169, 6997856, 6565442, 32245122, 16025300, 14606580, 7012966, 3995569, 5556428, 7121089,
                   7230295, 36651471, 10817415, 38942518],
    "fails": {}, "log": []}
N_SHOTS, SHOT_S = 4, 2.25   # owner 2026-12-06: new shot every 2-3 s, 9 s, no page 2
noemo = render.noemo
UA = {"User-Agent": "wtp-course-reels/1.0"}


def r2():
    """R2 from env (GitHub) or from the local credentials file (R2_CRED_FILE, default video/autopost/assets)."""
    import boto3
    if os.environ.get("R2_ACCESS_KEY_ID"):
        cred = {"endpoint_url": os.environ["R2_ENDPOINT_URL"], "access_key_id": os.environ["R2_ACCESS_KEY_ID"],
                "secret_access_key": os.environ["R2_SECRET_ACCESS_KEY"], "bucket": os.environ["R2_BUCKET"],
                "public_url_base": os.environ["R2_PUBLIC_BASE"]}
    else:
        cred = json.loads(Path(os.environ.get("R2_CRED_FILE", "../video/autopost/assets/R2_CREDENTIALS.json")).read_text(encoding="utf-8"))
    s3 = boto3.client("s3", endpoint_url=cred["endpoint_url"], aws_access_key_id=cred["access_key_id"],
                      aws_secret_access_key=cred["secret_access_key"], region_name="auto")
    return cred, s3


def http_json(url, headers):
    with urllib.request.urlopen(urllib.request.Request(url, headers={**UA, **headers}), timeout=40) as r:
        return json.loads(r.read())


def http_bytes(url, timeout=120):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()


def pexels_candidates(queries, need_s, used, key, limit=8):
    out, seen = [], set()
    for orient in ("portrait", "landscape"):
        for q in queries:
            url = "https://api.pexels.com/videos/search?" + urllib.parse.urlencode(
                {"query": q, "per_page": 15, "orientation": orient, "size": "medium"})
            try:
                res = http_json(url, {"Authorization": key})
            except Exception as e:
                print(f"    pexels '{q}': {e}"); continue
            for v in res.get("videos", []):
                if v["id"] in used or v["id"] in seen or v.get("duration", 0) < need_s + 1:
                    continue
                files = [f for f in v.get("video_files", []) if f.get("file_type") == "video/mp4" and f.get("width") and f.get("height")]
                good = sorted([f for f in files if min(f["width"], f["height"]) >= 1080], key=lambda f: f["width"] * f["height"])
                if not good:
                    continue
                pics = [p["picture"] for p in v.get("video_pictures", [])]
                if len(pics) < 3:
                    continue
                seen.add(v["id"])
                out.append({"id": v["id"], "url": v.get("url", ""), "dur": v["duration"], "file": good[0]["link"],
                            "pics": [pics[len(pics) // 6], pics[len(pics) // 2], pics[len(pics) * 5 // 6]], "q": q})
                if len(out) >= limit:
                    return out
            time.sleep(0.3)
    return out


def pixabay_candidates(queries, need_s, used, key, work, limit=9, per_query=3):
    """Pixabay Videos API (Pixabay Content License: free for commercial use). One preview frame per size, so
    3 frames are cut from the small rendition with ffmpeg."""
    out, seen = [], set()
    for q in queries:
        url = "https://pixabay.com/api/videos/?" + urllib.parse.urlencode(
            {"key": key, "q": q, "video_type": "film", "per_page": 20, "safesearch": "true"})
        try:
            res = http_json(url, {})
        except Exception as e:
            print(f"    pixabay '{q}': {type(e).__name__}"); continue
        got = 0
        for v in res.get("hits", []):
            if got >= per_query:
                break
            cid = f"pb_{v['id']}"
            if cid in used or cid in seen or v.get("duration", 0) < need_s + 1:
                continue
            vids = v.get("videos", {})
            good = [vids[k] for k in ("large", "medium") if vids.get(k, {}).get("url") and min(vids[k]["width"], vids[k]["height"]) >= 1080]
            prev = (vids.get("small") or vids.get("tiny") or {}).get("url")
            if not good or not prev:
                continue
            seen.add(cid)
            pv = Path(work) / f"prev_{cid}.mp4"
            try:
                pv.write_bytes(http_bytes(prev, 60))
            except Exception:
                continue
            pics = []
            for j, frac in enumerate((1 / 6, 1 / 2, 5 / 6)):
                jp = Path(work) / f"prev_{cid}_{j}.jpg"
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{v['duration'] * frac:.2f}", "-i", str(pv), "-frames:v", "1", str(jp)])
                if jp.exists(): pics.append(str(jp))
            if len(pics) < 3:
                continue
            out.append({"id": cid, "url": v.get("pageURL", ""), "dur": v["duration"], "file": good[0]["url"], "pics": pics, "q": q}); got += 1
            if len(out) >= limit:
                return out
        time.sleep(0.5)
    return out


def crop916(im):
    w, h = im.size
    if w / h > 9 / 16:
        nw = int(h * 9 / 16); im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else:
        nh = int(w * 16 / 9); im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    return im.resize((180, 320))


def contact_sheet(cands, path):
    sheet = Image.new("RGB", (660, 340 * len(cands)), (30, 30, 30)); d = ImageDraw.Draw(sheet)
    f = ImageFont.truetype(render.INTER, 48)
    for i, c in enumerate(cands):
        d.text((40, 340 * i + 170), str(i + 1), font=f, fill=(255, 220, 0), anchor="mm")
        for j, p in enumerate(c["pics"]):
            try:
                im = Image.open(io.BytesIO(http_bytes(p, 30)) if str(p).startswith("http") else p).convert("RGB")
                sheet.paste(crop916(im), (80 + 190 * j, 340 * i + 10))
            except Exception as e:
                print(f"    picture failed: {e}")
    sheet.save(path, quality=88)


def ask_claude(prompt, cwd=None):
    cmd = [os.environ.get("CLAUDE_BIN") or shutil.which("claude") or "claude", "-p", prompt, "--allowedTools", "Read",
           "--max-turns", "4", "--output-format", "json", "--model", os.environ.get("REEL_VISION_MODEL", "claude-opus-5-5")]
    env = dict(os.environ)
    if env.get("CLAUDE_CODE_OAUTH_TOKEN"):   # the secret carries a line break (same fix as llm.mjs)
        env["CLAUDE_CODE_OAUTH_TOKEN"] = re.sub(r"\s+", "", env["CLAUDE_CODE_OAUTH_TOKEN"])
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", timeout=300, cwd=cwd, env=env)
    if r.returncode:
        raise RuntimeError(f"claude CLI failed: {r.stderr[-400:] or r.stdout[-400:]}")
    text = json.loads(r.stdout).get("result", "")
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise RuntimeError(f"no JSON in vision answer: {text[:300]}")
    return json.loads(m.group(0))


def vision_pick(cands, line, need, work, tag):
    sheet = Path(work) / f"sheet_{tag}.jpg"; contact_sheet(cands, sheet)
    prompt = f"""Read the image file {sheet.name} in the current folder.
It has {len(cands)} numbered rows. Each row is 3 frames from one stock video, already cropped to exactly what a vertical phone video will show.
This video will play behind the on-screen line: "{line}"
It MUST clearly show: {need}.
Reject a row if ANY of these is true:
- it shows something else, or is only loosely related, or a viewer could not tell what it is
- a readable brand name, company logo, product label or watermark is visible
- there is on-screen text or graphics
- it is a painting, drawing, illustration, toy model or CGI
- a person's face is the main subject
- it is dark, blurry or mostly sky / empty space
Prefer close, detailed shots of the subject over wide distant views.
Answer with ONLY this JSON: {{"ok": [row numbers that pass, best first], "why": "one short sentence per row"}}"""
    ans = ask_claude(prompt, cwd=str(sheet.parent.resolve()))
    ok = [int(n) for n in ans.get("ok", []) if str(n).isdigit() and 1 <= int(n) <= len(cands)]
    print(f"    vision {tag}: ok={ok} | {str(ans.get('why', ''))[:300]}")
    return [cands[n - 1] for n in ok]


def find_clips(row, kind, n, excl, pexels_key, work):
    """up to n different clips for one kind (buyer / product) that pass the vision check"""
    cands = []
    if os.environ.get("PIXABAY_KEY"):
        cands += pixabay_candidates(row[f"q_{kind}"], SHOT_S, excl, os.environ["PIXABAY_KEY"], work)
    if pexels_key:
        cands += pexels_candidates(row[f"q_{kind}"], SHOT_S, excl, pexels_key, limit=8 - len(cands))
    cands = cands[:10]
    line = noemo(row["buyer"]) if kind == "buyer" else f"{noemo(row['seller'])} ({row['product']})"
    picks = vision_pick(cands, line, row[f"need_{kind}"], work, f"{row['id']}_{kind}")[:n] if cands else []
    for fp in row.get(f"fallback_{kind}", []):   # local re-renders: clips already approved for this reel fill the gaps
        if len(picks) >= n: break
        dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", fp],
                                   capture_output=True, text=True).stdout.strip() or 0)
        picks.append({"id": Path(fp).stem, "path": fp, "dur": dur}); print(f"    {kind}: fallback {Path(fp).name}")
    return picks


def clip_start(c, each):
    """start the shot around the clip's middle frame - the one the vision check saw (a clip's first second is often
    empty: 2026-12-06 the beef clip opened on a bare chopping board). Clips without a checked middle start near 0."""
    if "path" in c:
        return round(max(0.0, min(1.0, c["dur"] - each - 0.3)), 2)
    return round(max(0.0, min(c["dur"] - each - 0.3, c["dur"] / 2 - each / 2)), 2)


def make_reel(row, used, pexels_key, work, local_clips=None):
    """owner 2026-12-06: a new shot every 2-3 s -> 4 shots of 2.25 s: buyer, product, buyer, product.
    One raw clip = one shot; if fewer clips pass, the passing clips share the 9 s (at least 2 needed, buyer first)."""
    if local_clips:
        seq = [{"id": Path(p).stem, "path": p, "dur": 30} for p in local_clips]
    else:
        B = find_clips(row, "buyer", 2, used, pexels_key, work)
        if not B:
            return None, "no footage passed the check for buyer"
        P = find_clips(row, "product", 3, used | {c["id"] for c in B}, pexels_key, work)
        if not P:
            return None, "no footage passed the check for product"
        rest = [c for c in (P[0], B[1] if len(B) > 1 else None, P[1] if len(P) > 1 else None, P[2] if len(P) > 2 else None) if c]
        seq = [B[0]] + rest[:N_SHOTS - 1]
    seq = seq[:N_SHOTS]
    each = round(render.DUR / len(seq), 3)
    shots, clip_ids = [], []
    for c in seq:
        path = Path(c["path"]) if "path" in c else Path(work) / f"px_{c['id']}.mp4"
        if "path" not in c:
            path.write_bytes(http_bytes(c["file"], 300))
            print(f"    shot: {c['id']} ({c['q']}) {c['url']}")
        start = clip_start(c, each)
        shots.append((str(path), start, start + each)); clip_ids.append(c["id"])
    shots[-1] = (shots[-1][0], shots[-1][1], shots[-1][1] + render.DUR - each * (len(seq) - 1))
    out = Path(work) / f"laura_r{row['id']:02d}_box_v5.mp4"
    render.render(row, shots, out, Path(work) / f"png_{row['id']}")
    return {"out": out, "clips": clip_ids}, None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="render only, write nothing to R2")
    ap.add_argument("--keep", type=int, default=4, help="target number of unbooked reels in the queue")
    ap.add_argument("--max", type=int, default=3, help="most reels to render per run")
    ap.add_argument("--row", type=int, help="render this row id (ignores --keep)")
    ap.add_argument("--clips", help="local test: 2-4 mp4 paths, comma separated, skips the footage search and the vision check")
    ap.add_argument("--rows", default=None, help="read rows from this file instead of rows.json (local re-renders)")
    ap.add_argument("--out", default=None, help="keep rendered files in this folder")
    a = ap.parse_args()

    rows = json.loads((Path(a.rows) if a.rows else HERE / "rows.json").read_text(encoding="utf-8"))["rows"]
    work = Path(a.out or tempfile.mkdtemp(prefix="reels_")); work.mkdir(parents=True, exist_ok=True)
    pexels_key = os.environ.get("PEXELS_API_KEY", "")
    if not a.clips and not pexels_key and not os.environ.get("PIXABAY_KEY"):
        raise SystemExit("neither PIXABAY_KEY nor PEXELS_API_KEY is set")

    s3 = cred = None
    if not a.dry_run or not a.clips:
        try:
            cred, s3 = r2()
        except Exception as e:
            if not a.dry_run: raise
            print(f"(no R2 access: {e})")

    def get_json(key, default):
        if not s3: return default
        try: return json.loads(s3.get_object(Bucket=cred["bucket"], Key=key)["Body"].read())
        except s3.exceptions.NoSuchKey: return default

    def put_json(key, obj):
        s3.put_object(Bucket=cred["bucket"], Key=key, Body=json.dumps(obj, indent=1, ensure_ascii=False).encode(), ContentType="application/json")

    state = get_json(STATE_KEY, json.loads(json.dumps(SEED_STATE)))
    queue = get_json(QUEUE_KEY, [])
    waiting = sum(1 for e in queue if e.get("status") == "queued")
    want = 1 if a.row else len(rows) if a.rows else min(a.max, max(0, a.keep - waiting))
    print(f"{waiting} reels waiting to be booked; making up to {want}")
    used = set(state["used_clips"]); made = 0
    todo = [r for r in rows if r["id"] == a.row] if a.row else rows if a.rows else \
           [r for r in rows if r["id"] not in state["done_ids"] and state["fails"].get(str(r["id"]), 0) < 2]
    tries = 0
    for row in todo:
        if made >= want or tries >= 8:   # keep a run under ~30 min even when footage is hard to find
            break
        tries += 1
        print(f"row {row['id']} {row['product']}")
        local = a.clips.split(",") if a.clips else None
        try:
            res, err = make_reel(row, used, pexels_key, work, local)
        except Exception as e:
            res, err = None, f"error: {e}"
        stamp = time.strftime("%Y-%m-%d %H:%M", time.gmtime())
        if not res:
            print(f"::warning::row {row['id']} {row['product']} skipped: {err}")
            state["fails"][str(row["id"])] = state["fails"].get(str(row["id"]), 0) + 1
            state["log"].append(f"{stamp} r{row['id']:02d} skipped: {err}")
            if s3 and not a.dry_run: put_json(STATE_KEY, state)
            continue
        made += 1
        print(f"  rendered {res['out']}")
        if a.dry_run:   # local re-render: record what was made so the caller can upload it and mark the clips used
            used.update(res["clips"]); mf = work / "made.json"
            made_log = json.loads(mf.read_text(encoding="utf-8")) if mf.exists() else []
            made_log.append({"name": f"r{row['id']:02d}", "out": str(res["out"]), "clips": res["clips"], "caption": render.caption_for(row)})
            mf.write_text(json.dumps(made_log, indent=1, ensure_ascii=False), encoding="utf-8")
            continue
        key = f"op_dream/{res['out'].name}"
        s3.upload_file(str(res["out"]), cred["bucket"], key, ExtraArgs={"ContentType": "video/mp4"})
        size = s3.head_object(Bucket=cred["bucket"], Key=key)["ContentLength"]
        if size != res["out"].stat().st_size:
            raise SystemExit(f"upload size mismatch for {key}")
        queue = get_json(QUEUE_KEY, [])   # re-read just before writing
        queue.append({"name": f"r{row['id']:02d}", "key": key, "caption": render.caption_for(row), "thumb_ms": render.THUMB_MS,
                      "status": "queued", "source": "auto", "clips": res["clips"], "made": stamp})
        put_json(QUEUE_KEY, queue)
        state["done_ids"].append(row["id"]); used.update(res["clips"])
        state["used_clips"] = sorted(used, key=str); state["log"].append(f"{stamp} r{row['id']:02d} queued ({key})")
        put_json(STATE_KEY, state)
        print(f"  queued {key}")
    left = sum(1 for r in rows if r["id"] not in state["done_ids"] and state["fails"].get(str(r["id"]), 0) < 2)
    print(f"made {made}; {left} rows left in rows.json")
    if left < 10:
        print(f"::warning::only {left} unused rows left in course_reels/rows.json - add the next batch of deals")


if __name__ == "__main__":
    main()

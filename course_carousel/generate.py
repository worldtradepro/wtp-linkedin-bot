"""Make the next @worldtradepro.course carousel by itself (owner 2026-12-05: "完全自动发", one every 3 days).

Each run, if fewer than --keep carousels wait unbooked in R2 op_carousel/queue.json:
  1. pick the next topic type in turn (avoid -> concept -> news -> howto, topics.json) and the next unused topic
  2. writer  (Claude CLI, web search allowed): write the slide spec as JSON, rules in RULES.md, quotes only from quotes.json
  3. reviewer (fresh Claude call, same checks as the script-logic-reviewer agent): returns a verdict and a corrected spec;
     up to three review rounds, one must say PASS, else the topic counts as failed (2 fails = skipped for good)
  4. code checks (structure, exact book quote, banned words, no links) -> render (render.py) -> shorten slides that overflow
  5. vision check of the rendered slides (Claude reads the PNGs) -> upload slide_N.png to R2 op_carousel/<id>/ and append
     the entry to op_carousel/queue.json as "queued"
worldtradepro/autopost-scheduler (book_course_carousels.py, daily 04:10 UTC) books one every 3 days at 19:00 UTC.
    python generate.py [--dry-run] [--out work] [--type avoid] [--topic a02_proof_of_funds] [--spec file.json]"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import render  # noqa: E402

QUEUE_KEY = "op_carousel/queue.json"
STATE_KEY = "op_carousel/gen_state.json"
MODEL = os.environ.get("CAROUSEL_MODEL", "claude-opus-5-5")
BANNED = [r"\bmiddlem[ae]n\b", r"https?://", r"www\.", r"\bDM me\b", r"guarantee[sd]? (?:profit|income|commission)"]


def r2():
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


def claude(prompt, tools="Read", turns=30, timeout=1500, cwd=None):
    """run the Claude CLI once, return the last JSON object in its answer"""
    cmd = [os.environ.get("CLAUDE_BIN") or shutil.which("claude") or "claude", "-p", prompt, "--allowedTools", tools,
           "--max-turns", str(turns), "--output-format", "json", "--model", MODEL]
    env = dict(os.environ)
    if env.get("CLAUDE_CODE_OAUTH_TOKEN"):   # the secret carries a line break (same fix as course_reels)
        env["CLAUDE_CODE_OAUTH_TOKEN"] = re.sub(r"\s+", "", env["CLAUDE_CODE_OAUTH_TOKEN"])
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", timeout=timeout, cwd=cwd, env=env)
    if r.returncode:
        raise RuntimeError(f"claude CLI failed: {r.stderr[-500:] or r.stdout[-500:]}")
    text = json.loads(r.stdout).get("result", "")
    m = re.search(r"```json\s*(\{.*\})\s*```", text, re.S) or re.search(r"(\{.*\})", text, re.S)
    if not m:
        raise RuntimeError(f"no JSON in answer: {text[:400]}")
    return json.loads(m.group(1))


def base_context():
    rules = (HERE / "RULES.md").read_text(encoding="utf-8")
    quotes = json.loads((HERE / "quotes.json").read_text(encoding="utf-8"))["quotes"]
    example = (HERE / "example_c01.json").read_text(encoding="utf-8")
    qlist = "\n".join(f'- "{q["quote"]}"   ({q["topic"]})' for q in quotes)
    return (f"{rules}\n\n## quotes.json (the ONLY book quotes allowed)\n{qlist}\n\n## Art blocks\n{render.ART_DOC}\n\n"
            f"## A finished, owner-approved spec (type avoid) - same JSON shape, different topic\n```json\n{example}\n```\n")


def write_prompt(kind, topic, done_titles, today):
    t = (f"Topic type: {kind}. Topic: {topic}." if topic else
         f"Topic type: news. Find ONE real commodity-trade news item published in the 14 days before {today} (prices, an export ban "
         f"or quota, a port or regulator fraud warning, a shipping disruption) that matters to a beginner independent broker. "
         f"Fetch the article itself and cite it.")
    return (f"You write one Instagram carousel for @worldtradepro.course. Today is {today}.\n{t}\n\n"
            f"Research first: use WebSearch/WebFetch for every fact you add beyond the research notes. Then write the spec.\n"
            f"Do not repeat these earlier carousels: {done_titles or 'none'}.\n\n{base_context()}\n"
            f'Answer with ONLY one JSON object: the spec (fields id, type, cover, items, question, close, caption) plus '
            f'"sources": [{{"claim": "...", "url": "..."}}]. id = short snake_case. No text outside the JSON.')


def confirm_prompt(spec, before, problems, today):
    """last round: a fresh adversary always finds one more layer, so round 3 only checks the fixes themselves"""
    return (f"Two reviewers corrected this Instagram carousel for @worldtradepro.course (beginner independent commodity "
            f"brokers). Today is {today}. Their fixes: {json.dumps(problems, ensure_ascii=False)}\n\n"
            f"Check ONLY: did any fix add a factual error, a contradiction between slides, an unexplained trade word, or break a "
            f"rule (no earnings promise, nobody accused, no India, book quote exact from quotes.json, no links in the caption)? "
            f"Also confirm nothing in the spec is plainly false. Do not raise new style points. You may make small corrections.\n\n"
            f"{base_context()}\n## Spec before the fixes\n```json\n{json.dumps(before, ensure_ascii=False)}\n```\n"
            f"## Spec after the fixes (check this one)\n```json\n{json.dumps(spec, ensure_ascii=False, indent=1)}\n```\n\n"
            f'Answer with ONLY one JSON object: {{"verdict": "PASS" | "FIX NEEDED", "problems": [...], "spec": <full spec, with any small '
            f'corrections applied>}}. PASS = safe to post as is (after your small corrections). No text outside the JSON.')


def review_prompt(spec, today):
    return (f"You are the adversarial reviewer of an Instagram carousel for @worldtradepro.course, before it is posted "
            f"automatically with no human check. Today is {today}. Check, like the script-logic-reviewer: (1) factual accuracy "
            f"- web-check every number, date and claim against its source; (2) logic - every slide follows, nothing contradicts, "
            f"pictures match the text; (3) plain English for a beginner, every trade word explained once; (4) what an experienced "
            f"physical commodity trader would mock in the comments; (5) safety - no earnings promise, no real company or person "
            f"accused, no India, no politics, the book quote copied exactly from quotes.json, caption without links; (6) go through "
            f"EVERY bullet under 'Things a trader would mock' in the rules and check every slide, box, art block and the caption "
            f"against each one (e.g. advice to withhold KYC papers breaks the KYC bullet); (7) every trade word inside art blocks "
            f"is explained or removed.\n\n"
            f"{base_context()}\n## The spec to review\n```json\n{json.dumps(spec, ensure_ascii=False, indent=1)}\n```\n\n"
            f'Answer with ONLY one JSON object: {{"verdict": "PASS" | "FIX NEEDED" | "BROKEN", "problems": ["slide: problem -> fix"], '
            f'"spec": <the full corrected spec, every fix applied; unchanged if PASS>}}. Use BROKEN only when the topic cannot be '
            f"saved by rewriting. Give PASS when no factual error, contradiction, unexplained jargon or line a trader would mock is "
            f"left; wording polish or a slightly better phrasing is NOT a reason for FIX NEEDED. No text outside the JSON.")


def check(spec):
    """code checks; returns a list of problems"""
    p = []
    for k in ("id", "cover", "items", "question", "close", "caption"):
        if not spec.get(k):
            p.append(f"missing {k}")
    if p:
        return p
    if not 4 <= len(spec["items"]) <= 6:
        p.append(f"{len(spec['items'])} items (need 4-6)")
    quotes = {q["quote"] for q in json.loads((HERE / "quotes.json").read_text(encoding="utf-8"))["quotes"]}
    if render.plain(spec["close"].get("quote", "")) not in quotes:
        p.append("close.quote is not copied exactly from quotes.json")
    txt = json.dumps({k: spec[k] for k in ("cover", "items", "question", "close", "caption")}, ensure_ascii=False)
    for b in BANNED:
        if re.search(b, txt, re.I):
            p.append(f"banned pattern {b}")
    if re.search(r"\bIndia\b|\bIndian\b", txt):
        p.append("mentions India")
    for i, it in enumerate(spec["items"], 1):
        if len(render.plain(it.get("title", "")).split()) > 11:
            p.append(f"item {i} title too long")
        if len(render.plain(it.get("body", "")).split()) > 34:
            p.append(f"item {i} body too long")
    spec["id"] = re.sub(r"[^a-z0-9_]+", "_", spec["id"].lower()).strip("_")[:48]
    return p


def shorten(spec, slides, today):
    prompt = (f"These slides of a carousel overflow their 1080x1350 frame even at the smallest type: {slides} "
              f"(slide 1 = cover, 2.. = items in order, then the question slide, then the close slide). Shorten the text of "
              f"those slides only (and shrink their art block: fewer lines/rows), keep every fact and the meaning. "
              f"Do not touch the book quote.\n```json\n{json.dumps(spec, ensure_ascii=False, indent=1)}\n```\n"
              f"Answer with ONLY the full corrected spec as one JSON object.")
    return claude(prompt, tools="Read", turns=4, timeout=600)


def vision(pngs):
    names = ", ".join(p.name for p in pngs)
    prompt = (f"Open each of these rendered carousel slides with the Read tool: {names}. Check like a designer before posting: "
              f"text cut off or running off the frame, text overlapping other text or a drawing, a drawing that is broken, empty "
              f"or does not match its slide, unreadable contrast, garbled characters. Small style issues do not count. The last slide shows "
              f"the real cover of the book One Percent: its big '1%' runs off the cover's right edge by design - that is not a fault. "
              f'Answer with ONLY JSON: {{"ok": true|false, "problems": ["slide N: ..."]}}')
    return claude(prompt, tools="Read", turns=len(pngs) + 4, timeout=900, cwd=str(pngs[0].parent))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="make and render, write nothing to R2")
    ap.add_argument("--keep", type=int, default=2, help="target number of unbooked carousels in the queue")
    ap.add_argument("--out", default=None)
    ap.add_argument("--type", choices=["avoid", "concept", "news", "howto"])
    ap.add_argument("--topic", help="topics.json id")
    ap.add_argument("--spec", help="skip writing: use this spec file (it is still reviewed unless --no-review)")
    ap.add_argument("--no-review", action="store_true", help="only with --spec: the spec was reviewed by hand already")
    a = ap.parse_args()
    today = time.strftime("%Y-%m-%d", time.gmtime())
    work = Path(a.out or tempfile.mkdtemp(prefix="carousel_")).resolve(); work.mkdir(parents=True, exist_ok=True)
    topics = json.loads((HERE / "topics.json").read_text(encoding="utf-8"))

    cred = s3 = None
    try:
        cred, s3 = r2()
    except Exception as e:
        if not a.dry_run:
            raise
        print(f"(no R2 access: {e})")

    def get_json(key, default):
        if not s3:
            return default
        try:
            return json.loads(s3.get_object(Bucket=cred["bucket"], Key=key)["Body"].read())
        except s3.exceptions.NoSuchKey:
            return default

    def put_json(key, obj):
        s3.put_object(Bucket=cred["bucket"], Key=key, Body=json.dumps(obj, indent=1, ensure_ascii=False).encode(), ContentType="application/json")

    state = get_json(STATE_KEY, {"next_type": 1, "done": ["a01_fake_offer_5_signs"], "titles": ["5 signs an offer is fake"], "fails": {}, "log": []})
    queue = get_json(QUEUE_KEY, [])
    waiting = sum(1 for e in queue if e.get("status") == "queued")
    if waiting >= a.keep and not (a.topic or a.spec or a.type):
        print(f"{waiting} carousels already wait to be booked; nothing to do"); return
    stamp = time.strftime("%Y-%m-%d %H:%M", time.gmtime())

    def log(msg, fail_id=None):
        print(msg)
        state["log"] = (state["log"] + [f"{stamp} {msg}"])[-200:]
        if fail_id:
            state["fails"][fail_id] = state["fails"].get(fail_id, 0) + 1
        if s3 and not a.dry_run:
            put_json(STATE_KEY, state)

    # 1. topic
    if a.spec:
        kind, tid, topic = "given", None, None
    else:
        order = topics["order"]
        kind = a.type or order[state["next_type"] % len(order)]
        if a.topic:
            row = next(r for k in order for r in topics.get(k, []) if r["id"] == a.topic); kind = next(k for k in order if row in topics.get(k, []))
        else:
            rows = [r for r in topics.get(kind, []) if r["id"] not in state["done"] and state["fails"].get(r["id"], 0) < 2 and not r.get("done_by_hand")]
            row = rows[0] if rows else None
            if kind != "news" and not row:
                print(f"::warning::no unused {kind} topics left in topics.json - add more; using news instead"); kind = "news"
        tid, topic = (row["id"], row["topic"]) if kind != "news" and row else (f"news_{today}", None)
        print(f"type {kind}: {topic or 'a news item from the last 14 days'}")

    # 2-3. write and review
    try:
        spec = json.loads(Path(a.spec).read_text(encoding="utf-8")) if a.spec else claude(write_prompt(kind, topic, state["titles"][-30:], today), tools="WebSearch,WebFetch", turns=40)
        (work / "spec_draft.json").write_text(json.dumps(spec, ensure_ascii=False, indent=1), encoding="utf-8")
        if not a.no_review:
            first, fixes = spec, []
            for rnd in (1, 2, 3):
                prompt = confirm_prompt(spec, first, fixes, today) if rnd == 3 else review_prompt(spec, today)
                rv = claude(prompt, tools="WebSearch,WebFetch", turns=40)
                fixes += rv.get("problems", [])
                (work / f"review_{rnd}.json").write_text(json.dumps(rv, ensure_ascii=False, indent=1), encoding="utf-8")
                print(f"review {rnd}: {rv.get('verdict')} - " + " | ".join(rv.get("problems", [])[:8]))
                if rv.get("verdict") == "BROKEN":
                    raise RuntimeError("reviewer: BROKEN - " + "; ".join(rv.get("problems", [])[:3]))
                if rv.get("spec"):
                    spec = rv["spec"]
                if rv.get("verdict") == "PASS":
                    break
            else:
                raise RuntimeError("third review still not PASS")
        probs = check(spec)
        if probs:
            raise RuntimeError("code checks: " + "; ".join(probs))
        # 4. render, shorten what overflows
        out = work / spec["id"]
        pngs, over = render.render(spec, out)
        if over:
            print(f"overflow on slides {over}; shortening")
            spec = shorten(spec, over, today)
            probs = check(spec)
            if probs:
                raise RuntimeError("code checks after shortening: " + "; ".join(probs))
            pngs, over = render.render(spec, out)
            if over:
                raise RuntimeError(f"slides {over} still overflow")
        # 5. vision check
        vz = vision(pngs)
        if not vz.get("ok"):
            raise RuntimeError("vision check: " + "; ".join(vz.get("problems", [])[:4]))
    except Exception as e:
        log(f"{tid or 'spec'} failed: {str(e)[:400]}", fail_id=tid)
        print(f"::warning::carousel not made: {str(e)[:300]}")
        if not a.dry_run:
            state["next_type"] = state["next_type"] + (1 if a.type is None and a.topic is None and not a.spec else 0)
            if s3: put_json(STATE_KEY, state)
        return
    (out / "spec.json").write_text(json.dumps(spec, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"rendered {len(pngs)} slides in {out}")
    if a.dry_run:
        return

    # upload + queue
    name = spec["id"] if spec["id"] not in {e["name"] for e in queue} else f"{spec['id']}_{today.replace('-', '')}"
    keys = []
    for p in pngs:
        k = f"op_carousel/{name}/{p.name}"
        s3.upload_file(str(p), cred["bucket"], k, ExtraArgs={"ContentType": "image/png"})
        if s3.head_object(Bucket=cred["bucket"], Key=k)["ContentLength"] != p.stat().st_size:
            raise SystemExit(f"upload size mismatch for {k}")
        keys.append(k)
    s3.put_object(Bucket=cred["bucket"], Key=f"op_carousel/{name}/spec.json", Body=json.dumps(spec, ensure_ascii=False, indent=1).encode(), ContentType="application/json")
    queue = get_json(QUEUE_KEY, [])   # re-read just before writing
    queue.append({"name": name, "keys": keys, "alts": render.alt_texts(spec), "caption": spec["caption"], "type": kind, "topic": tid,
                  "status": "queued", "made": stamp, "source": "auto" if not a.spec else "spec"})
    put_json(QUEUE_KEY, queue)
    if tid:
        state["done"].append(tid)
    state["titles"].append(render.plain(spec["cover"]["title"]))
    if not (a.type or a.topic or a.spec):
        state["next_type"] += 1
    log(f"{name} queued ({len(keys)} slides, type {kind})")


if __name__ == "__main__":
    main()

"""Weekly watch of official sanction lists for the Buyer Briefing (World Trade Pro).

What it does, for a date range (default: the last 7 days):
  1. US Treasury (OFAC): reads the "Recent Actions" notices dated in the range and takes the ENTITIES added to the SDN list.
  2. UK Sanctions List (FCDO, Open Government Licence v3.0): entities whose "Date Designated" is in the range.
  3. US Consolidated Screening List (trade.gov): keeps a small snapshot of the Commerce Department lists (Entity List,
     Denied Persons, Unverified, Military End User) and reports names that were not in the previous snapshot.
     These lists carry no reliable dates, so the first run only makes the snapshot.
  4. World Bank list of debarred firms: firms whose debarment starts in the range. The Bank's public page
     (worldbank.org/.../procurement/debarred-firms) loads this list from a data address with a key printed in the page
     itself; the script reads the page and makes the same one request a visitor's browser makes. The key is never stored.
  5. Optional: compares every new name with our own supplier names (a text file, one name per line). A match is a
     lead for a person to check, never proof that it is the same company.

Read-only: it downloads public files and writes its own output folder. Nothing is published by this script.
Run:  python -I scripts/sanctions_watch.py --from 2026-11-22 --to 2026-11-28 [--suppliers names.txt]
Official lists only. Not legal advice: a buyer must check the official entry before acting.
"""
import argparse, csv, datetime, html, io, json, os, re, sys, urllib.request

UA = {'User-Agent': 'Mozilla/5.0 (sanctions-watch)'}
OFAC = 'https://ofac.treasury.gov'
UK_CSV = 'https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv'
WB_PAGE = 'https://www.worldbank.org/en/projects-operations/procurement/debarred-firms'
CSL_CSV = 'https://data.trade.gov/downloadable_consolidated_screening_list/v1/consolidated.csv'
BIS = ('Entity List', 'Denied Persons', 'Unverified List', 'Military End User')
INDUSTRY = re.compile(r'petro|oil|gas\b|energy|steel|metal|alumin|copper|mining|mineral|chemic|polymer|plastic|engineer|machin|equipment|electr|semicon|technolog|'
                      r'industr|manufactur|shipping|marine|maritime|tanker|logistic|aviation|aerospace|construct|cement|building material|raw material|spare part|commodit', re.I)
csv.field_size_limit(10 ** 9)


def get(url, binary=False):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
        b = r.read()
    return b if binary else b.decode('utf-8', 'replace')


def norm(s):
    s = re.sub(r'\(.*?\)', ' ', s.lower())
    s = re.sub(r'\b(co|company|corp|corporation|inc|ltd|limited|llc|l l c|plc|gmbh|sa|s a|ag|bv|fze|fzco|dmcc|jsc|ojsc|pjsc|pte|sdn|bhd|srl|spa|oy|ab|as|group|holding|holdings)\b', ' ',
               re.sub(r'[^a-z0-9]+', ' ', s))
    return ' '.join(s.split())


def text_of(page):
    i = page.find('<main')
    t = page[i:] if i > 0 else page
    t = re.sub(r'<script.*?</script>|<style.*?</style>', '', t, flags=re.S)
    t = html.unescape(re.sub(r'<(p|br|h\d|li|div)[^>]*>', '\n', t))
    return re.sub(r'\n\s*\n+', '\n', re.sub(r'<[^>]+>', '', t))


def ofac(a, b):
    out, notices = [], []
    idx = get(OFAC + '/recent-actions')
    for m in sorted(set(re.findall(r'href="(/recent-actions/(\d{8}))"', idx))):
        d = datetime.datetime.strptime(m[1], '%Y%m%d').date()
        if not (a <= d <= b):
            continue
        t = text_of(get(OFAC + m[0]))
        title = (re.search(r'\n\s*([^\n]+)\n\s*Release Date', t) or [None, ''])[1].strip()
        notices.append({'date': d.isoformat(), 'title': title, 'url': OFAC + m[0]})
        blk = re.search(r'The following entit(?:y has|ies have) been added to OFAC\'s SDN List:\s*(.*?)(?:\nThe following|\nUnrelated Administrative|\Z)', t, flags=re.S)
        if not blk:
            continue
        for line in blk.group(1).split('\n'):
            line = line.strip()
            if not re.search(r'\[[A-Z0-9\-]+\]', line):
                continue
            name = re.split(r' \((?:Arabic|Cyrillic|Chinese|Latin|a\.k\.a\.|f\.k\.a\.)|, ', line, 1)[0].strip()
            head = line.split(';', 1)[0]
            country = head.rsplit(',', 1)[-1].strip() if ',' in head else ''
            prog = ', '.join(re.findall(r'\[([A-Z0-9\-]+)\]', line))
            out.append({'list': 'US Treasury SDN list', 'date': d.isoformat(), 'name': name, 'country': country, 'reason': prog, 'notice': title, 'url': OFAC + m[0]})
    return out, notices


def uk(a, b, raw=None):
    raw = raw or get(UK_CSV, True).decode('utf-8-sig', 'replace')
    first, rest = raw.split('\n', 1)
    out, seen = [], set()
    for r in csv.DictReader(io.StringIO(rest)):
        if r.get('Designation Type') != 'Entity' or not (r.get('Name type') or '').lower().startswith('primary') or r['Unique ID'] in seen:
            continue
        try:
            d = datetime.datetime.strptime(r['Date Designated'].strip(), '%d/%m/%Y').date()
        except ValueError:
            continue
        if a <= d <= b:
            seen.add(r['Unique ID'])
            out.append({'list': 'UK Sanctions List', 'date': d.isoformat(), 'name': r['Name 6'].strip(), 'country': r.get('Address Country', '').strip(),
                        'reason': re.sub(r'^The | \(Sanctions\).*$| Regulations.*$', '', r.get('Regime Name', '')).strip(), 'notice': r['Unique ID'],
                        'url': 'https://www.gov.uk/government/publications/the-uk-sanctions-list'})
    return out, first.strip()


def worldbank(a, b):
    page = get(WB_PAGE)
    api = re.search(r'var prodtabApi\s*=\s*"([^"]+)"', page)
    key = re.search(r'var propApiKey\s*=\s*"([^"]+)"', page)
    if not api or not key:
        raise RuntimeError('the World Bank page no longer shows its data address; read the page by hand')
    with urllib.request.urlopen(urllib.request.Request(api.group(1), headers=dict(UA, apikey=key.group(1))), timeout=180) as r:
        rows = json.loads(r.read().decode('utf-8', 'replace'))['response']['ZPROCSUPP']
    out = []
    for r in rows:
        d = (r.get('DEBAR_FROM_DATE') or '')[:10]
        if r.get('SUPP_TYPE_CODE') != 'F' or not d or not (a.isoformat() <= d <= b.isoformat()):
            continue
        to = (r.get('DEBAR_TO_DATE') or '')[:10]
        out.append({'list': 'World Bank debarred firms', 'date': d, 'name': (r.get('SUPP_NAME') or '').strip(), 'country': (r.get('COUNTRY_NAME') or '').strip(),
                    'reason': (r.get('DEBAR_REASON') or '').strip(), 'notice': 'until ' + ('further notice' if to.startswith('2999') else to), 'city': (r.get('SUPP_CITY') or '').strip(),
                    'status': (r.get('SUPP_ELIG_STAT') or '').strip(), 'url': WB_PAGE})
    return out, {'firms_on_list': sum(1 for r in rows if r.get('SUPP_TYPE_CODE') == 'F'), 'rows': len(rows)}


def csl(folder, today):
    rows = csv.DictReader(io.StringIO(get(CSL_CSV, True).decode('utf-8-sig', 'replace')))
    now = {}
    for r in rows:
        if any(k in r['source'] for k in BIS) and r['name']:
            now[r['source'].split(' - ')[0] + '|' + r['name'].strip()] = (r.get('addresses') or '').split(';')[0][-60:]
    old_files = sorted(f for f in os.listdir(folder) if f.startswith('csl_bis_') and f < 'csl_bis_%s.json' % today)
    new = []
    if old_files:
        old = json.load(open(os.path.join(folder, old_files[-1]), encoding='utf-8'))
        for k, addr in now.items():
            if k not in old:
                src, name = k.split('|', 1)
                new.append({'list': 'US Commerce ' + src, 'date': today, 'name': name, 'country': addr.rsplit(',', 1)[-1].strip(), 'reason': 'export controls',
                            'notice': 'not in snapshot ' + old_files[-1][8:18], 'url': 'https://www.trade.gov/consolidated-screening-list'})
    json.dump(now, open(os.path.join(folder, 'csl_bis_%s.json' % today), 'w', encoding='utf-8'), ensure_ascii=False)
    return new, len(now), (old_files[-1][8:18] if old_files else None)


def main():
    ap = argparse.ArgumentParser()
    today = datetime.date.today()
    ap.add_argument('--from', dest='a', default=(today - datetime.timedelta(7)).isoformat())
    ap.add_argument('--to', dest='b', default=today.isoformat())
    ap.add_argument('--suppliers', help='text file with our supplier names, one per line (optional)')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'sanctions_watch'))
    ap.add_argument('--uk-file', help='use an already downloaded UK CSV')
    ap.add_argument('--no-csl', action='store_true', help='skip the US Commerce snapshot (of use only with the snapshot of the week before)')
    x = ap.parse_args()
    a, b = datetime.date.fromisoformat(x.a), datetime.date.fromisoformat(x.b)
    os.makedirs(x.out, exist_ok=True)
    res = {'from': x.a, 'to': x.b, 'made': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'errors': []}
    items = []
    for label, fn in (('ofac', lambda: ofac(a, b)), ('worldbank', lambda: worldbank(a, b)), ('uk', lambda: uk(a, b, open(x.uk_file, encoding='utf-8-sig', newline='').read() if x.uk_file else None))):
        try:
            got, meta = fn()
            items += got
            res[label + '_meta'] = meta
        except Exception as ex:   # one source failing must not hide the others; the gap is reported
            res['errors'].append('%s: %s' % (label, ex))
    try:
        if x.no_csl:
            raise RuntimeError('skipped')
        got, n, prev = csl(x.out, today.isoformat())
        items += got
        res['csl_meta'] = {'names_in_snapshot': n, 'compared_with': prev}
    except Exception as ex:
        if not x.no_csl:
            res['errors'].append('csl: %s' % ex)
    sup = {}
    if x.suppliers:
        for line in open(x.suppliers, encoding='utf-8'):
            k = norm(line)
            if len(k) >= 6:
                sup.setdefault(k, line.strip())
    for it in items:
        it['industrial'] = bool(INDUSTRY.search(it['name']))
        it['our_supplier'] = sup.get(norm(it['name'])) if sup else None
    res['items'] = items
    path = os.path.join(x.out, 'watch_%s_%s.json' % (x.a, x.b))
    json.dump(res, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('range %s to %s: %d new entities (%d look industrial, %d match one of our supplier names)' % (
        x.a, x.b, len(items), sum(i['industrial'] for i in items), sum(1 for i in items if i['our_supplier'])))
    for k in ('ofac_meta', 'uk_meta', 'worldbank_meta', 'csl_meta', 'errors'):
        print(' ', k, json.dumps(res.get(k), ensure_ascii=False)[:400])
    print('saved', path)


if __name__ == '__main__':
    main()

"""python globe/music.py <script.json> <out.wav>
Original music for Daily Project Globe (128 BPM, every sound synthesised here: no samples, WTP owns it). Instruments from sandbox_fable/music_v3.py."""
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

SR = 44100
BPM = 128
BEAT = 60 / BPM
BAR = 4 * BEAT
import json, sys
SPEC = json.load(open(Path(__file__).parent / sys.argv[1], encoding="utf-8"))
TOTAL = SPEC["duration"]
N = int(TOTAL * SR)
rng = np.random.default_rng(7)
BUS = {'d': np.zeros((2, N)), 'm': np.zeros((2, N))}   # drums / music (music gets the sidechain pump)


def at(t): return int(round(t * SR))


def add(sig, t, gain=1.0, pan=0.0, bus='d'):
    i = at(t)
    if i >= N: return
    s = sig[: N - i] * gain
    BUS[bus][0, i:i + len(s)] += s * np.sqrt(0.5 * (1 - pan))
    BUS[bus][1, i:i + len(s)] += s * np.sqrt(0.5 * (1 + pan))


def lp(x, f, o=2): return sosfilt(butter(o, f, 'low', fs=SR, output='sos'), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x)
def bp(x, a, b, o=2): return sosfilt(butter(o, [a, b], 'band', fs=SR, output='sos'), x)
def tt(d): return np.arange(int(d * SR)) / SR
def mtof(m): return 440 * 2 ** ((m - 69) / 12)


def saw(f, d, detune=0.0):
    t = tt(d); ph = rng.random()
    return 2 * ((t * f * (1 + detune) + ph) % 1) - 1


# ---------- instruments ----------
def kick():
    t = tt(0.42)
    f = 46 + 110 * np.exp(-t * 32)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 7.5)
    click = hp(rng.standard_normal(len(t)), 2500) * np.exp(-t * 300) * 0.35
    return np.clip(body + click, -1, 1) * 0.9


def clap():
    t = tt(0.3)
    n = bp(rng.standard_normal(len(t)), 900, 5000)
    env = np.exp(-t * 22)
    for k in (0.008, 0.016):                    # three quick hits = clap
        env += np.exp(-np.clip(t - k, 0, None) * 120) * (t >= k) * 0.6
    return n * env * 0.6


def hat(open_=False):
    t = tt(0.25 if open_ else 0.06)
    return lp(hp(rng.standard_normal(len(t)), 7000), 12500) * np.exp(-t * (14 if open_ else 70)) * 0.22


def bass(m, d):
    f = mtof(m); t = tt(d)
    x = saw(f, d) + 0.6 * np.sin(2 * np.pi * f / 2 * t)
    env = np.minimum(1, t / 0.004) * np.exp(-t * 5)
    return lp(x * env, 700) * 0.55


def pad(notes, d, cut):
    t = tt(d); x = np.zeros(len(t))
    for m in notes:
        for dt in (-0.012, -0.005, 0, 0.006, 0.013):
            x += saw(mtof(m), d, dt)
    x = lp(x / (len(notes) * 5), cut, 2)
    env = np.minimum(1, t / 0.02) * np.minimum(1, (d - t) / 0.05)
    return x * env


def pluck(m, d=0.22):
    t = tt(d); f = mtof(m)
    x = saw(f, d) + 0.5 * saw(f * 2, d, 0.003)
    return lp(x * np.exp(-t * 16), 3200) * 0.28


def riser(d):
    t = tt(d); u = t / d
    n = rng.standard_normal(len(t)); out = np.zeros(len(t)); seg = int(0.05 * SR)
    for s in range(0, len(t), seg):       # rising band-pass sweep, in short blocks
        c = 400 * (16 ** u[s])
        out[s:s + seg] = bp(n[s:s + seg + 0], c * 0.7, min(c * 1.4, 18000))[: len(out[s:s + seg])]
    tone = np.sin(2 * np.pi * np.cumsum(220 * 4 ** u) / SR) * 0.15
    return (out * 0.5 + tone) * u ** 2


def boom():
    t = tt(2.4)
    f = 30 + 70 * np.exp(-t * 9)
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.2)
    n = lp(rng.standard_normal(len(t)), 3000) * np.exp(-t * 9) * 0.5
    return (sub + n) * 0.6


def crash():
    t = tt(2.0)
    return lp(hp(rng.standard_normal(len(t)), 4500), 11000) * np.exp(-t * 2.6) * 0.16



# ---------- arrangement (Daily Project Globe: hits follow the picture, in seconds) ----------
CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]     # Am F C G
ROOTS = [33, 29, 36, 31]
ARP = [0, 1, 2, 1, 2, 0, 1, 2]
side = np.ones(N)
FLIGHTS = SPEC["music"]["flights"]   # riser while the camera flies
CARDS = SPEC["music"]["cards"]       # crash + boom when the pin lands
OUTRO = SPEC["music"]["outro"]
NB = int(np.ceil(TOTAL / BAR))
for b in range(NB):
    t0 = b * BAR; ch = CHORDS[b % 4]; root = ROOTS[b % 4]
    for k in range(4):
        tk = t0 + k * BEAT
        if tk >= TOTAL: break
        add(kick(), tk, 0.95)
        i = at(tk); w = min(int(0.22 * SR), N - i)
        side[i:i + w] = np.minimum(side[i:i + w], 0.3 + 0.7 * (np.arange(w) / w) ** 0.6)
        if k in (1, 3) and b >= 1: add(clap(), tk, 0.55)
        add(hat(True), tk + BEAT / 2, 0.6, 0.25)
        for s in (1, 3): add(hat(), tk + s * BEAT / 4, 0.55, -0.25)
        add(bass(root + (12 if k == 3 else 0), BEAT / 2 - 0.01), tk + BEAT / 2, 1.0, bus='m')
    late = t0 >= OUTRO - 0.5
    add(pad(ch, BAR, 4200 if late else (2000 if b == 0 else 3000)), t0, 0.5, bus='m')
    for s in range(8):
        up = 12 if late and s % 2 else 0
        add(pluck(ch[ARP[s]] + 12 + up), t0 + s * BEAT / 2, 0.55 if b == 0 else 0.8, 0.3 if s % 2 else -0.3, bus='m')
    if late: add(pad([m + 12 for m in ch], BAR, 3500), t0, 0.35, bus='m')
for a, z in FLIGHTS: add(riser(z - a), a, 0.55, bus='m')
for c in CARDS: add(crash(), c, 1.0, 0.2); add(boom(), c, 0.6)
add(riser(1.2), OUTRO - 1.2, 0.6, bus='m')
add(crash(), OUTRO, 1.2, -0.3); add(crash(), OUTRO + 0.01, 1.2, 0.3); add(boom(), OUTRO, 0.9)
END = np.floor((TOTAL - BEAT) / BEAT + 1e-6) * BEAT     # the last whole beat of the grid (a stab off the grid sounded broken, owner 2026-12-05)
add(boom(), END, 0.8); add(crash(), END, 1.0); add(pad([57, 64, 69, 72], BEAT, 4000), END, 0.8, bus='m')

mix = BUS['d'] + BUS['m'] * side
ir_t = tt(1.2)
for ch in range(2):
    ir = rng.standard_normal(len(ir_t)) * np.exp(-ir_t * 4.5); ir = lp(ir, 5000); ir /= np.sqrt((ir ** 2).sum())
    mix[ch] = mix[ch] + 0.12 * fftconvolve(mix[ch], ir)[:N]
mix = np.stack([lp(mix[0], 14000), lp(mix[1], 14000)])   # clean master: no saturation
mix /= np.abs(mix).max() / 0.89
cut = min(N, at(END + BEAT)); fade = min(int(0.25 * SR), cut); mix[:, cut - fade:cut] *= np.linspace(1, 0, fade); mix[:, cut:] = 0   # the stab rings out, then silence
from scipy.io import wavfile
wavfile.write(sys.argv[2], SR, (mix.T * 32767).astype(np.int16))
rms = [np.sqrt((mix[:, at(t):at(t + BAR)] ** 2).mean()) for t in np.arange(0, TOTAL - 0.1, BAR)]
crest = 20 * np.log10(np.abs(mix).max() / np.sqrt((mix ** 2).mean()))
print('bar RMS', [round(float(r), 3) for r in rms], 'crest dB', round(float(crest), 1))

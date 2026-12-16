"""Generate neural-TTS audio sprites for every chapter + global content.

Each sprite is one MP3 (CBR, 24 kHz mono) made of clips separated by silence;
offsets [start, duration] in seconds are written to build/audio-index.json.
Clips are cached by hash, so re-running only synthesises new text.
Usage: venv/bin/python build_audio.py <book-id> [chapter numbers...] [g]   (no numbers = all chapters + global)
"""
import asyncio, glob, hashlib, json, os, re, subprocess, sys, wave
import edge_tts

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 2 or not os.path.isdir(os.path.join(ROOT, "src", "books", sys.argv[1])):
    sys.exit("usage: build_audio.py <book-id> [chapter numbers...] [g]")
BOOK = sys.argv[1]
SRC = os.path.join(ROOT, "src", "books", BOOK)
OUT = os.path.join(ROOT, "books", BOOK, "audio")
CACHE = os.path.join(ROOT, "src", "cache")   # shared by all books (clips are keyed by text+voice)
IDX = os.path.join(SRC, "build", "audio-index.json")
os.makedirs(OUT, exist_ok=True); os.makedirs(CACHE, exist_ok=True); os.makedirs(os.path.dirname(IDX), exist_ok=True)
V = {"T": "de-DE-TanjaNeural", "C": "de-DE-ChristophNeural", "I": "de-AT-IngridNeural", "J": "de-AT-JonasNeural"}
SR = 24000
PAD = 0.45  # seconds of silence after each clip

clean = lambda s: re.sub(r"[*_]", "", s).replace("(ca.)", "").strip()

def key(text, voice, rate):
    return hashlib.sha1(f"{voice}|{rate}|{text}".encode()).hexdigest()[:16]

async def synth(sem, text, voice, rate):
    k = key(text, voice, rate)
    mp3, wav = f"{CACHE}/{k}.mp3", f"{CACHE}/{k}.wav"
    if os.path.exists(wav) and os.path.getsize(wav) > 100:
        return wav
    async with sem:
        for attempt in range(8):
            if not (os.path.exists(mp3) and os.path.getsize(mp3) > 0):
                try:
                    await edge_tts.Communicate(text, voice, rate=rate).save(mp3)
                except Exception as e:
                    print("retry", text[:40], str(e)[:80], file=sys.stderr)
                    if os.path.exists(mp3): os.remove(mp3)
                    await asyncio.sleep(3 + attempt * 3)
                    continue
            p = await asyncio.create_subprocess_exec("ffmpeg", "-loglevel", "error", "-y", "-i", mp3, "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,adelay=60", "-ar", str(SR), "-ac", "1", "-c:a", "pcm_s16le", wav)
            await p.wait()
            if p.returncode == 0 and os.path.exists(wav) and os.path.getsize(wav) > 100:
                return wav
            print("bad mp3, refetch", text[:40], file=sys.stderr)  # truncated download
            for f in (mp3, wav):
                if os.path.exists(f): os.remove(f)
            await asyncio.sleep(2)
    raise RuntimeError(f"TTS failed after retries: {text[:60]}")

def make_sprite(name, wavs):
    """Concatenate WAVs with padding, return [[start, dur], ...] and write OUT/name.mp3"""
    offs, frames, t = [], [], 0.0
    pad = b"\x00\x00" * int(SR * PAD)
    for w in wavs:
        with wave.open(w) as f:
            data = f.readframes(f.getnframes())
        dur = len(data) / 2 / SR
        offs.append([round(t, 3), round(dur, 3)])
        frames.append(data); frames.append(pad)
        t += dur + PAD
    tmp = f"{CACHE}/_{name}.wav"
    with wave.open(tmp, "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(SR); f.writeframes(b"".join(frames))
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", tmp, "-c:a", "libmp3lame", "-b:a", "48k", "-ar", str(SR), f"{OUT}/{name}.mp3"], check=True)
    os.remove(tmp)
    return offs

def chapter_jobs(d):
    n = d["n"]
    vo = lambda i: V["C"] if i % 2 else V["T"]
    s = {
        f"k{n}-v": [(clean(v[1]), V["T"], "-10%") for v in d["vocab"]],
        f"k{n}-e": [(clean(v[5]), vo(i), "-8%") for i, v in enumerate(d["vocab"])],
        f"k{n}-g": [(clean(x[0]), vo(i), "-8%") for i, x in enumerate(ex for g in d["grammar"] for ex in g["examples"])],
        f"k{n}-p": [(clean(p[0]), V["C"], "-15%") for p in d["pron"]["items"]],
        f"k{n}-d": [(clean(x), V["T"], "-15%") for x in d["dict"]],
        f"k{n}-s": [(clean(x["model"]), V["C"], "-5%") for x in d["speaking"]] + [(clean(d["writing"]["model"]), V["T"], "-5%")],
    }
    if d.get("reading"):
        s[f"k{n}-r"] = [(clean(r["text"]).replace("\n\n", "\n"), vo(i), "-5%") for i, r in enumerate(d["reading"])]
    if d.get("dialog"):
        q = []
        for t in d["dialog"]["turns"]:
            q.append((clean(t["p"]), V[t["voice"]], "-5%"))
            q.append((clean(t["model"]), V["C"] if t["voice"] in "TI" else V["T"], "-8%"))
        s[f"k{n}-q"] = q
    if d.get("ab"):  # Arbeitsbuch set: one clip per say line, repeat item, dict item, in exercise order (app.html abAu)
        a = []
        for e in d["ab"]:
            a += [(clean(t), V[v], "-10%") for v, t in e.get("say", [])]
            if e["type"] == "repeat": a += [(clean(t), V["T"], "-10%") for t in e["items"]]
            if e["type"] == "dict": a += [(clean(t), V["T"], "-15%") for t in e["items"]]
        s[f"k{n}-a"] = a
    tracks = {f"k{n}-{L['id']}": [(clean(t), V[w], "-5%") for w, t in L["lines"]] for L in d["listen"]}
    return s, tracks

def global_jobs(g):
    words = [w for grp in g["pairs"] for pair in grp["p"] for w in pair]
    lab = [" ".join(t[0] for t in it["t"]) for it in g["lab"]]
    pers = [clean(r[0]) for t in g["persian"] for r in t["rows"]]
    return {"g-pairs": [(w, V["C"], "-12%") for w in words],
            "g-lab": [(fix_sentence(x), V["T"], "-8%") for x in lab],
            "g-fa": [(x, V["C"], "-8%") for x in pers]}, {}

def fix_sentence(s):
    s = s[0].upper() + s[1:]
    return s + "."

async def main(chs, do_global):
    sem = asyncio.Semaphore(4)
    idx = json.load(open(IDX)) if os.path.exists(IDX) else {}
    work = []
    for n in chs:
        d = json.load(open(f"{SRC}/chapters/k{n}.json", encoding="utf-8"))
        work.append(chapter_jobs(d))
    if do_global:
        work.append(global_jobs(json.load(open(f"{SRC}/global.json", encoding="utf-8"))))
    for sprites, tracks in work:
        allj = [j for v in sprites.values() for j in v] + [j for v in tracks.values() for j in v]
        uniq = list(dict.fromkeys(allj))
        res = await asyncio.gather(*(synth(sem, *j) for j in uniq))
        m = dict(zip(uniq, res))
        for name, jobs in sprites.items():
            idx[name] = make_sprite(name, [m[j] for j in jobs])
        for name, jobs in tracks.items():
            make_sprite(name, [m[j] for j in jobs])  # one continuous track with pauses
            idx[name] = True
        print("built", ", ".join(list(sprites) + list(tracks)), flush=True)
        json.dump(idx, open(IDX, "w"))
    json.dump(idx, open(IDX, "w"))

args = sys.argv[2:]
if args:
    chs = [int(a) for a in args if a.isdigit()]
    do_global = "g" in args
else:
    chs = sorted(int(re.findall(r"k(\d+)", p)[0]) for p in glob.glob(f"{SRC}/chapters/k*.json"))
    do_global = True
asyncio.run(main(chs, do_global))

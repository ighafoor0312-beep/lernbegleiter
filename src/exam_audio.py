"""Make the audio for a mock exam set: one MP3 per clip (every object with "id" and "s" in the set JSON),
plus "Beispiel" / "Nummer eins" ... announcements. Clips are cached by text+voice in src/cache.
Usage: tts-venv/bin/python src/exam_audio.py src/exams/goethe-a1-1.json exams/goethe-a1/audio"""
import asyncio, hashlib, json, os, subprocess, sys
import edge_tts

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SET = os.path.join(ROOT, sys.argv[1]) if len(sys.argv) > 1 else sys.exit(__doc__)
OUT = os.path.join(ROOT, sys.argv[2] if len(sys.argv) > 2 else "exams/goethe-a1/audio")
CACHE = os.path.join(ROOT, "src", "cache")
os.makedirs(OUT, exist_ok=True); os.makedirs(CACHE, exist_ok=True)
D = json.load(open(SET, encoding="utf-8"))
VO = D["voices"]
NUM = ["Beispiel", "Nummer eins", "Nummer zwei", "Nummer drei", "Nummer vier", "Nummer fünf", "Nummer sechs", "Nummer sieben",
       "Nummer acht", "Nummer neun", "Nummer zehn", "Nummer elf", "Nummer zwölf", "Nummer dreizehn", "Nummer vierzehn", "Nummer fünfzehn"]
SR, GAP = 24000, 0.5

def clips(o, acc):
    if isinstance(o, dict):
        if "id" in o and "s" in o: acc.append((o["id"], o["s"]))
        for v in o.values(): clips(v, acc)
    elif isinstance(o, list):
        for v in o: clips(v, acc)
    return acc

async def synth(sem, text, voice, rate="-8%"):
    k = hashlib.sha1(f"{voice}|{rate}|{text}".encode()).hexdigest()[:16]
    mp3, wav = f"{CACHE}/{k}.mp3", f"{CACHE}/{k}.wav"
    if os.path.exists(wav) and os.path.getsize(wav) > 100: return wav
    async with sem:
        for attempt in range(8):
            try:
                await edge_tts.Communicate(text, voice, rate=rate).save(mp3)
                subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", mp3, "-af",
                                "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse",
                                "-ar", str(SR), "-ac", "1", "-c:a", "pcm_s16le", wav], check=True)
                if os.path.getsize(wav) > 100: return wav
            except Exception as e:
                print("retry", text[:40], str(e)[:80], file=sys.stderr)
                await asyncio.sleep(3 + attempt * 3)
    raise RuntimeError("TTS failed: " + text[:60])

async def main():
    sem = asyncio.Semaphore(4)
    jobs = clips(D, []) + [(f"num-{i}", [["X", t]]) for i, t in enumerate(NUM)]
    async def one(cid, lines):
        out = f"{OUT}/{cid}.mp3"
        wavs = [await synth(sem, t, VO[v]) for v, t in lines]
        h = hashlib.sha1("|".join(wavs).encode()).hexdigest()[:10]
        stamp = f"{OUT}/.{cid}.h"
        if os.path.exists(out) and os.path.exists(stamp) and open(stamp).read() == h: return
        lst = f"{CACHE}/{cid}-{h}.txt"
        gap = f"{CACHE}/gap.wav"
        if not os.path.exists(gap):
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"anullsrc=r={SR}:cl=mono", "-t", str(GAP), "-c:a", "pcm_s16le", gap], check=True)
        with open(lst, "w") as f:
            for i, w in enumerate(wavs):
                if i: f.write(f"file '{gap}'\n")
                f.write(f"file '{w}'\n")
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-ar", str(SR), "-ac", "1", "-b:a", "48k", out], check=True)
        os.remove(lst); open(stamp, "w").write(h)
    await asyncio.gather(*(one(c, l) for c, l in jobs))
    print(len(jobs), "clips ->", os.path.relpath(OUT, ROOT))

asyncio.run(main())

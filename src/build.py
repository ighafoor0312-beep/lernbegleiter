"""Build every book: src/books/<id>/ (chapters, global.json, config.json, build/audio-index.json)
-> books/<id>/data/*.js, plus books.js (catalogue) and index.html (engine). Usage: python3 build.py"""
import glob, hashlib, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src")
dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
books = json.load(open(f"{SRC}/books.json", encoding="utf-8"))
for b in books:
    bs, out = f"{SRC}/books/{b['id']}", f"{ROOT}/books/{b['id']}/data"
    os.makedirs(out, exist_ok=True)
    ip = f"{bs}/build/audio-index.json"
    idx = json.load(open(ip)) if os.path.exists(ip) else {}
    manifest = []
    for p in sorted(glob.glob(f"{bs}/chapters/k*.json"), key=lambda p: int(re.findall(r"k(\d+)", p)[0])):
        d = json.load(open(p, encoding="utf-8"))
        n = d["n"]
        d.setdefault("lws", [d["ub"][1] - 1, d["ub"][1]])   # Netzwerk: Lernwortschatz = last two ÜB pages
        d["audio"] = {k: idx.get(f"k{n}-{k}") for k in "vegpdsrqa"}
        d["tracks"] = [L["id"] for L in d["listen"] if idx.get(f"k{n}-{L['id']}")]
        open(f"{out}/k{n}.js", "w", encoding="utf-8").write(f"NW.add({dump(d)});\n")
        manifest.append({"n": n, "title": d["title"], "titleEn": d["titleEn"], "titleFa": d["titleFa"],
                         "words": len(d["vocab"]), "ex": len(d["exercises"]), "audio": all(v for k, v in d["audio"].items() if k in "vegpds")})
    g = json.load(open(f"{bs}/global.json", encoding="utf-8"))
    g["audio"] = {k: idx.get(f"g-{k}") for k in ("pairs", "lab", "fa")}
    cfg = json.load(open(f"{bs}/config.json", encoding="utf-8")) if os.path.exists(f"{bs}/config.json") else {}
    cfg.setdefault("level", b["level"]); cfg.setdefault("book", b["title"])
    body = f"NW.global={dump(g)};\nNW.list={dump(manifest)};\nNW.cfg={dump(cfg)};\n"
    ver = hashlib.sha1(body.encode() + b"".join(open(f, "rb").read() for f in sorted(glob.glob(f"{out}/k*.js")))).hexdigest()[:10]
    au = sorted(os.path.basename(f)[:-4] for f in glob.glob(f"{ROOT}/books/{b['id']}/audio/*.mp3"))
    mb = round(sum(os.path.getsize(f) for f in glob.glob(f"{ROOT}/books/{b['id']}/audio/*.mp3")) / 1e6)
    open(f"{out}/global.js", "w", encoding="utf-8").write(body + f"NW.ver={json.dumps(ver)};\nNW.au={dump(au)};NW.auMB={mb};\n")
    b["v"], b["n"] = ver, len(manifest)
    print(b["id"], "chapters:", [m["n"] for m in manifest], "audio ok:", [m["n"] for m in manifest if m["audio"]])
open(f"{ROOT}/books.js", "w", encoding="utf-8").write(f"NW.books={dump(books)};\n")
html = open(f"{SRC}/app.html", encoding="utf-8").read()
v = hashlib.sha1(html.encode() + open(f"{ROOT}/books.js", "rb").read()).hexdigest()[:10]
html = html.replace('src="books.js"', f'src="books.js?v={v}"')
open(f"{ROOT}/index.html", "w", encoding="utf-8").write(html)
import re
sw = open(f"{ROOT}/sw.js", encoding="utf-8").read()
open(f"{ROOT}/sw.js", "w", encoding="utf-8").write(re.sub(r'const V = "[^"]*";', f'const V = "{v}";', sw))
# Keep the certificate server's requirement data in step with the books (deploy cert-worker if it changes).
import shutil, subprocess
if shutil.which("node"):
    _bi = f"{ROOT}/cert-worker/src/bookinfo.js"
    _old = open(_bi, encoding="utf-8").read() if os.path.exists(_bi) else ""
    subprocess.run(["node", f"{ROOT}/cert-worker/tools/gen-bookinfo.mjs"], check=False, capture_output=True)
    if os.path.exists(_bi) and open(_bi, encoding="utf-8").read() != _old:
        print("cert-worker/src/bookinfo.js changed: run `npx wrangler deploy` in cert-worker/")
# Mock exams: public sets without answers + the server's answer key.
subprocess.run(["python3", f"{SRC}/build_exams.py"], check=True)

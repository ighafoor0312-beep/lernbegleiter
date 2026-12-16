"""Helpers for the Arbeitsbuch exercise sets (chapter key "ab"). See SCHEMA3.md.

X(ub, title, sec, tag, type, (h, en, fa), rule, ruleFa, **fields) -> one exercise dict
write_chapter(n, AB, PARTS) validates and writes "ab" + "abParts" into chapters/kN.json
"""
import json, os, re, sys

I = {  # standard instructions: (German, English, Dari)
    "choose": ("Was passt? Wählen Sie.", "Choose the right option.", "گزینهٔ درست را انتخاب کنید."),
    "fill": ("Ergänzen Sie.", "Fill in the gaps.", "جاهای خالی را پر کنید."),
    "fill_bank": ("Ergänzen Sie die Wörter aus dem Kasten.", "Fill in the words from the box.", "کلمه‌های داخل جعبه را در جاهای خالی بنویسید."),
    "letters": ("Ergänzen Sie die Buchstaben.", "Fill in the missing letters.", "حرف‌های جاافتاده را بنویسید."),
    "endings": ("Ergänzen Sie die Endungen.", "Fill in the verb endings.", "آخر فعل‌ها را بنویسید."),
    "match": ("Was passt zusammen? Ordnen Sie zu.", "Match the parts.", "قسمت‌ها را با هم وصل کنید."),
    "sort": ("Sortieren Sie die Wörter.", "Put the words in the right order.", "کلمه‌ها را به ترتیب درست بچینید."),
    "repeat": ("Hören und wiederholen Sie.", "Listen and repeat.", "گوش کنید و تکرار کنید."),
    "listen_choose": ("Hören Sie und wählen Sie.", "Listen and choose.", "گوش کنید و گزینهٔ درست را انتخاب کنید."),
    "listen_fill": ("Hören Sie und ergänzen Sie.", "Listen and fill in the gaps.", "گوش کنید و جاهای خالی را پر کنید."),
}

SECS = {"Wortschatz", "Grammatik", "Lesen", "Hören", "Schreiben", "Sprechen", "Wortbildung"}
TYPES = {"gap", "choice", "match", "order", "build", "write", "repeat", "dict"}
VOICES = {"T", "C", "I", "J"}


def slug(ub):
    return "ab-" + re.sub(r"[^A-Za-z0-9]", "", ub.replace("Starten wir!", "SW"))


def X(ub, t, sec, tag, typ, hef, rule, ruleFa, **kw):
    h, en, fa = hef
    e = {"id": slug(ub), "ub": ub, "sec": sec, "tag": tag, "t": t, "h": h, "en": en, "fa": fa, "rule": rule, "ruleFa": ruleFa, "type": typ}
    e.update(kw)
    return e


def part_of(ub, parts):
    for p, _ in parts:
        if ub == p or ub.startswith(p + " "):
            return p
    return None


def check(AB, parts):
    src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "validate.py"), encoding="utf-8").read()
    TAGS = set(re.search(r'TAGS = set\("([^"]+)"', src).group(1).split())
    errs, ids = [], set()
    E = errs.append
    for e in AB:
        i = e["id"]
        if i in ids: E(f"dup id {i}")
        ids.add(i)
        if not part_of(e["ub"], parts): E(f"{i}: ub {e['ub']!r} matches no part")
        if e["sec"] not in SECS: E(f"{i}: bad sec {e['sec']}")
        if e["tag"] not in TAGS: E(f"{i}: bad tag {e['tag']}")
        ty = e["type"]
        if ty not in TYPES: E(f"{i}: bad type {ty}"); continue
        for k in ("t", "h", "en", "fa", "rule", "ruleFa"):
            if not e.get(k): E(f"{i}: empty {k}")
        if re.search(r"[A-Za-zÄÖÜäöüß]\)|\([A-Za-zÄÖÜäöüß]", e["fa"] + e["ruleFa"]): E(f"{i}: German inside parentheses in Dari")
        if ty == "gap":
            n = len(re.findall(r"\{[^}]+\}", e["text"]))
            if n < 3: E(f"{i}: gap needs >=3 gaps")
            if re.search(r"\[[^\]]*\*", e["text"]): E(f"{i}: gap text has choice syntax")
        if ty == "choice":
            gs = re.findall(r"\[([^\]]+)\]", e["text"])
            if len(gs) < 3: E(f"{i}: choice needs >=3 groups")
            for g in gs:
                o = g.split("|")
                if len(o) < 2 or sum(x.endswith("*") for x in o) < 1: E(f"{i}: bad group [{g}]")
        if ty == "match":
            p = e["pairs"]
            if len(p) < 4 or any(len(x) != 2 for x in p): E(f"{i}: match pairs bad")
            r = [x[1] for x in p] + e.get("extra", [])
            if len(set(r)) != len(r): E(f"{i}: match rights not unique")
        if ty == "order" and len(e["items"]) < 3: E(f"{i}: order needs >=3 items")
        if ty == "build":
            if len(e["items"]) < 3: E(f"{i}: build needs >=3 items")
            for it in e["items"]:
                if len(it) != 2 or re.search(r"[,.!?]", it[1]): E(f"{i}: build answer punctuation {it}")
        if ty == "write":
            for k in ("model", "min", "max", "checks"):
                if k not in e: E(f"{i}: write missing {k}")
            for lab, rx in e.get("checks", []):
                if not re.search(rx, e["model"], re.I): E(f"{i}: model fails check {lab!r}")
        if ty in ("repeat", "dict") and len(e["items"]) < 3: E(f"{i}: {ty} needs >=3 items")
        for v, txt in e.get("say", []):
            if v not in VOICES or not txt.strip(): E(f"{i}: bad say line")
    return errs


def write_chapter(n, AB, parts):
    errs = check(AB, parts)
    if errs:
        print("\n".join(errs)); sys.exit(1)
    here = os.path.dirname(os.path.abspath(sys.modules["__main__"].__file__))
    path = os.path.join(here, "..", "chapters", f"k{n}.json")
    d = json.load(open(path, encoding="utf-8"))
    d["abParts"] = parts
    d["ab"] = AB
    with open(path, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
        f.write("\n")
    secs = {}
    for e in AB: secs[part_of(e["ub"], parts)] = secs.get(part_of(e["ub"], parts), 0) + 1
    print(f"k{n}.json: {len(AB)} AB exercises", secs)

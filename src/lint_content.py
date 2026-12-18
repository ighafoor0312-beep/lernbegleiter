#!/usr/bin/env python3
"""Content quality checker for every book (run: python3 src/lint_content.py [book ...] [--warn]).

validate.py checks that the chapter files have the right *structure*.
This script looks for *quality* problems a learner would notice:
  ERRORS (fail CI)   wrong answer keys, duplicate options, audio out of sync with the text,
                     broken noun entries, missing translations, typography errors
  WARNINGS (--warn)  things a human should look at: the same word with two articles or plurals,
                     example sentences that do not use the word, gap answers visible in the text
"""
import glob, json, os, re, sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARABIC = re.compile(r"[\u0600-\u06FF]")
LATIN = re.compile(r"[A-Za-z]")
PLURAL = re.compile(r"^(-|–|-?¨?-?(e|er|n|en|s|nen|se)?|¨|-¨|-¨e|-¨er|Sg\.?|Pl\.?|nur Sg\.?|nur Pl\.?|\(Sg\.\)|\(Pl\.\)|kein Pl\.?|ohne Pl\.?|.*\b(Pl|Sg)\b.*|die [A-ZÄÖÜ]\S*.*|[a-zäöüß-]+)$")
ARTS = ("der ", "die ", "das ")
CONJ = {"der", "die", "das", "den", "dem", "ein", "eine", "einen", "er", "sie", "es", "ich", "du", "wir", "ihr", "denn", "weil", "dass", "wenn", "ob", "und", "aber", "oder", "sondern", "als", "bis", "damit", "obwohl", "nachdem", "bevor", "während", "um", "deshalb", "trotzdem", "dann", "sonst", "zu"}
PRON = {"meisten", "beiden", "anderen", "wenigsten", "eine", "einen", "einer", "eines"}


def typo(s):
    """Typography problems in German text."""
    out = []
    if re.search(r"\s[,.!?;](\s|$)", s) or re.search(r"\s:(?!\s)", s): out.append("space before punctuation")
    if "  " in s: out.append("double space")
    if s != s.strip(): out.append("leading/trailing space")
    if s.count("„") != s.count("“"): out.append("unbalanced „…“ quotes")
    if re.search(r"[,.!?;:][A-ZÄÖÜa-zäöüß]", re.sub(r"\b(z\.B\.|d\.h\.|u\.a\.|usw\.|ca\.|Nr\.|Str\.|Dr\.|Fr\.|Hr\.|bzw\.|etc\.|S\.|Pl\.|Sg\.|Abs\.|evtl\.|inkl\.|\d+[.,]\d+|\w+@\w+\.\w+|www\.\S+|\S+\.(de|com|at|ch|org)\S*)", "", s)):
        out.append("no space after punctuation")
    return out


def opts_of(group):
    return [o.strip() for o in group.split("|")]


def check_book(bid, warn):
    E, W = [], []
    bdir = f"{ROOT}/src/books/{bid}"
    ix_path = f"{bdir}/build/audio-index.json"
    ix = json.load(open(ix_path)) if os.path.exists(ix_path) else {}
    nouns = defaultdict(set)   # "Haus" -> {("das","¨er",n)}
    for path in sorted(glob.glob(f"{bdir}/chapters/k*.json"), key=lambda p: int(re.findall(r"\d+", os.path.basename(p))[0])):
        d = json.load(open(path, encoding="utf-8"))
        n = d["n"]
        at = lambda what: f"{bid} L{n} {what}"

        # ---------- vocabulary ----------
        for i, v in enumerate(d["vocab"]):
            cat, w, form, en, fa, ex, exen, exfa = v
            where = at(f"vocab “{w}”")
            if w.startswith(ARTS):
                head = w.split(" ", 1)[1]
                if head.split(" ")[0] not in PRON and not any(t[:1].isupper() or t[:1].isdigit() or re.match(r"^[a-z][A-Z]", t) for t in head.split(" ")): E.append(f"{where}: noun after the article must start with a capital letter")
                if not PLURAL.match(form.strip()) and not re.match(r"^(die )?[A-ZÄÖÜ][\wäöüß-]*( ?/ ?[\w¨-]+)*$|.*,", form.strip()): W.append(f"{where}: unusual plural notation “{form}”")
                nouns[re.sub(r"\s*\(.*\)$", "", head).split(",")[0].strip()].add((w.split(" ")[0], form.strip(), n))
            if not LATIN.search(en): E.append(f"{where}: English translation has no Latin letters: “{en}”")
            if not ARABIC.search(fa): E.append(f"{where}: Dari translation is not in Persian script: “{fa}”")
            if not ARABIC.search(exfa): E.append(f"{where}: Dari example translation missing or not in Persian script")
            if ARABIC.search(en) or ARABIC.search(exen): E.append(f"{where}: Persian script in an English field")
            if ex and ex[-1] not in ".!?…“\"" and not re.search(r",\s*[A-ZÄÖÜ][\wäöüß]+( [A-ZÄÖÜ][\wäöüß]+)?$", ex): E.append(f"{where}: example sentence has no final punctuation: “{ex}”")
            for t in typo(ex): E.append(f"{where}: example: {t}")
            # does the example use the word? (first 4 letters of the main word, umlaut-insensitive)
            core = re.sub(r"^(der|die|das|sich) ", "", w).split(" ")[0].split("/")[0].strip("(),.!?…")
            un = lambda s: s.lower().replace("ä", "a").replace("ö", "o").replace("ü", "u").replace("ß", "ss")
            if w.startswith(ARTS) and len(core) >= 4 and un(core[:4]) not in un(ex) and un(core[-4:]) not in un(ex):
                W.append(f"{where}: example sentence may not use the word: “{ex}”")

        # ---------- grammar ----------
        for g in d["grammar"]:
            for x in g["examples"]:
                for t in typo(x[0].replace("*", "")): E.append(at(f"grammar “{g['title']}” example “{x[0]}”: {t}"))

        # ---------- exercises (Lern-Übungen + Arbeitsbuch) ----------
        for e in d["exercises"] + d.get("ab", []):
            where = at(f"exercise {e['id']} ({e.get('t', '')})")
            ty = e["type"]
            if ty == "choice":
                for line in e["text"].split("\n"):
                    for gr in re.findall(r"\[([^\]]+)\]", line):
                        os_ = opts_of(gr)
                        clean = [o.rstrip("*") for o in os_]
                        stars = [o for o in os_ if o.endswith("*")]
                        if not stars: E.append(f"{where}: choice [{gr}] has no correct option")
                        if len(set(clean)) != len(clean): E.append(f"{where}: choice [{gr}] repeats an option")
                        low = [c.lower() for c in clean]
                        if len(set(low)) != len(low) and len(set(clean)) == len(clean) and not any("-" in c for c in clean): W.append(f"{where}: choice [{gr}] has options that differ only in capital letters")
                        if any(not c for c in clean): E.append(f"{where}: choice [{gr}] has an empty option")
            elif ty == "gap":
                for line in e["text"].split("\n"):
                    for a in re.findall(r"\{([^}]+)\}", line):
                        alts = [x.strip() for x in a.split("/")]
                        if any(not x for x in alts): E.append(f"{where}: gap {{{a}}} has an empty alternative")
                        if len(set(alts)) != len(alts): E.append(f"{where}: gap {{{a}}} repeats an alternative")
                        vis = re.sub(r"\{[^}]+\}", " ", line)
                        if warn and len(alts[0]) >= 5 and re.search(rf"(?<!\w){re.escape(alts[0])}(?!\w)", vis):
                            W.append(f"{where}: the answer “{alts[0]}” is visible elsewhere in the same line")
                    for t in typo(re.sub(r"\{([^}/]+)[^}]*\}", r"\1", line)): E.append(f"{where}: “{line[:60]}”: {t}")
            elif ty == "match":
                lefts = [p[0] for p in e["pairs"]]
                if len(set(lefts)) != len(lefts): E.append(f"{where}: match has a repeated left side")
                rights = [p[1] for p in e["pairs"]] + e.get("extra", [])
                if len(set(rights)) != len(rights): E.append(f"{where}: match has a repeated right side")
            elif ty == "build":
                for q, a in e["items"]:
                    if "  " in a or a != a.strip(): E.append(f"{where}: build answer “{a}” has extra spaces")
                    if not a[:1].isupper() and not a[:1].isdigit() and a.split(" ")[0] not in CONJ: W.append(f"{where}: build answer “{a}” does not start with a capital letter")
                    if len(a.split()) < 2: E.append(f"{where}: build answer “{a}” has only one tile")
            elif ty == "order":
                if len(set(e["items"])) != len(e["items"]): E.append(f"{where}: order has repeated lines")
            elif ty == "dict":
                for t in e["items"]:
                    if t[-1:] not in ".!?…": W.append(f"{where}: dictation “{t}” has no final punctuation")
                    for p in typo(t): E.append(f"{where}: dictation “{t}”: {p}")
            elif ty == "write":
                for lab, rx in e["checks"]:
                    try:
                        if not re.search(rx, e["model"], re.I): E.append(f"{where}: model answer fails its own check “{lab}”")
                    except re.error as ex:
                        E.append(f"{where}: bad regex for “{lab}”: {ex}")
            for k in ("en", "fa"):
                if k in e and e[k] and k == "fa" and not ARABIC.search(e[k]): E.append(f"{where}: Dari instruction not in Persian script")

        # ---------- listening / reading ----------
        for L in d["listen"]:
            for q in L.get("q", []):
                if len(set(q[1])) != len(q[1]): E.append(at(f"listening “{L['title']}”: question “{q[0]}” repeats an option"))
        for r in d.get("reading", []):
            for t in r["tasks"]:
                for it in t["items"]:
                    if t["kind"] == "mc" and len(set(it[1])) != len(it[1]): E.append(at(f"reading “{r['title']}”: question “{it[0]}” repeats an option"))
        for t in d["dict"]:
            for p in typo(t): E.append(at(f"dictation “{t}”: {p}"))

        # ---------- audio in sync with the text ----------
        if ix:
            want = {"v": len(d["vocab"]), "e": len(d["vocab"]), "g": sum(len(g["examples"]) for g in d["grammar"]),
                    "p": len(d["pron"]["items"]), "d": len(d["dict"]), "r": len(d.get("reading", [])),
                    "q": 2 * len(d["dialog"]["turns"]) if d.get("dialog") else 0}
            if d.get("ab"):
                want["a"] = sum(len(e.get("say", [])) + (len(e["items"]) if e["type"] in ("repeat", "dict") else 0) for e in d["ab"])
            for k, cnt in want.items():
                got = ix.get(f"k{n}-{k}")
                if cnt and not isinstance(got, list): E.append(at(f"audio k{n}-{k} is missing from the audio index (run build_audio.py)"))
                elif isinstance(got, list) and len(got) != cnt: E.append(at(f"audio k{n}-{k} has {len(got)} clips but the text needs {cnt}: audio and text are out of sync (run build_audio.py)"))

    # ---------- across the whole book ----------
    for head, forms in nouns.items():
        arts = {f[0] for f in forms}
        same_lesson = len({f[2] for f in forms}) == 1 and head.endswith(("e", "en"))  # der/die Angestellte
        if len(arts) > 1 and not same_lesson and head not in {"See", "Band", "Leiter", "Teil", "Moment", "Steuer", "Kiefer", "Schild", "Gehalt", "Messer", "Bank", "Single", "Erbe", "Tor", "Golf", "Hut", "Mark", "Pony", "Weise"}:
            W.append(f"{bid}: “{head}” has different articles in different lessons: " + ", ".join(sorted(f"L{f[2]} {f[0]}" for f in forms)))
        if len({f[1] for f in forms}) > 1 and len(arts) == 1:
            W.append(f"{bid}: “{head}” has different plural notes in different lessons: " + ", ".join(sorted(f"L{f[2]} {f[1]}" for f in forms)))
    return E, W


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    warn = "--warn" in sys.argv
    books = args or sorted(os.path.basename(p.rstrip("/")) for p in glob.glob(f"{ROOT}/src/books/*/"))
    total_e = 0
    for b in books:
        E, W = check_book(b, warn)
        total_e += len(E)
        print(f"{'✓' if not E else '✗'} {b}: {len(E)} error(s), {len(W)} warning(s)")
        for x in E: print("   ERROR  ", x)
        if warn:
            for x in W: print("   warning", x)
    if total_e:
        print(f"\n{total_e} error(s). Fix them in src/books/<book>/ (chapters/*.json or ab/k*.py), then rebuild.")
    sys.exit(1 if total_e else 0)


if __name__ == "__main__":
    main()

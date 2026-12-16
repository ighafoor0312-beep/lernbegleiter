# Starten wir! — how this app differs from the Netzwerk B1 original

The engine, `SCHEMA.md`, `SCHEMA2.md` and `DARI.md` come from the Netzwerk neu B1 app. Follow them, with these changes.

## Books and level
- Book: **Starten wir! A1** (Hueber), Kursbuch (KB) + Arbeitsbuch (AB). Units are called **Lektion** (12 Lektionen).
- Everything you write must be correct, natural **A1** German. A1 = very short simple sentences, present tense, basic vocabulary (Perfekt only from the lesson where the book introduces it). A2 = simple main clauses + weil/dass/wenn/ob, Perfekt, Präteritum of sein/haben/modals, etc. Never use grammar that the book has not yet introduced by that lesson unless it is a fixed phrase. Check the KB contents page ("Grammatik" column) to see what is introduced when.
- Translations: English + Afghan **Dari** (follow DARI.md strictly).

## Field meanings (same keys as SCHEMA.md)
- `kb`: [first, last] KB **book** page numbers of the Lektion (incl. "Xtra Lesen").
- `ub`: [first, last] **Arbeitsbuch** book pages of the Lektion (key name kept from the engine). In exercises, `"ub"` = the matching **Arbeitsbuch exercise number**, e.g. `"4a"`, `"B 6b"`, `"LWS"` (Lernwortschatz). Starten wir AB numbers exercises per section (Starten wir!, A, B, C, D) – write them as `"A 3b"`, `"C 2"`, `"Starten wir! 1"`.
- `lws`: NEW, [first, last] AB book pages of the Lernwortschatz.
- `gx`: NEW, KB book page of the "Grammatik Xpress" page of the Lektion.
- `topics`: from the KB contents page (Grammatik / Wortschatz / Kommunikation lines) and the section titles A–D.
- `cando`: Starten wir has no "Das kann ich" page. Make 6–10 German can-do statements from the KB contents page ("Handlungsaufgaben" + "Kommunikation" of each section), with KB refs like `"A 3–5"` and AB refs like `"A 1–4"`.
- `exam`: put `"exam":"A1"` on exam-style tasks (Goethe-Zertifikat A1 / telc A1 style: short texts with richtig/falsch, ads matching, a/b/c questions).
- `vocab`: EVERY entry of the AB Lernwortschatz page(s), in order, nothing skipped (A1/A2 pages often have 50–120 entries). The categories (`cats`) are the bold/coloured subheadings on those pages. Nouns with article and plural exactly as printed ("die Mütze, -n" → word "die Mütze", forms "-n"); "(Pl.)", "(Sg.)" as printed. Verbs: irregular forms as printed ("tragen, er trägt, hat getragen" → word "tragen", forms "trägt, hat getragen").
- Sizes for this level: example sentences 4–10 words (A1) / 5–12 words (A2). Reading texts: A1 70–130 words, A2 100–180 words. Listening: A1 60–110 words, A2 80–140 words. Writing: A1 min 30 max 50 (model 35–50 words, e.g. a short message/form/postcard), A2 min 40 max 70 (model 50–70 words, e-mail/message). Speaking models: A1 25–45 words, A2 40–60 words. Dictation sentences: A1 5–9 words, A2 6–11 words.
- Grammar tags: you may also use `praesens, negation, imperativ, possessiv, kasus, fragen, zahlen, trennbar` (in addition to the SCHEMA tags).
- `pron`: base it on the AB "Aussprache" boxes of this Lektion.

## Sources (in `src/material/`)
- `pages.json` – page ranges per Lektion and PDF offsets.
- `kb/pNNN.txt` – OCR text of each KB **PDF** page (A2: PDF page = book page; A1: PDF page = book page + 1). OCR has errors – read the images when unsure.
- `img/kb-LNN-SNNN.jpg` – KB page images (S = book page). `img/ab-LNN-SNNN.jpg` – AB page images (S = book page).
- `lws/LNN-SNNN.txt` – OCR of the AB Lernwortschatz pages (300 dpi). Always check against the matching `img/ab-…` image (umlauts, ß, plurals, the order of entries).

Do NOT copy book exercises, texts or dialogues; vocabulary lists, topic names, grammar topics and short standard phrases are fine.

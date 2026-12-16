# Chapter content schema (one file per chapter: `src/chapters/kN.json`)

All text is UTF-8. German must be correct B1-level standard German (Germany). The `fa` fields hold **Dari** (Afghan Persian, Kabul standard) in Persian script — follow src/DARI.md.
Write ORIGINAL texts (example sentences, exercises, dialogues, model texts). Do NOT copy the book's exercise texts, reading texts or dialogues; vocabulary lists, topic names, grammar topics and short standard phrases (Redemittel) are fine.

```jsonc
{
  "n": 2,                                   // chapter number
  "title": "Das ist ja praktisch!",         // German chapter title exactly as in the book
  "titleEn": "That's handy!", "titleFa": "…",
  "kb": [18, 27],                           // Kursbuch book pages (first, last incl. "Kurz und klar")
  "ub": [18, 29],                           // Übungsbuch book pages (first, last incl. Lernwortschatz)
  "topics": ["Wortschatz …", "…"],          // short list from the KB contents page: Wortschatz/Grammatik/Aussprache/Strategie/Landeskunde lines
  "cando": [["Ich kann … (German can-do statement)", "KB refs e.g. 4a–b", "ÜB refs e.g. 4b–c"]],  // from the ÜB "Das kann ich nach Kapitel N" page, ALL rows

  "cats": [["form","Urlaubsformen","Types of holiday","انواع تعطیلات"]],   // = the blue subheadings of the ÜB Lernwortschatz pages (id = short ascii slug, unique)
  "vocab": [
    // EVERY entry of the two ÜB Lernwortschatz pages, in order, nothing skipped. ~90–140 entries.
    // [catId, word, forms, english, dari, example_de, example_en, example_fa]
    // word: nouns WITH article ("der Pilz"); plural-only nouns "die Eltern (Pl.)"; verbs as infinitive; phrases as in the book without the italic usage note.
    // forms: nouns -> plural exactly as book ("-e", "¨-er", "-", "-n", "-s", "Sg.");  irregular/separable/reflexive verbs -> "fährt, ist gefahren" style; else "".
    // example_de: ORIGINAL short natural sentence (6–14 words) using the word, related to the chapter topic.
    ["natur","der Pilz","-e","mushroom","قارچ","Im Herbst sammeln wir im Wald Pilze.","In autumn we gather mushrooms in the forest.","پاییز در جنگل قارچ جمع می‌کنیم."]
  ],
  "families": [ {"c":"die Reise","w":["reisen","der/die Reisende","das Reiseziel","die Reiseplanung","das Reisebüro"]} ],   // 4–6 word families / topic clusters, 4–7 words each, with articles

  "grammar": [   // 2–4 items = the grammar topics of the chapter (KB contents line "Grammatik" + the "Kurz und klar" page)
    {"id":"g1","tag":"modal",                       // tag from TAGS below
     "title":"Modalverben im Präteritum",
     "en":"2–4 clear sentences explaining form + use.",
     "fa":"Same explanation in Dari, with a comparison to Dari where useful.",
     "table":{"head":["","können","müssen"],"rows":[["ich","konnte","musste"]]},   // optional; omit if not useful
     "examples":[["Wir *wollten* ans Meer fahren.","We wanted to go to the sea.","می‌خواستیم به کنار دریا برویم."]],  // 3–5; wrap the conjugated (finite) verb in *asterisks*; also mark a 2nd verb part (infinitive/participle/prefix at the end) with *…* 
     "tip":"one memory trick in English","tipFa":"same in Dari"}
  ],
  "redemittel": [ {"t":"Gründe nennen","items":["Ich …, weil …","…"]} ],   // 3–5 groups of useful phrases from "Kurz und klar" (short phrases only)

  "exercises": [  // 12–14 ORIGINAL interactive exercises covering vocab (≥4), every grammar topic (≥1 each, ideally 2), reading (≥1 exam-style), communication (≥2)
    {"id":"e1",                 // unique within chapter e1…e14
     "ub":"3a",                 // the ÜB exercise number(s) this practises (look at the workbook pages) e.g. "4b", "8c · 8e", "WB" (Wortbildung), "S. 29" (Lernwortschatz page)
     "sec":"Wortschatz",        // one of: Wortschatz, Grammatik, Lesen, Hören, Schreiben, Sprechen, Wortbildung
     "tag":"wortschatz",        // from TAGS
     "exam":"B1",               // ONLY on exam-style tasks (headline matching, ad matching, true/false etc.)
     "t":"short German title","h":"German instruction (Sie-form)","en":"English instruction","fa":"Dari instruction",
     "rule":"1–2 sentence English explanation of the rule/answer logic shown in the mistake notebook","ruleFa":"Dari version",
     "type":"gap|choice|match|order|build",
     // gap:    "text" with {answer} placeholders; alternatives {Antwort1/Antwort2}. Optional "bank":true shows the answers as a word box. Optional "lines":true -> "\n"-separated items. Put the cue in parentheses after the line, e.g. "(können)".
     // choice: "text" with [opt1*|opt2|opt3] inline groups; mark correct option(s) with a trailing *. Optional "lines":true.
     // match:  "pairs":[[left,right],…] 5–8 pairs; optional "extra":[distractor rights]; "long":true for reading texts (left = 2–4 sentence text, right = headline)
     // order:  "items":[ … in the CORRECT order … ] 5–8 items (dialogue lines or story steps)
     // build:  "items":[[prompt, "Correct sentence words separated by single spaces no punctuation"],…] 4–6 items; words become tiles; only ONE accepted order so make the prompt unambiguous (give connector in parentheses, start word implied by capital letter)
     "text":"…"}
  ],

  "listen": [ // 2–3 ORIGINAL listening tracks on the chapter topic (dialogue, announcement, voicemail, radio interview/survey, short talk)
    {"id":"L1","title":"Im Reparaturcafé","sub":"Dialogue · …",
     "lines":[["T","…"],["C","…"]],       // voices: T = German female, C = German male, I = Austrian female, J = Austrian male ; 6–12 lines, ~80–160 words total
     "q":[["Frage?",["A","B","C"],1]]}   // 3–5 MC questions, last number = index of correct option
    // ONE track per chapter may instead be exam-style statements: "statements":["a…","b…",… 6], "key":[i0,i1,i2] (one speaker per line, 3 lines)
  ],
  "pron": {"title":"Aussprache: Wortakzent","en":"…","fa":"…","opts":["1. Silbe","2. Silbe","3. Silbe"],
           "items":[["Reparatur","3. Silbe"]]},   // 10–12 items based on the chapter's Aussprache topic; must be something a TTS voice renders reliably (sounds, vowel length, word stress, s/ß…); items are words or short phrases
  "dict": ["6 short dictation sentences (8–14 words) using chapter vocab and grammar"],
  "writing": {"task":"German writing task (like the ÜB/KB writing tasks, B1 exam style: e-mail, forum post, story)","en":"…","fa":"…",
              "min":60,"max":100,"model":"ORIGINAL model text, 70–100 words",
              "checks":[["label in English","regex (JavaScript, case-insensitive) that detects the feature"]]},   // 4–6 checks e.g. ["A reason with weil","\\bweil\\b"]
  "speaking": [ {"task":"German speaking task","en":"…","fa":"…","redemittel":["…"],"model":"ORIGINAL model answer 50–80 words"} ],  // 2 tasks
  "contrast": [ {"de":"German sentence","en":"English","fa":"Dari","note":"English note on word order / structure difference","noteFa":"Dari note"} ]   // 2 items: compare German vs Dari structure for this chapter's grammar
}
```

TAGS (use exactly): wortschatz, artikel, lesen, hoeren, schreiben, sprechen, verbpos, konnektor, modal, praeteritum, perfekt, plusquamperfekt, zu-inf, wortbildung, relativ, konjunktiv2, passiv, adjektiv, praeposition, pronomen, futur, n-dekl, komparativ, partizip, reflexiv, temporal, final, kausal, indirekt, other

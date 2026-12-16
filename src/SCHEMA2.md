# Add-on content per chapter: `reading` and `dialog` (added to src/chapters/kN.json)

Same quality rules as SCHEMA.md: ORIGINAL German texts (never copied from the books), correct natural B1 German on the chapter's topic, using the chapter's vocabulary and grammar. Translations: English + Afghan **Dari** (follow src/DARI.md: Dari words, no German inside parentheses in Dari text, «» quotes, Dari comma ،).

```jsonc
"reading": [   // exactly 2 texts per chapter, different text types
  {"id":"R1",
   "type":"Artikel",            // one of: Artikel, Anzeige, E-Mail, Forum, Blog, Brief, Infotext
   "title":"German title",
   "text":"ORIGINAL German text, 140–230 words. Paragraphs separated by \n\n. For Anzeige: 3–4 short ads separated by \n\n.",
   "gloss":[["Wort as it appears in the text","English","Dari"]],   // 6–10 harder words in the text (exact form as in text)
   "tasks":[
     {"kind":"tf","items":[["German statement about the text", true]]},           // 4–5 richtig/falsch items
     {"kind":"mc","items":[["German question?",["A","B","C"],1]]},              // 2–3 items, last number = correct index
     {"kind":"find","items":[["German question asking for one detail (number, place, time, name)?","answer/alternative"]]}  // 2 items, short answers, alternatives with /
   ]}
],
"dialog": {    // ONE guided role-play per chapter on a real-life chapter situation
  "title":"Im Reisebüro","scene":"German 1–2 sentence situation","sceneEn":"English","sceneFa":"Dari",
  "turns":[    // 4–6 turns. Partner speaks, learner replies.
    {"p":"Partner's German line","voice":"T",           // T/C = German female/male, I/J = Austrian female/male
     "task":"English: what the learner should say (e.g. Say when you want to travel and for how long.)",
     "taskFa":"Dari version",
     "model":"Model reply in German (1–2 sentences)",
     "need":[["English label of a required element","JavaScript regex, case-insensitive, that a correct reply must match"]]}  // 1–3 checks, lenient: accept common variants; the model reply MUST match every regex
  ]
}
```

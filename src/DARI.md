# Converting the Persian (Iranian Farsi) texts to Dari (Afghanistan)

The learner speaks **Dari** (Afghan Persian, Kabul standard). Every Persian-script text in the app must read as natural, simple Dari, not Iranian Farsi.

## Vocabulary: use the Dari word
Examples (Iran → Dari): ماشین/خودرو → موتر · اتوبوس → بس · قطار → ریل/قطار (prefer «ریل» in everyday words, «قطار» acceptable) · بلیت/بلیط → تکت · هتل → هوتل · بیمارستان → شفاخانه · دکتر/پزشک → داکتر · دانشگاه → پوهنتون · دانشجو → محصل · مدرسه → مکتب · دانش‌آموز → شاگرد · مغازه/فروشگاه → دکان · خرید کردن → سودا کردن/خریداری کردن · اجاره → کرایه · حقوق (salary) → معاش · مرخصی/تعطیلات → رخصتی · راننده → دریور · رانندگی → دریوری · خیابان → سرک · پیاده‌رو → پیاده‌رو · دوچرخه → بایسکل · کامپیوتر → کمپیوتر · تلفن → تیلفون · گوشی/موبایل → موبایل · بنزین → تیل · کارخانه → فابریکه · پلیس → پولیس · سیب‌زمینی → کچالو · گوجه‌فرنگی → بادنجان رومی · تخم‌مرغ → تخم · آشپزخانه → آشپزخانه · حمام/دستشویی → تشناب · یخچال → یخچال · اتاق → اتاق · مبل → چوکی/کوچ · صندلی → چوکی · ساعت → ساعت · کفش → بوت · جوراب → جراب · پیراهن → پیراهن · لباس → کالا · قشنگ → مقبول · خیلی → بسیار/زیاد · الان → حالا · بله → بلی · راهنما → رهنما · اداره → اداره/دفتر · کارمند → کارمند · آژانس مسافرتی → دفتر سیاحتی/شرکت سیاحتی · گردشگر/توریست → سیاح · گردش → سیل/گشت · پارک → پارک · محله → ناحیه/گذر · آپارتمان → آپارتمان · سطل زباله → سطل کثافات · ساندویچ → ساندویچ · نوشابه → نوشابه · امتحان/آزمون → امتحان · نمره → نمره · زبان‌آموز → زبان‌آموز.
Use common Dari phrasing: «چطور هستی؟»، «تشکر» (instead of «مرسی/ممنون»), «خوب است»، «مه/تو» only in informal dialogue — but in explanations and translations use standard written Dari (من، تو، او).

## Writing / layout rules (important — the app shows this right-to-left)
- Keep German words inside Dari sentences to a minimum. If a German word is needed, write it alone (e.g. «weil») — never long German lists separated by Dari commas inside parentheses.
- Do NOT put German words inside parentheses in Dari text; write them after a colon instead: «فعل‌های وجهی: können، müssen».
- Use the Dari comma «،» and quotation marks «…».
- Short clear sentences. No mixing of Latin punctuation like "(" ")" around German.
- Numbers may stay as normal digits.
- Keep any *asterisks* that mark words in sentences (they are highlights) — keep them around the matching Dari word.

## What to change
Only Persian-script values. Never change German or English text, ids, answers, audio-relevant German, or JSON structure. After editing, the file must still pass `python3 /data/Deutsch/B1/Netzwerk-B1/src/validate.py <file>`.

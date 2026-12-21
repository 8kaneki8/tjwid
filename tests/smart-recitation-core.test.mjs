// اختبارات نواة التسميع الذكي على بيانات القرآن الكاملة.
// التشغيل: node tests/smart-recitation-core.test.mjs   (يخرج غير صفر عند الفشل)
//        أو: node --test tests/smart-recitation-core.test.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert";

// النواة سكربت كلاسيكي (global + module.exports)؛ الاستيراد يفعّل الـ global.
await import("../recitation-core.js");
const core = globalThis.TajweedRecitationCore;
assert.ok(core, "TajweedRecitationCore global missing");

const quranText = readFileSync(new URL("../data/quran-simple.txt", import.meta.url), "utf8");
const verses = core.parseQuranText(quranText);
const t0 = Date.now();
const index = core.buildIndex(verses);
const buildMs = Date.now() - t0;

function verseWords(surah, ayah, { stripBismillah = false } = {}) {
  const info = index.verseInfo(surah, ayah);
  assert.ok(info, `verse ${surah}:${ayah} missing`);
  let words = core.tokenize(info.text);
  if (stripBismillah && surah !== 1 &&
      words.slice(0, 4).map(core.normalizeWord).join(" ") === "بسم الله الرحمن الرحيم") {
    words = words.slice(4);
  }
  return words;
}

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${err.message}`);
  }
}

console.log(`index: ${verses.length} verses, ${index.size} words, built in ${buildMs}ms`);

test("normalizeWord: تشكيل/همزات/ألفات/ى/ة/ؤ/ئ/همزة منفردة/ألف عثمانية", () => {
  assert.equal(core.normalizeWord("الرَّحْمَـٰنِ"), "الرحمن");
  assert.equal(core.normalizeWord("هَـٰذَا"), "هذا");
  assert.equal(core.normalizeWord("ذَٰلِكَ"), "ذلك");
  assert.equal(core.normalizeWord("إِيَّاكَ"), "اياك");
  assert.equal(core.normalizeWord("عَلَىٰ"), "علي");
  assert.equal(core.normalizeWord("سُورَة"), "سوره");
  assert.equal(core.normalizeWord("الْمُؤْمِنِينَ"), "المومنين");
  assert.equal(core.normalizeWord("شَيْءٍ"), "شي");
  assert.equal(core.normalizeWord("آمَنُوا"), "امنوا");
  assert.equal(core.normalizeWord("ٱلْحَمْدُ"), "الحمد");
  assert.equal(core.normalizeWord("ۖ"), "");
});

test("tokenize: يحذف علامات الوقف والترقيم ويبقي الصورة الأصلية", () => {
  assert.deepEqual(core.tokenize("قَيِّمًا لِّيُنذِرَ ۚ بَأْسًا، شَدِيدًا"),
    ["قَيِّمًا", "لِّيُنذِرَ", "بَأْسًا", "شَدِيدًا"]);
});

test("wordSimilarity: بدائل صوتية عالية وكلمات مختلفة منخفضة", () => {
  assert.equal(core.wordSimilarity("الصراط", "الصراط"), 1);
  assert.ok(core.wordSimilarity("الصراط", "السراط") >= 0.85, "ص/س");
  assert.ok(core.wordSimilarity("الملك", "الملق") >= 0.85, "ك/ق");
  assert.ok(core.wordSimilarity("الكتاب", "كتاب") >= 0.85, "سقوط ال");
  assert.ok(core.wordSimilarity("الكتاب", "القلم") < 0.6, "كلمة مختلفة");
  assert.ok(core.wordSimilarity("نعبد", "نلعب") < 0.72, "استبدال حقيقي دون عتبة القبول");
});

test("buildIndex: القرآن كاملًا 6236 آية وتسلسل كلمات عالمي", () => {
  assert.equal(verses.length, 6236);
  assert.ok(index.size > 70000, `words=${index.size}`);
  assert.equal(index.verseInfo(1, 1).wordCount, 4);
  assert.ok(index.trigram.size > 10000);
});

test("locate: من بداية آية (الكهف 18:10)", () => {
  const words = verseWords(18, 10).slice(0, 6);
  const [top] = core.locate(index, words);
  assert.deepEqual([top.surah, top.ayah, top.wordIndex], [18, 10, 0]);
  assert.equal(top.decisive, true);
  assert.equal(top.matched, 6);
});

test("locate: من منتصف آية (الكهف 18:10 من الكلمة 5)", () => {
  const words = verseWords(18, 10).slice(5, 12);
  const [top] = index.locate(words);
  assert.deepEqual([top.surah, top.ayah, top.wordIndex], [18, 10, 5]);
  assert.equal(top.decisive, true);
});

test("locate: عبر آيتين متتاليتين (الفاتحة 1:6 -> 1:7)", () => {
  const words = [...verseWords(1, 6).slice(1), ...verseWords(1, 7).slice(0, 4)];
  const [top] = core.locate(index, words);
  assert.deepEqual([top.surah, top.ayah, top.wordIndex], [1, 6, 1]);
  assert.deepEqual([top.endSurah, top.endAyah, top.endWordIndex], [1, 7, 3]);
  assert.equal(top.decisive, true);
});

test("locate: سور مختلفة (الفاتحة، يس، الملك، الإخلاص)", () => {
  let [top] = core.locate(index, verseWords(1, 5));
  assert.deepEqual([top.surah, top.ayah], [1, 5]);
  assert.equal(top.decisive, true);

  [top] = core.locate(index, [...verseWords(36, 2), ...verseWords(36, 3)]);
  assert.deepEqual([top.surah, top.ayah, top.wordIndex], [36, 2, 0]);
  assert.equal(top.decisive, true);

  [top] = core.locate(index, verseWords(67, 1, { stripBismillah: true }).slice(0, 6));
  assert.deepEqual([top.surah, top.ayah, top.wordIndex], [67, 1, 4]); // بعد البسملة المدمجة
  assert.equal(top.decisive, true);

  [top] = core.locate(index, verseWords(112, 1, { stripBismillah: true }));
  assert.deepEqual([top.surah, top.ayah, top.wordIndex], [112, 1, 4]);
  assert.equal(top.decisive, true);
});

test("locate: عبارة متشابهة قصيرة غامضة لا تُحسم (فبأي آلاء ربكما تكذبان)", () => {
  const found = core.locate(index, "فبأي آلاء ربكما تكذبان");
  assert.ok(found.length >= 3, `candidates=${found.length}`);
  assert.equal(found[0].decisive, false);
  assert.equal(found[0].label, "ambiguous");
  assert.ok(found[0].confidence <= 0.55);
  assert.ok(found.every(c => c.surah === 55));
});

test("locate: عبارة من كلمتين لا تُحسم مهما تطابقت", () => {
  const found = core.locate(index, "الرحمن الرحيم");
  assert.ok(found.length >= 2);
  assert.equal(found[0].decisive, false);
  assert.ok(found[0].confidence <= 0.65);
});

test("locate: ترجيح القرب يقدّم الموضع القريب من المتشابهات", () => {
  const [top] = core.locate(index, "فبأي آلاء ربكما تكذبان",
    { near: { surah: 55, ayah: 13, wordIndex: 0 } });
  assert.deepEqual([top.surah, top.ayah], [55, 13]);
});

test("locate: خطأ تعرّف في كلمة واحدة (الملك -> الملق)", () => {
  const words = verseWords(67, 1, { stripBismillah: true }).slice(0, 6);
  words[3] = "الملق";
  const [top] = core.locate(index, words);
  assert.deepEqual([top.surah, top.ayah], [67, 1]);
  assert.equal(top.decisive, true);
});

test("locate: حذف كلمة وإضافة كلمة ودمج كلمتين", () => {
  const base = verseWords(18, 10).slice(0, 8);
  const omitted = base.filter((_, i) => i !== 3);
  let [top] = core.locate(index, omitted);
  assert.deepEqual([top.surah, top.ayah, top.wordIndex], [18, 10, 0]);

  const added = [...base.slice(0, 3), "يعني", ...base.slice(3)];
  [top] = core.locate(index, added);
  assert.deepEqual([top.surah, top.ayah, top.wordIndex], [18, 10, 0]);

  [top] = core.locate(index, ["ياأيها", "الذين", "آمنوا", "لا", "تقولوا"]);
  assert.deepEqual([top.surah, top.ayah], [2, 104]);
});

test("tracker: تتبع صحيح عبر حدود الآيات", () => {
  const tr = core.createTracker(index);
  tr.setPosition(1, 6, 0);
  const st = tr.feed([...verseWords(1, 6), ...verseWords(1, 7).slice(0, 3)],
    { at: 1000 });
  assert.equal(st.stats.correct, 6);
  assert.deepEqual(st.position, { surah: 1, ayah: 7, wordIndex: 3 });
  assert.equal(st.wordStates["1:7:3"], "current");
  assert.equal(st.notes.length, 0);
});

test("tracker: تحديد تلقائي من منتصف آية دون موضع مسبق", () => {
  const tr = core.createTracker(index);
  const st = tr.feed(verseWords(18, 10).slice(5, 12), { at: 1000 });
  assert.equal(st.located, true);
  assert.deepEqual(st.position, { surah: 18, ayah: 10, wordIndex: 12 });
  assert.equal(st.stats.correct, 7);
});

test("tracker: عبارة غامضة لا تثبّت موضعًا ثم تُحسم بما بعدها", () => {
  const tr = core.createTracker(index);
  let st = tr.feed("فبأي آلاء ربكما تكذبان", { at: 1000 });
  assert.equal(st.located, false);
  assert.equal(st.position, null);
  assert.ok(st.candidates.length >= 2);
  st = tr.feed(verseWords(55, 14).slice(0, 4), { at: 2000 });
  assert.equal(st.located, true);
  assert.equal(st.position.surah, 55);
  assert.equal(st.position.ayah, 14);
});

test("tracker: نتائج جزئية لا تثبّت حالات ولا موضعًا", () => {
  const tr = core.createTracker(index);
  tr.setPosition(1, 5, 0);
  let st = tr.feed(verseWords(1, 5), { final: false, at: 1000 });
  assert.equal(st.stats.correct, 0);
  assert.equal(st.spokenWords.length, 0);
  assert.equal(st.notes.length, 0);
  assert.deepEqual(st.position, { surah: 1, ayah: 5, wordIndex: 0 });

  const tr2 = core.createTracker(index);
  st = tr2.feed(verseWords(18, 10).slice(0, 7), { final: false, at: 1000 });
  assert.equal(st.located, false);
  assert.equal(st.spokenWords.length, 0);
});

test("tracker: تكرار كلمة صحيحة لا يفسد التقدم", () => {
  const tr = core.createTracker(index);
  tr.setPosition(1, 5, 0);
  const st = tr.feed(["إياك", "إياك", "نعبد", "وإياك", "نستعين"], { at: 1000 });
  assert.equal(st.stats.correct, 4);
  assert.equal(st.stats.repeated, 1);
  assert.equal(st.notes[0].type, "repeated");
  assert.deepEqual(st.position, { surah: 1, ayah: 6, wordIndex: 0 });
});

test("tracker: كلمة زائدة = added ولا تقفز بالموضع", () => {
  const tr = core.createTracker(index);
  tr.setPosition(1, 5, 0);
  const st = tr.feed(["إياك", "يعني", "نعبد", "وإياك", "نستعين"], { at: 1000 });
  assert.equal(st.stats.added, 1);
  assert.equal(st.stats.correct, 4);
  assert.equal(st.notes.find(n => n.type === "added").heard, "يعني");
  assert.deepEqual(st.position, { surah: 1, ayah: 6, wordIndex: 0 });
});

test("tracker: استبدال كلمة = substituted وحالة review", () => {
  const tr = core.createTracker(index);
  tr.setPosition(1, 5, 0);
  const st = tr.feed(["إياك", "نلعب", "وإياك", "نستعين"], { at: 1000 });
  assert.equal(st.stats.substituted, 1);
  assert.equal(st.wordStates["1:5:1"], "review");
  const note = st.notes.find(n => n.type === "substituted");
  assert.equal(note.heard, "نلعب");
  assert.equal(core.normalizeWord(note.expected), "نعبد");
  assert.deepEqual(st.position, { surah: 1, ayah: 6, wordIndex: 0 });
});

test("tracker: غياب كلمة واحدة بين مؤكدتين = مرجحة بالذكاء لا إنذار حذف", () => {
  // غامض بين إسقاط تعرّف وحذف قارئ؛ منع الخطأ الكاذب أولوية محمد.
  // تخطي آية/كلمات متعددة يبقى omitted/skipped-ayah (اختبار لاحق).
  const tr = core.createTracker(index);
  tr.setPosition(1, 5, 0);
  const st = tr.feed(["إياك", "وإياك", "نستعين"], { at: 1000 });
  assert.equal(st.wordStates["1:5:1"], "likely");
  assert.equal(st.stats.omitted, 0);
  assert.equal(st.stats.correct, 3);
  assert.ok(!st.notes.some(n => n.type === "omitted"));
});

test("tracker: تخطي آية كاملة = skipped-ayah", () => {
  const tr = core.createTracker(index);
  tr.setPosition(112, 2, 0);
  const st = tr.feed(verseWords(112, 3), { at: 1000 });
  assert.ok(st.notes.some(n => n.type === "skipped-ayah" && n.ayah === 2));
  assert.equal(st.stats.omitted, verseWords(112, 2).length);
  assert.equal(st.position.ayah, 4);
});

test("tracker: تكرار مقطع سابق = repeated-segment ثم متابعة", () => {
  const tr = core.createTracker(index);
  tr.setPosition(18, 10, 5);
  const seg = verseWords(18, 10).slice(5, 8);       // فقالوا ربنا آتنا
  const next = verseWords(18, 10).slice(8, 11);     // من لدنك رحمة
  const st = tr.feed([...seg, ...seg, ...next], { at: 1000 });
  assert.ok(st.notes.some(n => n.type === "repeated-segment"));
  assert.equal(st.stats.repeated, 3);
  assert.deepEqual(st.position, { surah: 18, ayah: 10, wordIndex: 11 });
});

test("tracker: توقف طويل ملاحظة لا خطأ، والكلمة بعده صحيحة", () => {
  const tr = core.createTracker(index);
  tr.setPosition(1, 5, 0);
  tr.feed(["إياك"], { at: 1000 });
  const st = tr.feed(["نعبد"], { at: 1000 + 20000 });
  assert.equal(st.stats.pauses, 1);
  assert.ok(st.notes.some(n => n.type === "long-pause"));
  assert.equal(st.stats.correct, 2);
});

test("tracker: كلمة مختلفة واحدة لا تقفز، وتسلسل مختلف يعيد التحديد", () => {
  const tr = core.createTracker(index);
  tr.setPosition(1, 1, 0);
  tr.feed(["بسم", "الله"], { at: 1000 });
  const mulk = verseWords(67, 1, { stripBismillah: true }).slice(0, 6);
  const st = tr.feed(mulk, { at: 2000 });
  const rel = st.notes.find(n => n.type === "relocated");
  assert.ok(rel, "relocated note missing");
  assert.deepEqual([rel.surah, rel.ayah], [67, 1]);
  assert.equal(st.position.surah, 67);
  assert.equal(st.position.ayah, 1);
  assert.equal(st.position.wordIndex, 10); // بعد «على» (بسملة 4 + 6 كلمات)
});

test("tracker: pause/resume يحفظ الموضع ولا يحتسب الإيقاف توقفًا", () => {
  const tr = core.createTracker(index);
  tr.setPosition(1, 5, 0);
  tr.feed(["إياك", "نعبد"], { at: 1000 });
  tr.pause();
  let st = tr.feed(["وإياك"], { at: 2000 });
  assert.deepEqual(st.position, { surah: 1, ayah: 5, wordIndex: 2 });
  tr.resume(100000);
  st = tr.feed(["وإياك", "نستعين"], { at: 101000 });
  assert.equal(st.stats.pauses, 0);
  assert.equal(st.stats.correct, 4);
});

test("tracker: دمج مسموع (ياأيها) وتقسيم مسموع (ايا ك)", () => {
  const tr = core.createTracker(index);
  tr.setPosition(2, 104, 0);
  let st = tr.feed(["ياأيها", "الذين", "آمنوا"], { at: 1000 });
  assert.deepEqual(st.position, { surah: 2, ayah: 104, wordIndex: 4 });
  assert.equal(st.stats.correct, 4);

  const tr2 = core.createTracker(index);
  tr2.setPosition(1, 5, 0);
  st = tr2.feed(["ايا", "ك", "نعبد"], { at: 1000 });
  assert.equal(st.stats.correct, 2);
  assert.deepEqual(st.position, { surah: 1, ayah: 5, wordIndex: 2 });
});

test("tracker: finish يرجع ملخص جلسة", () => {
  const tr = core.createTracker(index);
  tr.setPosition(1, 5, 0);
  tr.feed(["إياك", "نلعب", "وإياك", "نستعين"], { at: 5000 });
  const sum = tr.finish(65000);
  assert.deepEqual(sum.verses, [{ surah: 1, ayah: 5 }]);
  assert.equal(sum.durationMs, 60000);
  assert.deepEqual(sum.endPosition, { surah: 1, ayah: 6, wordIndex: 0 });
  assert.equal(sum.stats.substituted, 1);
  assert.ok(sum.notes.length >= 1);
});

test("spacedPriority: المتكرر أولًا ثم الأحدث، دون درجات مخترعة", () => {
  const now = 10 * 86400000;
  const notes = [
    { type: "substituted", surah: 18, ayah: 10, wordIndex: 3, at: now - 86400000 },
    { type: "omitted", surah: 18, ayah: 10, wordIndex: 3, at: now - 2 * 86400000 },
    { type: "substituted", surah: 18, ayah: 10, wordIndex: 3, at: now },
    { type: "substituted", surah: 1, ayah: 5, wordIndex: 1, at: now },
    { type: "long-pause", surah: 1, ayah: 5, wordIndex: 1, at: now },
  ];
  const list = core.spacedPriority([{ notes }], now);
  assert.equal(list.length, 2);
  assert.deepEqual([list[0].surah, list[0].ayah, list[0].count], [18, 10, 3]);
  assert.equal(list[0].daysSince, 0);
  assert.equal(list[1].count, 1);
  assert.ok(!("score" in list[0]) && !("grade" in list[0]));
});

test("تحميل كلاسيكي: global في vm و module.exports عند توفره", () => {
  const code = readFileSync(new URL("../recitation-core.js", import.meta.url), "utf8");
  const sandbox = { module: { exports: {} }, console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);
  assert.equal(typeof sandbox.TajweedRecitationCore.locate, "function");
  assert.equal(typeof sandbox.module.exports.createTracker, "function");
});

test("أداء locate على القرآن كاملًا", () => {
  const queries = [
    verseWords(18, 10).slice(0, 7),
    verseWords(36, 12).slice(0, 7),
    verseWords(67, 3, { stripBismillah: true }).slice(0, 7),
    "فبأي آلاء ربكما تكذبان".split(" "),
  ];
  const start = Date.now();
  for (let r = 0; r < 25; r++) queries.forEach(q => core.locate(index, q));
  const perQuery = (Date.now() - start) / (25 * queries.length);
  console.log(`    locate avg ${perQuery.toFixed(2)}ms/query`);
  assert.ok(perQuery < 100, `too slow: ${perQuery}ms`);
});

console.log(`\n${passed} passed, ${failed} failed, ${passed + failed} total`);
if (failed > 0) {
  console.log("failures:", failures.join(" | "));
  process.exit(1);
}

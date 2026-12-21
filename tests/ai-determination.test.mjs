// قياس تحديد الكلمات: قراءة صحيحة بأخطاء تعرّف واقعية + خطأ حقيقي مزروع.
// التشغيل: node tests/ai-determination.test.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert";
await import("../recitation-core.js");
const core = globalThis.TajweedRecitationCore;
const verses = core.parseQuranText(readFileSync(new URL("../data/quran-simple.txt", import.meta.url), "utf8"));
const index = core.buildIndex(verses);

let seed = 42;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
function corrupt(words, errRate) {
  const out = [];
  for (const w of words) {
    const n = core.normalizeWord(w), r = rnd();
    if (r < errRate * 0.25) continue;
    let x = n;
    if (r < errRate * 0.45) x = x.replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[أإآ]/g, "ا");
    else if (r < errRate * 0.65) x = x.replace(/ا(?=[^ا]|$)/, "");
    else if (r < errRate * 0.8) x = x.replace(/ص/g, "س").replace(/ط/g, "ت").replace(/ق/g, "ك").replace(/ث/g, "س").replace(/ذ/g, "ز");
    else if (r < errRate) x = x.slice(0, -1);
    if (x) out.push(x);
  }
  if (out.length > 4 && rnd() < 0.5) { const i = 1 + Math.floor(rnd() * (out.length - 2)); out.splice(i, 2, out[i] + out[i + 1]); }
  return out;
}
const DETERMINED = new Set(["correct", "likely", "review", "omitted"]);
function rangeWords(s, a, b) {
  return index.sequence.slice(index.verseInfo(s, a).start, index.verseInfo(s, b).end + 1);
}

// بث واقعي: مرحلي كل 3 كلمات مسموعة، نهائي كل 15 (صمت/سقف 8 ثوانٍ).
// نقيس نسبة الكلمات المحددة لحظيًا عند نقاط المرحلي (تجربة محمد الحية).
function streamSim(s, a, b, errRate) {
  seed = 1234 + s * 7 + errRate * 1000;
  const ref = rangeWords(s, a, b);
  const heard = corrupt(ref.map(w => w.word), errRate);
  const tr = core.createTracker(index, {});
  let at = 1000000, fedFinal = 0, livePctSum = 0, livePoints = 0;
  for (let i = 3; i <= heard.length; i += 3) {
    at += 1200;
    const interim = heard.slice(Math.max(0, i - 12), i);
    tr.feed(interim, { final: false, at });
    const states = tr.getState().wordStates;
    // الكلمات المرجعية التي مرّت تقريبًا حتى الآن
    const passed = Math.min(ref.length, Math.round(i * ref.length / heard.length));
    let det = 0;
    for (let k = 0; k < passed; k++) {
      const w = ref[k];
      if (DETERMINED.has(states[w.surah + ":" + w.ayah + ":" + w.wordIndex])) det++;
    }
    if (passed >= 6) { livePctSum += det / passed; livePoints++; }
    if (i - fedFinal >= 15 || i + 3 > heard.length) {
      tr.feed(heard.slice(fedFinal, i), { final: true, at });
      fedFinal = i;
    }
  }
  if (fedFinal < heard.length) tr.feed(heard.slice(fedFinal), { final: true, at: at + 1000 });
  const fin = tr.finish(at + 2000);
  const st = tr.getState();
  const refKeys = new Set(ref.map(w => w.surah + ":" + w.ayah + ":" + w.wordIndex));
  const count = v => Object.entries(st.wordStates).filter(([k, x]) => refKeys.has(k) && x === v).length;
  const det = count("correct") + count("likely") + count("review") + count("omitted");
  return {
    total: ref.length, livePct: livePoints ? Math.round(livePctSum / livePoints * 100) : 0,
    finalPct: Math.round(det / ref.length * 100),
    correct: count("correct"), likely: count("likely"),
    falseAlarms: count("review") + count("omitted"),
    notes: fin.notes.filter(n => ["substituted", "omitted", "skipped-ayah"].includes(n.type)).length,
  };
}

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n    " + e.message); }
}

const rows = [];
for (const err of [0.15, 0.3, 0.45])
  for (const [s, a, b] of [[18, 1, 3], [67, 1, 5], [2, 1, 3], [36, 1, 5]]) {
    const r = streamSim(s, a, b, err);
    rows.push({ err, s, ...r });
    console.log(`err=${err} ${s}:${a}-${b} live=${r.livePct}% final=${r.finalPct}% correct=${r.correct} likely=${r.likely} falseAlarms=${r.falseAlarms}/${r.total}`);
  }
const avg = k => Math.round(rows.reduce((x, r) => x + r[k], 0) / rows.length);
console.log(`AVG live=${avg("livePct")}% final=${avg("finalPct")}% falseAlarms=${rows.reduce((x,r)=>x+r.falseAlarms,0)}/${rows.reduce((x,r)=>x+r.total,0)}`);

test("التحديد الحي أثناء القراءة >= 80% في المتوسط", () => {
  assert.ok(avg("livePct") >= 80, "live=" + avg("livePct"));
});
test("التحديد النهائي >= 98% في المتوسط", () => {
  assert.ok(avg("finalPct") >= 98, "final=" + avg("finalPct"));
});
test("إنذارات كاذبة (review/omitted) في قراءة صحيحة <= 8% من الكلمات", () => {
  const fa = rows.reduce((x, r) => x + r.falseAlarms, 0), tot = rows.reduce((x, r) => x + r.total, 0);
  assert.ok(fa / tot <= 0.08, `${fa}/${tot}`);
});
test("خطأ حقيقي مزروع يُكشف كمراجعة/استبدال لا كصحيح", () => {
  const ref = rangeWords(112, 1, 4).map(w => core.normalizeWord(w.word));
  const heard = [...ref];
  heard[3] = "الشمس"; // استبدال حقيقي مكان «الصمد» تقريبًا
  const tr = core.createTracker(index, {});
  tr.feed(heard.slice(0, 8), { final: true, at: 1000 });
  tr.feed(heard.slice(8), { final: true, at: 3000 });
  const fin = tr.finish(4000);
  const st = tr.getState();
  const vals = Object.values(st.wordStates);
  assert.ok(fin.notes.some(n => n.type === "substituted") || vals.includes("review"),
    JSON.stringify(fin.notes));
});
test("كلمة قصيرة بين مؤكدتين تُحسم بالسياق (likely لا omitted)", () => {
  // الكهف 18:1 فيها كلمات قصيرة؛ محاكاة إسقاط تعرّف لكلمة قصيرة واحدة
  const ref = rangeWords(18, 1, 2);
  const words = ref.map(w => core.normalizeWord(w.word));
  const shortIdx = words.findIndex((w, i) => i > 4 && w.length <= 3);
  assert.ok(shortIdx > 4);
  const heard = words.filter((_, i) => i !== shortIdx);
  const tr = core.createTracker(index, {});
  tr.feed(heard.slice(0, 10), { final: true, at: 1000 });
  tr.feed(heard.slice(10), { final: true, at: 3000 });
  tr.finish(4000);
  const w = ref[shortIdx];
  const status = tr.getState().wordStates[w.surah + ":" + w.ayah + ":" + w.wordIndex];
  assert.equal(status, "likely", "status=" + status);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

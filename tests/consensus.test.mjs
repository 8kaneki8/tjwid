import assert from "node:assert";
import "../consensus-core.js";
const C = globalThis.TAJWEED_CONSENSUS;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// 2-of-3 agreement adopted, outlier word rejected
let r = C.consensus([
  { engine: "moonshine", weight: 1.0, text: "الحمد لله رب العالمين" },
  { engine: "whisper-base", weight: 1.2, text: "الحمد لله رب العالمين" },
  { engine: "whisper-tiny", weight: 0.8, text: "الحمد لله رب العالنين" }
]);
ok(r.text === "الحمد لله رب العالمين", "majority wins: " + r.text);
ok(r.agreed >= 3, "agreed counted");

// All differ at a word: context decides, else dropped (no guessing)
r = C.consensus([
  { engine: "a", weight: 1.2, text: "مالك يوم الدين" },
  { engine: "b", weight: 1.0, text: "ملك يوم الدين" },
  { engine: "c", weight: 0.8, text: "مالك يوم الدنيا" }
], ["مالك", "يوم", "الدين"]);
ok(r.text.includes("مالك") && r.text.includes("الدين"), "context tiebreak: " + r.text);
r = C.consensus([
  { engine: "a", weight: 1.2, text: "قل هو الله احد" },
  { engine: "b", weight: 1.0, text: "قل هو الله الصمد" }
]);
ok(!r.text.includes("احد") && !r.text.includes("الصمد"), "disputed dropped without context: " + r.text);

// Failed engine omitted -> remaining two still vote; single engine passes through
r = C.consensus([
  { engine: "a", weight: 1, text: "اهدنا الصراط المستقيم" },
  { engine: "b", weight: 1, text: "اهدنا الصراط المستقيم" },
  { engine: "c", weight: 1, text: "" }
]);
ok(r.text === "اهدنا الصراط المستقيم", "two live engines");
r = C.consensus([{ engine: "a", weight: 1, text: "اياك نعبد واياك نستعين" }]);
ok(r.single === "a" && r.words.length === 4, "single passthrough");
ok(C.consensus([]).text === "", "empty safe");

// Diacritics/orthography do not break agreement
ok(C.agreement("الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ", "الحمد لله رب العالمين") === 1, "normalized agreement");
ok(C.agreement("الحمد لله رب العالمين", "قل هو الله احد") < 0.6, "disagreement detected");

// Speed: voting must be negligible vs inference (measure, don't assert magic)
const sample = [
  { engine: "a", weight: 1, text: "الم ذلك الكتاب لا ريب فيه هدى للمتقين الذين يؤمنون بالغيب ويقيمون الصلاه" },
  { engine: "b", weight: 1.2, text: "الم ذلك الكتاب لا ريب فيه هدى للمتقين الذين يومنون بالغيب ويقيمون الصلاه" },
  { engine: "c", weight: 0.8, text: "الم ذلك الكتاب لا ريب فيه هدى للمتقين الذين يؤمنون بالغيب ويقيمون الصلاه" }
];
const t0 = performance.now();
for (let i = 0; i < 1000; i++) C.consensus(sample, []);
const perCall = (performance.now() - t0) / 1000;
console.log(`consensus voting: ${perCall.toFixed(3)} ms/call`);
ok(perCall < 5, "voting fast");
console.log(`consensus tests: ${n} passed`);

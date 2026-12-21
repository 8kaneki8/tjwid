import { readFile } from "node:fs/promises";
import vm from "node:vm";

/* wird-core.js is a classic browser script; evaluate it with a module stub. */
const source = await readFile(new URL("../wird-core.js", import.meta.url), "utf8");
const moduleStub = { exports: {} };
vm.runInNewContext(source, { module: moduleStub, console, URLSearchParams });
const Core = moduleStub.exports;

let failures = 0;
const check = (condition, message) => {
  if (!condition) { failures++; console.error("FAIL: " + message); }
};
const eq = (actual, expected, message) =>
  check(JSON.stringify(actual) === JSON.stringify(expected),
    message + " (got " + JSON.stringify(actual) + ", want " + JSON.stringify(expected) + ")");

/* Normalization */
eq(Core.normalizeWord("ٱلْحَمْدُ"), "الحمد", "tashkeel + wasla stripped");
eq(Core.normalizeWord("إِيَّاكَ"), "اياك", "hamza alif folded");
eq(Core.normalizeWord("مُوسَىٰ"), "موسي", "alif maksura + dagger alif");
eq(Core.normalizeWord("ٱلرَّحْمَـٰنِ"), "الرحمن", "tatweel removed");
eq(Core.normalizeWord("شَيْءٍ"), "شي", "standalone hamza dropped");

/* Word matching */
check(Core.wordsMatch("الصلاة", "ٱلصَّلَوٰةَ"), "Uthmani الصلوٰة matches ASR الصلاة");
check(Core.wordsMatch("مالك", "مَٰلِكِ"), "Uthmani مٰلك matches ASR مالك");
check(Core.wordsMatch("العالمين", "ٱلْعَٰلَمِينَ"), "العالمين matches");
check(!Core.wordsMatch("قل", "قَالَ"), "قال must not match قل via madd folding");
check(!Core.wordsMatch("الرحيم", "ٱلرَّحْمَٰنِ"), "different words do not match");
check(Core.wordsMatch("اياك", "إِيَّاكَ"), "hamza-less ASR matches");
check(Core.wordsMatch("نستعين", "نَسْتَعِينُ"), "plain match");

/* Sequence matching */
const fatiha = ["بِسْمِ", "ٱللَّهِ", "ٱلرَّحْمَٰنِ", "ٱلرَّحِيمِ", "ٱلْحَمْدُ", "لِلَّهِ"];
let r = Core.matchSequence(fatiha, Core.tokenize("بسم الله الرحمن الرحيم الحمد لله"), 0);
eq(r.matched, [0, 1, 2, 3, 4, 5], "full sequence matched");
eq(r.index, 6, "pointer at end");

r = Core.matchSequence(fatiha, Core.tokenize("بسم الله الرحيم"), 0);
eq(r.review, [2], "skipped word marked review, not matched");
eq(r.matched, [0, 1, 3], "match resumes after skip");

r = Core.matchSequence(fatiha, Core.tokenize("بسم الله الله الرحمن"), 0);
eq(r.matched, [0, 1, 2], "repetition after waqf ignored");
eq(r.unmatched, [], "repetition is not unmatched");

r = Core.matchSequence(["يَٰٓأَيُّهَا", "ٱلَّذِينَ", "ءَامَنُوٓاْ"], Core.tokenize("يا أيها الذين آمنوا"), 0);
eq(r.index, 3, "split/joined ASR tokens still advance");

r = Core.matchSequence(fatiha, Core.tokenize("كلام آخر تماما"), 0);
eq(r.matched, [], "unrelated speech matches nothing");
check(r.unmatched.length === 3, "unrelated tokens reported unmatched");
eq(r.index, 0, "pointer does not advance on noise");

/* Alternatives: pick the transcript that matches most */
const best = Core.chooseAlternative(fatiha, ["بسم الله الرحمن", "بسم اللات الرحمن الرحيم"], 0);
eq(best.result.matched, [0, 1, 2], "best alternative chosen by matched count");

/* Link parsing */
const plan = Core.parseWirdParams(
  "?surah=18&ayah=1&startSurah=18&startAyah=1&endSurah=18&endAyah=8" +
  "&startPage=293&endPage=293&planId=p1&taskId=t1&date=2026-12-21&token=abcdefghijkl&openAtStart=1");
check(plan.wird && plan.wird.mode === "plan" && plan.wird.openAtStart, "valid plan wird parses");

const extra = Core.parseWirdParams(
  "?mode=extra&token=abcdefghijkl&surah=2&ayah=1&startSurah=2&startAyah=1" +
  "&endSurah=2&endAyah=5&startPage=2&endPage=2");
check(extra.wird && extra.wird.mode === "extra", "extra wird needs no plan/task/date");

check(!Core.parseWirdParams("?mode=extra&token=short&startSurah=2&startAyah=1&endSurah=2&endAyah=5&startPage=2&endPage=2").wird,
  "short token rejected");
check(!Core.parseWirdParams("?token=abcdefghijkl&startSurah=2&startAyah=1&endSurah=2&endAyah=5&startPage=2&endPage=2&planId=p&taskId=t&date=2026-02-30").wird,
  "impossible date rejected");
check(!Core.parseWirdParams("?mode=extra&token=abcdefghijkl&startSurah=2&startAyah=10&endSurah=2&endAyah=5&startPage=2&endPage=2").wird,
  "reversed range rejected");
check(!Core.parseWirdParams("?mode=extra&token=abcdefghijkl&startSurah=115&startAyah=1&endSurah=115&endAyah=5&startPage=2&endPage=2").wird,
  "surah out of range rejected");

/* Integration contract */
const keys = Core.keysFor(extra.wird);
eq(keys.completionRequest, "hayati-extra-wird-completion-request", "extra completion key");
eq(keys.ack, "tajweed-extra-wird-ack:abcdefghijkl", "extra ack key");
const payload = Core.completionPayload(extra.wird);
eq(payload.type, "TAJWEED_EXTRA_WIRD_COMPLETE", "extra payload type");
check(!("planId" in payload) && payload.startPage === 2 && payload.endAyah === 5,
  "extra payload carries range, no plan fields");
const planPayload = Core.completionPayload(plan.wird);
eq(planPayload.type, "TAJWEED_WIRD_COMPLETE", "plan payload type");
check(planPayload.planId === "p1" && planPayload.date === "2026-12-21", "plan payload fields");
check(Core.isAckFor(plan.wird, { type: "HAYATI_WIRD_ACK", token: "abcdefghijkl", ok: true }),
  "ack recognized");
check(!Core.isAckFor(plan.wird, { type: "HAYATI_WIRD_ACK", token: "other-token-1", ok: true }),
  "foreign ack rejected");

if (failures) {
  console.error("Wird core tests FAILED: " + failures);
  process.exit(1);
}
console.log("Wird core unit tests passed (normalization, matching, link parsing, contract).");

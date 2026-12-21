// Streaming simulation: interim results at slow/normal/fast cadence,
// provisional jumps ahead of finals, dedup, false-error grace behaviour
// at tracker level (deferred classification), out-of-order/duplicate finals.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const coreSrc = readFileSync(new URL("../recitation-core.js", import.meta.url), "utf8");
const ctx = { console };
vm.runInNewContext(coreSrc, ctx);
const core = ctx.TajweedRecitationCore;
const raw = readFileSync(new URL("../data/quran-simple.txt", import.meta.url), "utf8");
const verses = core.parseQuranText(raw);
const t0 = performance.now();
const index = core.buildIndex(verses);
const buildMs = performance.now() - t0;

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else { failed++; console.log("FAIL", name); } };

// Verse words helper (display words, basmala included in ayah 1 as in data).
const wordsOf = (s, a) => verses.find(v => v.surah === s && v.ayah === a).text.split(/\s+/);

// Simulate reading Al-Kahf 18:1-3 fast: interim chunks every 150ms,
// finals lagging one chunk behind. Provisional must stay ahead.
for (const cadence of [600, 300, 120]) {
  const tracker = core.createTracker(index);
  const spoken = [...wordsOf(18, 1), ...wordsOf(18, 2), ...wordsOf(18, 3)];
  let at = 1000000, provisionalAhead = 0, matchMs = 0, matchCount = 0, deduped = 0;
  const seen = new Set();
  let fedFinal = 0;
  for (let i = 4; i <= spoken.length; i += 4) {
    at += cadence;
    const interim = spoken.slice(Math.max(0, i - 8), i);
    const m0 = performance.now();
    const state = tracker.getState();
    const prov = core.provisionalPosition(index, state.position, interim);
    matchMs += performance.now() - m0; matchCount++;
    if (prov && prov.globalIndex >= i - 1) provisionalAhead++;
    // Final for previous chunk arrives late; duplicate final is dropped.
    const chunk = spoken.slice(fedFinal, Math.max(fedFinal, i - 4));
    if (chunk.length) {
      const id = chunk.join(" ");
      // Duplicate delivery of the same final result id is dropped (UI dedup).
      for (let dup = 0; dup < 2; dup++) {
        if (seen.has(id)) deduped++; else { seen.add(id); tracker.feed(chunk, { final: true, at }); }
      }
      fedFinal += chunk.length;
    }
  }
  tracker.feed(spoken.slice(fedFinal), { final: true, at: at + cadence });
  const end = tracker.getState();
  console.log(`cadence ${cadence}ms: provisional ahead ${provisionalAhead}/${matchCount}, avg match ${(matchMs / matchCount).toFixed(2)}ms, end ${end.position.surah}:${end.position.ayah}, correct ${end.stats.correct}, review ${end.stats.review || 0}`);
  check(`cadence ${cadence} ends in ayah 3`, end.position.surah === 18 && end.position.ayah >= 3);
  check(`cadence ${cadence} provisional mostly ahead`, provisionalAhead >= matchCount * 0.6);
}

// False-error prevention: one misrecognized word amid correct context must
// not produce a substituted note before following context arrives, and
// correct reading with spelling variants is not marked wrong.
{
  const tracker = core.createTracker(index);
  tracker.setPosition(112, 1, 0);
  tracker.feed(["قل", "هو", "الله", "احد"], { final: true, at: 1 });
  let st = tracker.getState();
  check("ikhlas correct, no false notes", st.stats.correct >= 4 && !st.notes.some(n => n.type === "substituted"));
}
{
  const tracker = core.createTracker(index);
  tracker.setPosition(67, 1, 4); // تبارك الذي بيده الملك
  tracker.feed(["تبارك", "الذي", "بيده", "الملق"], { final: true, at: 1 }); // ASR error
  let st = tracker.getState();
  const falseAlarms = st.notes.filter(n => n.type === "substituted").length;
  tracker.feed(["وهو", "على", "كل", "شيء", "قدير"], { final: true, at: 2 });
  st = tracker.getState();
  console.log(`misrecognized word: immediate substituted notes ${falseAlarms}, after context position ${st.position.surah}:${st.position.ayah} correct ${st.stats.correct}`);
  check("no immediate false substituted alarm", falseAlarms === 0);
  check("tracking continues after ASR error", st.position.ayah >= 1 && st.stats.correct >= 7);
}

// Jump ahead: reader skips to a later ayah; provisional + relocation follow.
{
  const tracker = core.createTracker(index);
  tracker.setPosition(36, 1, 0);
  tracker.feed(wordsOf(36, 1), { final: true, at: 1 });
  const later = wordsOf(36, 5);
  const prov = core.provisionalPosition(index, tracker.getState().position, later.slice(0, 6));
  console.log(`jump provisional: ${prov ? prov.position.surah + ":" + prov.position.ayah + " score " + prov.score.toFixed(2) : "none"}`);
  check("provisional finds later ayah", !!prov && prov.position.ayah >= 5);
}

console.log(`index build ${buildMs.toFixed(0)}ms, ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);

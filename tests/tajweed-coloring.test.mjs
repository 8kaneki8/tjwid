// Numeric test for tajweed coloring alignment.
// Root cause of "0 of 286 colored": markup plain text has a trailing space
// before the ayah-end marker, so exact equality with the trimmed display
// text failed for every verse. Alignment must accept it without changing
// the displayed text.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const start = app.indexOf("function alignTajweedSegments");
const end = app.indexOf("function tajweedFragment");
if (start < 0 || end < 0) throw new Error("alignTajweedSegments not found");
const ctx = {};
vm.runInNewContext(app.slice(start, end) + "\nthis.align = alignTajweedSegments;", ctx);
const align = ctx.align;

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) { passed++; } else { failed++; console.log("FAIL", name); } };

// Real sample: Al-Ikhlas 112:1 markup segments vs display text (quran.com).
const ikhlas = align(
  [{ text: "قُلْ هُوَ ", rule: null }, { text: "ٱ", rule: "ham_wasl" },
   { text: "للَّهُ أَحَ", rule: null }, { text: "د", rule: "qalaqah" }, { text: "ٌ ", rule: null }],
  "قُلْ هُوَ ٱللَّهُ أَحَدٌ");
check("ikhlas aligned", !!ikhlas);
check("ikhlas text preserved", ikhlas.map(s => s.text).join("") === "قُلْ هُوَ ٱللَّهُ أَحَدٌ");
check("ikhlas rules kept", ikhlas.some(s => s.rule === "ham_wasl") && ikhlas.some(s => s.rule === "qalaqah"));

// Mark differences (extra pause mark in markup) still align.
const marked = align(
  [{ text: "وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدٌۢ ", rule: null }],
  "وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدٌ");
check("mark difference aligned or safely rejected", marked === null || marked.map(s => s.text).join("") === "وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدٌ");

// Completely different text is rejected (no false coloring).
check("unrelated rejected", align([{ text: "نص مختلف تماما عن الآية", rule: "ghunnah" }], "قُلْ هُوَ ٱللَّهُ أَحَدٌ") === null);

// Numeric sweep: every verse of Al-Baqarah (286) and other surahs, with
// markup simulated as the API delivers it (trailing space + rule segments
// on some words). Before: exact equality. After: alignment.
const corpus = readFileSync(new URL("../data/quran-uthmani.txt", import.meta.url), "utf8")
  .trim().split("\n").map(line => {
    const [s, a, ...rest] = line.split("|");
    return { surah: Number(s), ayah: Number(a), text: rest.join("|") };
  });
for (const surah of [2, 18, 36, 67, 112]) {
  const verses = corpus.filter(v => v.surah === surah);
  let before = 0, after = 0, coloredWords = 0;
  for (const v of verses) {
    const words = v.text.split(" ");
    const segments = [];
    words.forEach((w, i) => {
      segments.push({ text: w, rule: i % 3 === 0 ? "ghunnah" : null });
      segments.push({ text: " ", rule: null }); // incl. trailing space like API
    });
    const plain = segments.map(s => s.text).join("");
    if (plain === v.text) before++;
    const aligned = align(segments, v.text);
    if (aligned && aligned.map(s => s.text).join("") === v.text) {
      after++;
      coloredWords += aligned.filter(s => s.rule).length;
    }
  }
  console.log(`surah ${surah}: verses ${verses.length}, colored before ${before}, after ${after}, rule segments ${coloredWords}`);
  check(`surah ${surah} all verses color`, after === verses.length);
}

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);

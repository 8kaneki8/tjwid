import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const [html, app, css, pageMapSource] = await Promise.all([
  read("index.html"), read("app.js"), read("styles.css"), read("data/mushaf-page-starts.js")
]);
const errors = [];
const check = (condition, message) => { if (!condition) errors.push(message); };

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
check(duplicates.length === 0, "Duplicate HTML IDs: " + [...new Set(duplicates)].join(", "));

const controls = [
  "readerZoomOut", "readerZoomIn", "readerZoomValue", "readerZoomReset",
  "readerFocusToggle", "readerFullscreenToggle"
];
for (const id of controls) check(ids.includes(id), "Missing reader control: " + id);

const pageScriptIndex = html.indexOf('data/mushaf-page-starts.js');
const appScriptIndex = html.indexOf('app.js?v=');
check(pageScriptIndex >= 0 && appScriptIndex > pageScriptIndex,
  "The verified Mushaf page map must load before app.js.");

const mapMatch = pageMapSource.match(/window\.TAJWEED_PAGE_STARTS=(\[[\s\S]*\]);/);
check(!!mapMatch, "Mushaf page map assignment is missing.");
let pages = [];
if (mapMatch) {
  try { pages = JSON.parse(mapMatch[1]); }
  catch { errors.push("Mushaf page map is not valid JSON."); }
}
const expected = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
const order = (surah, ayah) => expected.slice(0, surah - 1).reduce((sum, count) => sum + count, 0) + ayah;
check(pages.length === 604, "Expected 604 verified Mushaf page starts; found " + pages.length + ".");
check(pages[0]?.surah === 1 && pages[0]?.ayah === 1, "Page map must begin at Al-Fatiha 1:1.");
check(pages.at(-1)?.surah === 112 && pages.at(-1)?.ayah === 1, "Page map must end with page 604 at Al-Ikhlas 112:1.");
for (let i = 0; i < pages.length; i++) {
  const item = pages[i];
  check(Number.isInteger(item?.surah) && item.surah >= 1 && item.surah <= 114,
    "Invalid surah in page-map entry " + (i + 1) + ".");
  if (!item || !Number.isInteger(item.surah) || item.surah < 1 || item.surah > 114) continue;
  check(Number.isInteger(item.ayah) && item.ayah >= 1 && item.ayah <= expected[item.surah - 1],
    "Invalid ayah in page-map entry " + (i + 1) + ".");
  if (i > 0) check(order(item.surah, item.ayah) > order(pages[i - 1].surah, pages[i - 1].ayah),
    "Page starts are not strictly increasing at page " + (i + 1) + ".");
}

check(app.includes(String.raw`/^\d{4}-\d{2}-\d{2}$/`),
  "Linked wird date must use a valid ISO calendar date.");
check(!app.includes("rawWird.endPage - rawWird.startPage <= 19"), "Linked wird still has an arbitrary 20-page maximum.");
check(app.includes("function installWirdPanel()"), "Linked wird session panel is missing.");
check(app.includes("تعذر تفعيل جلسة الورد"), "Invalid linked wird URLs must show a visible explanation.");
check(app.includes("rawWird.startAyah <= EXPECTED_AYAHS[rawWird.startSurah - 1]"),
  "Linked wird start ayah is not bounded by the selected surah.");
check(app.includes("(rawWird.startSurah < rawWird.endSurah || rawWird.startAyah <= rawWird.endAyah)"),
  "Linked wird range can end before it starts within the same surah.");
check(app.includes("const firstAvailableAyah = surah?.ayahs.find(item => inWird(surah.id,item.number))?.number || 1;"),
  "Play-selected-ayah does not default to the first allowed ayah in a linked wird.");
check(app.includes("const firstAvailableAyah = surah.ayahs.find(item => inWird(surah.id,item.number))?.number || 1;"),
  "Previous/next audio controls do not respect the first allowed ayah in a linked wird.");

check(app.includes("function pageForVerse"), "Reader page lookup function is missing.");
check(app.includes("function reportWirdProgress(position)"), "Reader progress is not reported to Hayati.");
check(app.includes("TAJWEED_WIRD_PROGRESS"), "Reader progress message type is missing.");
check(app.includes("resumeSurah"), "Reader cannot resume from the last Hayati-saved position.");
check(app.includes("Hayati opener is unavailable"), "Completion must not rely on cross-origin localStorage.");
check(app.includes("page-number-marker"), "Page boundary markers are missing.");
check(app.includes("pageForVerse(state.wird.endSurah,state.wird.endAyah) === state.wird.endPage"),
  "Wird completion is not gated by the exact ending page.");
check(app.includes("function applyReaderZoom"), "Independent reader zoom is missing.");
check(app.includes("requestFullscreen"), "Fullscreen API support is missing.");
check(css.includes(".page-number-marker"), "Page boundary marker styles are missing.");
check(css.includes("reader-fullscreen-fallback"), "Fullscreen fallback styles are missing.");

if (errors.length) {
  console.error("Reader validation FAILED:");
  for (const error of errors) console.error(" - " + error);
  process.exit(1);
}
console.log("Reader integration checks passed.");
console.log("Verified page map: 604 ordered page starts.");
console.log("Zoom, focus mode, fullscreen controls, and exact-page completion gate are present.");

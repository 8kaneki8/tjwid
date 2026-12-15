import { readFile } from "node:fs/promises";
const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const [html, module, css] = await Promise.all([
  read("index.html"), read("memorization.js"), read("memorization.css")
]);
const errors = [];
const check = (condition, message) => { if (!condition) errors.push(message); };
check(html.includes('memorization.css?v='), "Memorization stylesheet is not linked.");
check(html.includes('memorization.js?v='), "Memorization module is not linked.");
for (const id of ["memStart","memHide","memPause","memResume","memHint","memReset","memEnd","memPrevPage","memNextPage"]) {
  check(module.includes('"' + id + '"'), "Missing memorization control: " + id);
}
check(module.includes("SpeechRecognition") && module.includes('recognition.lang = "ar-SA"'), "Arabic browser speech recognition is missing.");
check(module.includes("function normalize") || module.includes("const normalize"), "Arabic Quran text normalization is missing.");
check(module.includes("handleMistake") && module.includes("memorization-error"), "Wrong-word handling is missing.");
check(module.includes("localStorage") && module.includes("STORAGE_KEY"), "Local progress persistence is missing.");
check(module.includes("lastReaderIdentity") && module.includes("انتهت جلسة الاختبار السابقة"), "Changing surahs must stop the previous memorization session safely.");
check(module.includes("Array.from(result)"), "Speech recognition alternatives must be read using a portable array-like conversion.");
check(module.includes("durationMs") && module.includes("tajweed-memorization-sessions-v1"), "Session summaries and duration tracking are missing.");
check(module.includes("page-number-marker") && module.includes("wordsByPage"), "Page-scoped word tracking is missing.");
check(css.includes(".memorization-word.is-concealed") && css.includes("@keyframes memorization-nudge"), "Concealment or subtle error feedback styles are missing.");
if (errors.length) {
  console.error("Memorization validation FAILED:");
  for (const error of errors) console.error(" - " + error);
  process.exit(1);
}
console.log("Memorization static validation passed.");

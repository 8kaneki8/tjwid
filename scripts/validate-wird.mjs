import { readFile } from "node:fs/promises";
const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const [html, js, css, core, app, index, styles] = await Promise.all([
  read("wird.html"), read("wird.js"), read("wird.css"),
  read("wird-core.js"), read("app.js"), read("index.html"), read("styles.css")
]);
const errors = [];
const check = (condition, message) => { if (!condition) errors.push(message); };

/* Page exists and wires its assets with cache-busting */
for (const asset of ["styles.css?v=", "wird.css?v=", "data/mushaf-page-starts.js?v=",
                     "wird-core.js?v=", "wird.js?v="]) {
  check(html.includes(asset), "wird.html missing asset: " + asset);
}
check(html.indexOf("wird-core.js") < html.indexOf("wird.js"),
  "wird-core.js must load before wird.js");
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
check(new Set(ids).size === ids.length, "Duplicate IDs in wird.html");
for (const id of ["wirdFinishButton", "wirdResumeButton", "wirdExitLink", "modeRead",
                  "modeRecite", "micPanel", "micToggle", "micState", "micStatus",
                  "micLevel", "micSkipWord", "micReset", "readingContent",
                  "prevAyah", "nextAyah", "tajweedToggle", "tajweedLegend"]) {
  check(ids.includes(id), "wird.html missing control: " + id);
}
check(html.includes('dir="rtl"') && html.includes('lang="ar"'), "wird.html must be Arabic RTL");
check(html.includes("التعرف الصوتي مساعد قد يخطئ"), "Mic disclaimer missing");
check(html.includes("لا نحفظ أي تسجيل"), "No-recording-storage note missing");

/* Mic unit: single session, cleanup, Arabic error mapping */
for (const needle of ["getUserMedia", "SpeechRecognition", 'recognition.lang = "ar-SA"',
                      "getTracks()", "cancelAnimationFrame", "pagehide",
                      "not-allowed", "audio-capture", "network", "no-speech", "aborted",
                      "language-not-supported", "chooseAlternative", "isSecureContext"]) {
  check(js.includes(needle), "wird.js mic handling missing: " + needle);
}
check(!/MediaRecorder/.test(js), "wird.js must not record audio");

/* Completion contract in both pages */
check(core.includes("TAJWEED_EXTRA_WIRD_COMPLETE") && core.includes("HAYATI_WIRD_ACK"),
  "wird-core.js missing extra completion type / ACK type");
check(js.includes("Core.completionPayload") && js.includes("Core.isAckFor"),
  "wird.js must use the shared contract helpers");
for (const [name, source] of [["wird.js", js], ["app.js", app]]) {
  check(source.includes("15000"), name + " missing ACK timeout");
}
check(app.includes("TAJWEED_EXTRA_WIRD_COMPLETE") && app.includes("HAYATI_WIRD_ACK"),
  "app.js missing extra completion / ACK handling");
for (const needle of ["hayati-extra-wird-completion-request", "tajweed-extra-wird-ack:",
                     "hayati-wird-completion-request", "tajweed-wird-ack:",
                     "tajweed-wird-progress:"]) {
  check(core.includes(needle), "wird-core.js missing contract key: " + needle);
}
check(js.includes("state.interacted"), "Finishing must require real interaction, not page open");
check(js.includes("readPending") && js.includes("sendCompletion"),
  "Pending completion restore/resend missing");

/* Design tokens + states */
for (const token of ["--primary", "--secondary", "--accent", "--background", "--surface",
                     "--elevated", "--text-primary", "--text-secondary", "--border",
                     "--success", "--warning", "--error", "--focus", "--disabled",
                     "--tajweed-madd", "--tajweed-ghunnah", "--tajweed-ikhfa",
                     "--tajweed-qalqalah", "--tajweed-iqlab", "--tajweed-silent"]) {
  check(styles.includes(token + ":"), "styles.css missing token: " + token);
}
check(styles.includes(":focus-visible"), "focus-visible state missing");
check(styles.includes("prefers-reduced-motion:reduce"), "reduced-motion support missing");
check(css.includes(".wird-word.is-matched") && css.includes(".wird-word.is-review"),
  "Word matched/review styles missing");
check(index.includes("wird-core.js?v="), "index.html must load wird-core.js");

if (errors.length) {
  console.error("Wird validation FAILED:");
  for (const error of errors) console.error(" - " + error);
  process.exit(1);
}
console.log("Wird page validation passed (page, mic unit, completion contract, tokens).");

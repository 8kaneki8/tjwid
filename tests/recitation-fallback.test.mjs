// DOM simulation for wird-recitation.js (main practice + wird fallback).
// Run: node tests/recitation-fallback.test.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert";

const code = readFileSync(new URL("../wird-recitation.js", import.meta.url), "utf8");

function makeWorld({ supported = true, micError = null } = {}) {
  const els = {};
  for (const id of ["startPractice", "stopPractice", "practiceStatus", "practiceLiveTranscript", "asrAvailability", "practice"]) {
    els[id] = {
      id, textContent: "", disabled: id === "startPractice", hidden: id === "stopPractice",
      classList: { toggle() {} },
    };
  }
  const docListeners = {}, winListeners = {};
  const applied = [];
  class FakeRecognition {
    constructor() { FakeRecognition.last = this; }
    start() { this.onstart && this.onstart(); }
    stop() { this.onend && this.onend(); }
  }
  const window = {
    SpeechRecognition: supported ? FakeRecognition : undefined,
    webkitSpeechRecognition: undefined,
    TAJWEED_ASR_API_URL: "",
    TAJWEED_ASR_AVAILABLE: false,
    TAJWEED_PRACTICE: {
      normalize: w => w.replace(/[ً-ٰٟ]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي"),
      applyTranscript: (t, alts) => applied.push([t, alts]),
      isComplete: () => false,
      prepare: () => {},
    },
    addEventListener: (type, fn) => { (winListeners[type] ||= []).push(fn); },
  };
  const document = {
    getElementById: id => els[id] || null,
    addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
  };
  const navigator = {
    mediaDevices: {
      getUserMedia: async () => {
        if (micError) { const e = new Error("denied"); e.name = micError; throw e; }
        return { getTracks: () => [{ stop() {} }] };
      },
    },
  };
  const sandbox = { window, document, navigator, console, setTimeout, clearTimeout, CustomEvent: class {} };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const click = id => {
    const event = { target: { id }, preventDefault() {}, stopPropagation() {} };
    (docListeners.click || []).forEach(fn => fn(event));
  };
  return { els, click, applied, FakeRecognition };
}
const tick = () => new Promise(r => setTimeout(r, 20));

// 1) Supported: badge ready, start enabled, final result applied once (dedupe).
{
  const w = makeWorld();
  assert.equal(w.els.asrAvailability.textContent, "بديل المتصفح جاهز");
  assert.equal(w.els.startPractice.disabled, false);
  w.click("startPractice");
  await tick();
  const rec = w.FakeRecognition.last;
  assert.ok(rec, "recognition created");
  assert.equal(rec.lang, "ar-SA");
  const final = { isFinal: true, length: 1, 0: { transcript: "بسم الله" } };
  rec.onresult({ resultIndex: 0, results: [final] });
  rec.onresult({ resultIndex: 0, results: [final] }); // duplicate final
  assert.equal(w.applied.length, 1, "duplicate final applied once");
  assert.match(w.els.practiceLiveTranscript.textContent, /تم التعرف/);
  w.click("stopPractice");
  assert.match(w.els.practiceStatus.textContent, /تم إيقاف التسميع/);
  console.log("supported + recognition + dedupe: ok");
}
// 2) Permission denied: clear Arabic message, no fake result.
{
  const w = makeWorld({ micError: "NotAllowedError" });
  w.click("startPractice");
  await tick();
  assert.match(w.els.practiceStatus.textContent, /لم تسمح باستخدام الميكروفون/);
  assert.equal(w.applied.length, 0);
  console.log("permission denied: ok");
}
// 3) Unsupported browser: badge + message suggest Chrome/Edge, button disabled.
{
  const w = makeWorld({ supported: false });
  assert.equal(w.els.asrAvailability.textContent, "التعرف الصوتي غير مدعوم هنا");
  assert.equal(w.els.startPractice.disabled, true);
  assert.match(w.els.practiceStatus.textContent, /Chrome أو Edge/);
  console.log("unsupported: ok");
}
// 4) Network error mid-session: explicit Brave/Firefox + Chrome/Edge guidance.
{
  const w = makeWorld();
  w.click("startPractice");
  await tick();
  w.FakeRecognition.last.onerror({ error: "network" });
  assert.match(w.els.practiceStatus.textContent, /Brave وFirefox/);
  console.log("network error: ok");
}
console.log("All recitation fallback simulations passed.");

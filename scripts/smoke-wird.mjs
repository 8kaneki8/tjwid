import { readFile } from "node:fs/promises";
import vm from "node:vm";

/* Runtime smoke test for wird.js with a minimal DOM stub (no real browser,
   no real microphone). Exercises: load, range rendering, finish gating,
   completion send + pending + ACK, extra mode, and a fake mic session. */
const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const [html, coreSource, pageStarts, wirdSource, corpus] = await Promise.all([
  read("wird.html"), read("wird-core.js"), read("data/mushaf-page-starts.js"),
  read("wird.js"), read("data/quran-uthmani.txt")
]);

let failures = 0;
const check = (condition, message) => {
  if (!condition) { failures++; console.error("FAIL: " + message); }
};

class El {
  constructor(tag) {
    this.tagName = (tag || "div").toUpperCase();
    this.children = []; this.dataset = {}; this.style = {};
    this.listeners = {}; this.attributes = {};
    this._classes = new Set(); this._text = "";
    this.hidden = false; this.disabled = false; this.value = ""; this.checked = false;
    const self = this;
    this.classList = {
      add: (...c) => c.forEach(x => self._classes.add(x)),
      remove: (...c) => c.forEach(x => self._classes.delete(x)),
      toggle: (c, force) => { if (force === undefined) force = !self._classes.has(c);
        force ? self._classes.add(c) : self._classes.delete(c); return force; },
      contains: c => self._classes.has(c)
    };
  }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this._classes].join(" "); }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() {
    return this._text + this.children.map(c => c.textContent || "").join("");
  }
  set innerHTML(v) { this._html = String(v); this.children = []; }
  get innerHTML() { return this._html || ""; }
  append(...nodes) { for (const n of nodes) { if (n) { n.parent = this; this.children.push(n); } } }
  replaceChildren(...nodes) { this.children = []; this._text = ""; this.append(...nodes); }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k]; }
  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
  dispatch(name, event = {}) {
    for (const fn of this.listeners[name] || []) fn({ preventDefault() {}, stopPropagation() {}, ...event });
  }
  click() { if (!this.disabled) this.dispatch("click"); }
  scrollIntoView() {}
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const cls = sel.startsWith(".") ? sel.slice(1) : null;
    const out = [];
    const walk = node => {
      for (const child of node.children || []) {
        if (cls ? child._classes?.has(cls) : child.tagName === sel.toUpperCase()) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
}

function makeContext(search, { fakeMic = false } = {}) {
  const byId = {};
  for (const m of html.matchAll(/\bid="([^"]+)"/g)) byId[m[1]] = new El("div");
  byId.colorThemeSelect.value = "blue";
  const storage = new Map();
  const windowListeners = {};
  const assigned = [];
  const track = { stopped: false, stop() { this.stopped = true; } };
  let recognition = null;
  class FakeRecognition {
    constructor() { recognition = this; }
    start() { this.onstart?.(); }
    stop() { this.onend?.(); }
    abort() {}
  }
  const sandbox = {
    console, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    IntersectionObserver: class { observe() {} disconnect() {} },
    navigator: {
      onLine: true,
      mediaDevices: fakeMic
        ? { getUserMedia: async () => ({ getTracks: () => [track] }) } : undefined
    },
    localStorage: {
      getItem: k => storage.has(k) ? storage.get(k) : null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k)
    },
    fetch: async () => ({ ok: true, text: async () => corpus }),
    document: {
      body: new El("body"), hidden: false,
      getElementById: id => byId[id] || null,
      createElement: tag => new El(tag),
      createTextNode: text => ({ nodeType: 3, textContent: text }),
      createDocumentFragment: () => new El("fragment"),
      addEventListener: () => {}
    }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.isSecureContext = true;
  sandbox.location = { search, assign: url => assigned.push(url) };
  sandbox.opener = null;
  sandbox.addEventListener = (name, fn) => { (windowListeners[name] ||= []).push(fn); };
  if (fakeMic) {
    sandbox.SpeechRecognition = FakeRecognition;
    sandbox.AudioContext = class {
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() {
        return { fftSize: 0, frequencyBinCount: 256,
          getByteTimeDomainData: a => a.fill(140), connect() {} };
      }
      async close() {}
    };
  }
  vm.createContext(sandbox);
  vm.runInContext(pageStarts, sandbox);
  vm.runInContext(coreSource, sandbox);
  vm.runInContext(wirdSource, sandbox);
  return { byId, storage, assigned, track,
    get recognition() { return recognition; },
    fireWindow: (name, event) => (windowListeners[name] || []).forEach(fn => fn(event)) };
}
const tick = () => new Promise(r => setTimeout(r, 30));
const ayahsOf = ctx => ctx.byId.readingContent.querySelectorAll(".wird-ayah");

/* A: plan wird — gating, finish, pending, ACK via storage */
{
  const ctx = makeContext("?surah=112&ayah=1&startSurah=112&startAyah=1&endSurah=112&endAyah=4" +
    "&startPage=604&endPage=604&planId=p1&taskId=t1&date=2026-12-21&token=abcdefghijkl&openAtStart=1");
  await tick();
  check(ayahsOf(ctx).length === 4, "A: only the 4 range ayahs rendered");
  check(ctx.byId.wirdFinishButton.disabled, "A: finish disabled on open");
  ctx.byId.nextAyah.click(); ctx.byId.nextAyah.click();
  check(ctx.byId.wirdFinishButton.disabled, "A: finish disabled before last ayah");
  ctx.byId.nextAyah.click();
  check(!ctx.byId.wirdFinishButton.disabled, "A: finish enabled at last ayah after interaction");
  check(ctx.storage.has("tajweed-wird-progress:abcdefghijkl"), "A: progress saved");
  ctx.byId.wirdFinishButton.click();
  check(!ctx.storage.has("hayati-wird-completion-request"), "A: first click only arms confirm");
  ctx.byId.wirdFinishButton.click();
  const request = JSON.parse(ctx.storage.get("hayati-wird-completion-request") || "null");
  check(request?.type === "TAJWEED_WIRD_COMPLETE" && request.planId === "p1",
    "A: completion request written");
  check(ctx.storage.has("tajweed-wird-pending:abcdefghijkl"), "A: pending record written");
  check(ctx.byId.wirdFinishButton.disabled, "A: no double-send while waiting ACK");
  const ack = JSON.stringify({ type: "HAYATI_WIRD_ACK", token: "abcdefghijkl", ok: true });
  ctx.storage.set("tajweed-wird-ack:abcdefghijkl", ack);
  ctx.fireWindow("storage", { key: "tajweed-wird-ack:abcdefghijkl", newValue: ack });
  check(!ctx.storage.has("tajweed-wird-pending:abcdefghijkl"), "A: pending cleared after ACK");
  check(ctx.byId.wirdFinishButton.textContent.includes("تم إنهاء"), "A: completed state shown");
}

/* B: extra wird — no plan fields, extra keys, ACK via postMessage */
{
  const ctx = makeContext("?mode=extra&token=abcdefghijkl&surah=112&ayah=1&startSurah=112" +
    "&startAyah=1&endSurah=112&endAyah=4&startPage=604&endPage=604");
  await tick();
  ayahsOf(ctx)[3].click();
  check(!ctx.byId.wirdFinishButton.disabled, "B: clicking last ayah enables finish");
  ctx.byId.wirdFinishButton.click();
  ctx.byId.wirdFinishButton.click();
  const request = JSON.parse(ctx.storage.get("hayati-extra-wird-completion-request") || "null");
  check(request?.type === "TAJWEED_EXTRA_WIRD_COMPLETE" && !("planId" in request) &&
    request.startPage === 604 && request.endSurah === 112, "B: extra completion request written");
  ctx.fireWindow("message", { origin: "https://evil.example",
    data: { type: "HAYATI_WIRD_ACK", token: "abcdefghijkl", ok: true } });
  check(ctx.storage.has("tajweed-extra-wird-pending:abcdefghijkl"),
    "B: foreign-origin ACK ignored");
  ctx.fireWindow("message", { origin: "https://8kaneki8.github.io",
    data: { type: "HAYATI_WIRD_ACK", token: "abcdefghijkl", ok: true } });
  check(!ctx.storage.has("tajweed-extra-wird-pending:abcdefghijkl"),
    "B: pending cleared after real ACK");
}

/* C: invalid link shows error, no app */
{
  const ctx = makeContext("?token=bad");
  await tick();
  check(ctx.byId.wirdError.hidden === false, "C: invalid link shows error panel");
}

/* D: fake mic session — words matched + coloured, tracks cleaned up */
{
  const ctx = makeContext("?mode=extra&token=abcdefghijkl&surah=112&ayah=1&startSurah=112" +
    "&startAyah=1&endSurah=112&endAyah=4&startPage=604&endPage=604", { fakeMic: true });
  await tick();
  ctx.byId.modeRecite.click();
  check(ctx.byId.micPanel.hidden === false, "D: mic panel shown in recite mode");
  ctx.byId.micToggle.click();
  await tick();
  check(!!ctx.recognition, "D: recognition session started");
  check(ctx.byId.micState.textContent.includes("الاستماع"), "D: listening state shown");
  const result = [{ transcript: "قل هو الله احد" }];
  result.isFinal = true;
  ctx.recognition.onresult({ resultIndex: 0, results: [result] });
  const matched = ctx.byId.readingContent.querySelectorAll(".is-matched");
  check(matched.length === 8, "D: basmala optional + 4 words matched/coloured (got " + matched.length + ")");
  ctx.byId.micToggle.click();
  check(ctx.track.stopped, "D: mic tracks stopped on stop");
}

if (failures) {
  console.error("Wird smoke test FAILED: " + failures);
  process.exit(1);
}
console.log("Wird smoke test passed (plan, extra, invalid link, fake mic).");
process.exit(0);

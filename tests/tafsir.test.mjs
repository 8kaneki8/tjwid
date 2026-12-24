// Tafsir system simulation: word/ayah click, book switching, compare, copy,
// honest missing state. Run: node tests/tafsir.test.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert";

const code = readFileSync(new URL("../tafsir.js", import.meta.url), "utf8");

class FakeEl {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.className = ""; this.dataset = {};
    this.style = { setProperty() {} }; this.hidden = false; this._text = "";
    this.listeners = {}; this.attrs = {}; this.checked = false; this.type = "";
    const self = this;
    this.classList = {
      add: c => { if (!self.className.split(" ").includes(c)) self.className += " " + c; },
      remove: c => { self.className = self.className.split(" ").filter(x => x && x !== c).join(" "); },
      toggle: (c, on) => { on ? self.classList.add(c) : self.classList.remove(c); },
      contains: c => self.className.split(" ").includes(c),
    };
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map(c => c.textContent || "").join(""); }
  append(...nodes) { for (const n of nodes) this.children.push(typeof n === "string" ? { textContent: n } : n); }
  replaceChildren(...nodes) { this.children = []; this._text = ""; this.append(...nodes); }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  click() { (this.listeners.click || []).forEach(fn => fn({ target: this })); }
  focus() {}
  remove() {}
  querySelectorAll(sel) {
    const cls = sel.replace(".", "");
    const out = [];
    const walk = node => { for (const c of node.children || []) { if ((c.className || "").split(" ").includes(cls)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  cloneNode() { const c = new FakeEl(this.tagName); c._text = this._text; c.children = [...this.children]; return c; }
}

function makeWorld() {
  const root = new FakeEl("div");
  root.contains = () => true;
  const docListeners = {};
  const body = new FakeEl("body");
  const document = {
    body,
    activeElement: null,
    getElementById: id => (id === "readingContent" ? root : null),
    createElement: tag => new FakeEl(tag),
    createTextNode: text => ({ textContent: text }),
    addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
  };
  const texts = {
    "ar-tafsir-muyassar": "تفسير ميسر للآية",
    "ar-tafsir-al-mukhtasar": "نص التفسير المختصر الأصلي",
    "ar-tafsir-ibn-kathir": "نص ابن كثير الأصلي",
    "ar-tafseer-al-saddi": "نص السعدي الأصلي",
    "al-muyassar-fi-al-gharib": "﴿ٱلرَّحۡمَٰنِ﴾: ذي الرحمة العامة لجميع الخلق.\n\n﴿ٱلرَّحِيمِ﴾: ذي الرحمة الخاصة بالمؤمنين.",
    "tahlil-kalimat-al-qur-an": "• ﴿ٱلرَّحْمَٰنِ﴾ اسم، من مادة رحم.",
  };
  const fetchCalls = [];
  const fetch = async url => {
    fetchCalls.push(url);
    if (url.includes("api.quran.com")) {
      const id = url.split("/tafsirs/")[1].split("/")[0];
      const byId = { "16": texts["ar-tafsir-muyassar"], "91": texts["ar-tafseer-al-saddi"] };
      return { status: 200, ok: true, clone() { return this; }, json: async () => ({ tafsir: { text: "<p>" + byId[id] + "</p>" } }) };
    }
    const slug = url.split("/tafsir/")[1].split("/")[0];
    if (slug === "tafsir-al-razi") return { status: 404, ok: false, clone() { return this; } };
    return {
      status: 200, ok: true, clone() { return this; },
      json: async () => ({ text: texts[slug] || ("نص " + slug), surah: 1, ayah: 1 }),
    };
  };
  let copied = "";
  const window = {
    TAJWEED_READER: { surahNames: ["الفاتحة", "البقرة"], playAyahAt: () => {} },
  };
  const sandbox = {
    window, document, fetch, console, setTimeout, clearTimeout, Map, Promise,
    navigator: { clipboard: { writeText: async t => { copied = t; } } },
    localStorage: { getItem: () => null, setItem: () => {} },
    requestAnimationFrame: fn => fn(),
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const dispatchClick = target => {
    let stopped = false;
    const event = { target, preventDefault() {}, stopPropagation() { stopped = true; } };
    (docListeners.click || []).forEach(fn => fn(event));
    return stopped;
  };
  const panel = () => body.children.find(c => (c.className || "").includes("tafsir-overlay"));
  const findByClass = cls => {
    const out = [];
    const walk = n => { for (const c of n.children || []) { if ((c.className || "").split(" ").includes(cls)) out.push(c); walk(c); } };
    walk(body);
    return out;
  };
  return { window, dispatchClick, panel, findByClass, fetchCalls, getCopied: () => copied };
}
const tick = () => new Promise(r => setTimeout(r, 30));
let passed = 0;
const ok = (cond, name) => { assert.ok(cond, name); passed++; console.log("✓", name); };

const w = makeWorld();
const T = w.window.TAJWEED_TAFSIR;
ok(T.books.length === 11, "المختصر + 10 كتب في السجل");
ok(new Set(T.books.map(b => b.slug)).size === 11, "11 مصدرًا مميزًا (المختصر كتاب مستقل + 10 كتب)");
ok(T.books[0].id === "summary" && T.books[1].id === "ibnkathir" && T.books[2].id === "tabari" && T.books[3].id === "saadi", "ترتيب المصادر: المختصر ثم ابن كثير ثم الطبري ثم السعدي");
for (const title of ["الطبري", "ابن كثير", "القرطبي", "البغوي", "السعدي", "الجلالين", "الميسر", "ابن عاشور", "الشوكاني", "الرازي"]) {
  ok(T.books.some(b => b.title.includes(title)), "الكتاب موجود: " + title);
}
ok(T._internals.cleanText("<p>أ</p><p>ب &amp; ج</p>") === "أ\n\nب & ج", "تنظيف HTML دون حقن");

// ضغط كلمة «الرحمن» في 1:1
const ayahSpan = { dataset: { surah: "1", ayah: "1" }, cloneNode: () => ({ querySelectorAll: () => [], textContent: "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ" }) };
const wordNode = { dataset: { wordIndex: "2" }, textContent: "الرَّحْمَٰنِ" };
const stopped = w.dispatchClick({ closest: sel => sel === ".mushaf-word" ? wordNode : sel === ".ayah" ? ayahSpan : null });
await tick();
ok(stopped, "ضغط الكلمة لا يشغّل الصوت (يفتح التفسير)");
ok(w.panel() && !w.panel().hidden, "نافذة التفسير فتحت");
const allText = () => w.panel().textContent;
ok(allText().includes("سورة الفاتحة") && allText().includes("الآية 1"), "السورة ورقم الآية ظاهران");
ok(allText().includes("ذي الرحمة العامة"), "شرح الكلمة من مصدر الغريب ظهر");
ok(allText().includes("من مادة رحم"), "التحليل اللغوي للكلمة ظهر");
ok(allText().includes("نص التفسير المختصر الأصلي") && allText().includes("مركز تفسير للدراسات القرآنية"), "التفسير المختصر (مركز تفسير) افتراضي فوري بنصه الأصلي");
ok(allText().includes("شرح الكلمات الغريبة"), "قسم الكلمات الغريبة في المختصر");

// التبديل لابن كثير
const chips = w.findByClass("tafsir-chip");
chips.find(c => c.dataset.book === "ibnkathir").click();
await tick();
ok(allText().includes("نص ابن كثير الأصلي"), "التبديل لابن كثير يعرض نصه");
ok(allText().includes("تفسير القرآن العظيم"), "نسبة النص لصاحبه ظاهرة");

// كتاب غير متوفر (404) = حالة صادقة
chips.find(c => c.dataset.book === "razi").click();
await tick();
ok(allText().includes("لا يتوفر نص هذا الكتاب"), "404 يعرض حالة صادقة بلا نص مخترع");

// المقارنة: ابن كثير + السعدي جنبًا لجنب
const compareCheck = w.findByClass("tafsir-compare-toggle")[0].children[0];
compareCheck.checked = true;
(compareCheck.listeners.change || []).forEach(fn => fn());
await tick();
ok(allText().includes("نص ابن كثير الأصلي") && allText().includes("نص السعدي الأصلي"), "المقارنة تعرض تفسيرين معًا دون خلط");

// النسخ مع النسبة
w.findByClass("tafsir-tool").find(b => b.textContent === "نسخ").click();
await tick();
ok(w.getCopied().includes("ابن كثير") && w.getCopied().includes("سورة الفاتحة"), "النسخ يشمل النص ونسبته");

// ضغط علامة الآية = تفسير الآية كاملة (بلا صندوق كلمة)
const marker = {};
w.dispatchClick({ closest: sel => sel === ".ayah-marker" ? marker : sel === ".ayah" ? ayahSpan : null });
await tick();
ok(w.findByClass("tafsir-word-box")[0].hidden === true, "تفسير الآية يخفي صندوق الكلمة");

// الجلب عند الحاجة فقط: لم تُجلب كتب لم تُفتح
ok(!w.fetchCalls.some(u => u.includes("ar-tafsir-al-tabari")), "لا تحميل مسبق لمكتبة كاملة (عند الحاجة فقط)");
ok(w.fetchCalls.every(u => u.includes("/1/1.json") || u.includes("by_ayah/1:1")), "كل الطلبات لنفس السورة/الآية المضغوطة");

console.log(`\n${passed} tafsir tests passed`);

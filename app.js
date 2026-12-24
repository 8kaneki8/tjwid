const SURAH_NAMES = [
"الفاتحة","البقرة","آل عمران","النساء","المائدة","الأنعام","الأعراف","الأنفال","التوبة","يونس",
"هود","يوسف","الرعد","إبراهيم","الحجر","النحل","الإسراء","الكهف","مريم","طه",
"الأنبياء","الحج","المؤمنون","النور","الفرقان","الشعراء","النمل","القصص","العنكبوت","الروم",
"لقمان","السجدة","الأحزاب","سبأ","فاطر","يس","الصافات","ص","الزمر","غافر",
"فصلت","الشورى","الزخرف","الدخان","الجاثية","الأحقاف","محمد","الفتح","الحجرات","ق",
"الذاريات","الطور","النجم","القمر","الرحمن","الواقعة","الحديد","المجادلة","الحشر","الممتحنة",
"الصف","الجمعة","المنافقون","التغابن","الطلاق","التحريم","الملك","القلم","الحاقة","المعارج",
"نوح","الجن","المزمل","المدثر","القيامة","الإنسان","المرسلات","النبأ","النازعات","عبس",
"التكوير","الانفطار","المطففين","الانشقاق","البروج","الطارق","الأعلى","الغاشية","الفجر","البلد",
"الشمس","الليل","الضحى","الشرح","التين","العلق","القدر","البينة","الزلزلة","العاديات",
"القارعة","التكاثر","العصر","الهمزة","الفيل","قريش","الماعون","الكوثر","الكافرون","النصر",
"المسد","الإخلاص","الفلق","الناس"
];
const EXPECTED_AYAHS = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
const state = { surahs: [], selected: null, query: "", script: "uthmani", tajweedEnabled: false, tajweedBySurah: new Map(), tajweedLoading: new Set(), reciter: "Minshawy_Murattal_128kbps", practiceAyah: 1, practiceSurah: null, practiceWords: [], practiceRecorder: null, practiceIndex: 0, fontSize: 33, audioAyah: null, audioSurah: null, pageNumber: 1, pageAyahKeys: [], pageVerses: [], pageRequestId: 0, surahRequestId: 0, repeatTarget: 1, repeatRemaining: 1 };
const WIRD_SESSION = window.TAJWEED_WIRD_SESSION || null;
function isWirdVerse(surah, ayah) {
  if (!WIRD_SESSION || WIRD_SESSION.invalid) return true;
  const before = (s,a) => EXPECTED_AYAHS.slice(0,s-1).reduce((sum,n)=>sum+n,0)+a;
  const value = before(Number(surah),Number(ayah));
  return value >= before(WIRD_SESSION.startSurah,WIRD_SESSION.startAyah) && value <= before(WIRD_SESSION.endSurah,WIRD_SESSION.endAyah);
}
const $ = id => document.getElementById(id);

function showUnavailable(message) {
  const root = $("readingContent");
  root.replaceChildren();
  const box = document.createElement("div");
  box.className = "loading-state";
  box.innerHTML = '<div class="loading-symbol">۞</div><h3>القرآن الكريم</h3><p></p><small>لن نعرض نصًا قرآنيًا قبل التحقق من مصدره وسلامته.</small>';
  box.querySelector("p").textContent = message;
  root.append(box);
  $("readerStatus").textContent = "تعذر تحميل نص المصحف";
}

function parseCorpus(raw) {
  const records = [];
  for (const line of raw.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const first = line.indexOf("|");
    const second = line.indexOf("|", first + 1);
    if (first < 1 || second < 0) throw new Error("صيغة سطر غير صحيحة في ملف المصحف.");
    const surahId = Number(line.slice(0, first));
    const ayahNumber = Number(line.slice(first + 1, second));
    const text = line.slice(second + 1);
    if (!Number.isInteger(surahId) || !Number.isInteger(ayahNumber) || !text.trim()) {
      throw new Error("بيانات آية غير صالحة في ملف المصحف.");
    }
    records.push({ surahId, number: ayahNumber, text });
  }
  if (records.length !== 6236) throw new Error(`عدد الآيات غير مطابق: ${records.length} بدلًا من 6236.`);
  const surahs = SURAH_NAMES.map((name, index) => ({
    id: index + 1, name, verses: EXPECTED_AYAHS[index], ayahs: []
  }));
  let expectedSurah = 1, expectedAyah = 1;
  for (const record of records) {
    if (record.surahId !== expectedSurah || record.number !== expectedAyah) {
      throw new Error(`ترتيب الآيات غير صحيح عند السورة ${expectedSurah}، الآية ${expectedAyah}.`);
    }
    surahs[record.surahId - 1].ayahs.push({ number: record.number, text: record.text });
    expectedAyah++;
    if (expectedAyah > EXPECTED_AYAHS[expectedSurah - 1]) {
      expectedSurah++;
      expectedAyah = 1;
    }
  }
  if (surahs.some(s => s.ayahs.length !== s.verses)) throw new Error("عدد آيات إحدى السور لا يطابق العدد المعتمد.");
  return surahs;
}

function normalizeSurahSearch(value) {
  return String(value || "").normalize("NFKC").replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[^\u0621-\u064A0-9]/g, "").toLowerCase();
}

function renderSurahs() {
  const list = $("surahList"), select = $("surahSelect");
  list.replaceChildren();
  select.innerHTML = '<option value="">اختر السورة</option>';
  const q = normalizeSurahSearch(state.query);
  const filtered = state.surahs.filter(s =>
    !q || normalizeSurahSearch(s.name).includes(q) || String(s.id) === q
  );
  $("surahCount").textContent = !state.surahs.length ? "—" : filtered.length === state.surahs.length ? state.surahs.length + " سورة" : filtered.length + " من " + state.surahs.length;
  for (const s of state.surahs) {
    const option = document.createElement("option");
    option.value = s.id; option.textContent = s.name; select.append(option);
  }
  if (!filtered.length) {
    const empty = document.createElement("p"); empty.className = "muted";
    empty.textContent = "لا توجد نتائج مطابقة."; list.append(empty); return;
  }
  for (const s of filtered) {
    const button = document.createElement("button");
    button.className = "surah-item" + (state.selected === s.id ? " selected" : "");
    button.type = "button";
    button.innerHTML = '<span class="surah-number"></span><span class="surah-name"></span><span class="surah-meta"></span>';
    button.querySelector(".surah-number").textContent = s.id;
    button.querySelector(".surah-name").textContent = s.name;
    button.querySelector(".surah-meta").textContent = s.verses + " آية";
    button.addEventListener("click", () => selectSurah(s.id));
    list.append(button);
  }
}

// Align tajweed rule segments onto the displayed text without changing it.
// The markup plain text differs from the display text by a trailing space
// before the ayah-end marker (and occasionally by marks), so exact string
// equality rejected every verse. We align base letters with normalization
// and only color when coverage is high; displayed characters stay original.
function alignTajweedSegments(segments, expectedText) {
  const expected = String(expectedText || "");
  const plain = segments.map(seg => seg.text).join("");
  if (plain.trim() === expected.trim()) {
    // Trim-only difference: keep segments, drop outer whitespace.
    const out = segments.map(seg => ({ ...seg }));
    while (out.length && !out[0].text.trim()) out.shift();
    while (out.length && !out[out.length - 1].text.trim()) out.pop();
    if (out.length) {
      out[0] = { ...out[0], text: out[0].text.replace(/^\s+/, "") };
      out[out.length - 1] = { ...out[out.length - 1], text: out[out.length - 1].text.replace(/\s+$/, "") };
    }
    return out.filter(seg => seg.text);
  }
  const base = ch => {
    if (/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED\s]/.test(ch)) return "";
    return ch.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");
  };
  const plainChars = []; // {ch, rule}
  for (const seg of segments) for (const ch of seg.text) plainChars.push({ ch, rule: seg.rule || null });
  const P = plainChars.map((item, i) => ({ b: base(item.ch), i })).filter(item => item.b);
  const E = [...expected].map((ch, i) => ({ b: base(ch), i })).filter(item => item.b);
  if (!P.length || !E.length) return null;
  // LCS alignment on base letters (verses are short enough for DP).
  const dp = Array.from({ length: P.length + 1 }, () => new Uint16Array(E.length + 1));
  for (let i = P.length - 1; i >= 0; i--) for (let j = E.length - 1; j >= 0; j--) {
    dp[i][j] = P[i].b === E[j].b ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const coverage = dp[0][0] / E.length;
  if (coverage < 0.9) return null;
  const ruleAt = new Array(expected.length).fill(null);
  let i = 0, j = 0;
  while (i < P.length && j < E.length) {
    if (P[i].b === E[j].b) { ruleAt[E[j].i] = plainChars[P[i].i].rule; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
  }
  // Marks/diacritics inherit the rule of the preceding base letter.
  let lastRule = null;
  const out = [];
  [...expected].forEach((ch, idx) => {
    if (base(ch)) lastRule = ruleAt[idx];
    const rule = base(ch) ? ruleAt[idx] : lastRule;
    const prev = out[out.length - 1];
    if (prev && prev.rule === rule) prev.text += ch; else out.push({ text: ch, rule });
  });
  return out;
}
function tajweedFragment(markup, expectedText) {
  const template = document.createElement("template");
  template.innerHTML = markup;
  template.content.querySelectorAll(".end").forEach(node => node.remove());
  const allowed = new Set(["ham_wasl","laam_shamsiyah","silent","madda_normal","madda_permissible","madda_necessary","madda_obligatory","madda_6","ghunnah","idgham_ghunnah","idgham_no_ghunnah","idgham_wo_ghunnah","idgham_shafawi","ikhafa","ikhafa_shafawi","iqlab","qalqalah","qalaqah"]);
  const segments = [];
  const collect = (node, rule) => {
    if (node.nodeType === Node.TEXT_NODE) { if (node.nodeValue) segments.push({ text: node.nodeValue, rule }); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    let next = rule;
    if (node.tagName.toLowerCase() === "tajweed") next = [...node.classList].find(name => allowed.has(name)) || rule;
    for (const child of node.childNodes) collect(child, next);
  };
  for (const node of template.content.childNodes) collect(node, null);
  const aligned = alignTajweedSegments(segments, expectedText);
  if (!aligned) return null;
  const fragment = document.createDocumentFragment();
  for (const seg of aligned) {
    if (seg.rule) {
      const span = document.createElement("span");
      span.className = "tajweed-word " + seg.rule;
      span.textContent = seg.text;
      fragment.append(span);
    } else fragment.append(document.createTextNode(seg.text));
  }
  return fragment;
}

async function loadTajweed(surah) {
  if (state.script !== "uthmani") return;
  if (state.tajweedBySurah.has(surah.id) || state.tajweedLoading.has(surah.id)) return;
  state.tajweedLoading.add(surah.id);
  $("tajweedStatus").textContent = "جارٍ تحميل ألوان التجويد والتحقق من مطابقة النص…";
  try {
    const response = await fetch("https://api.quran.com/api/v4/quran/verses/uthmani_tajweed?chapter_number=" + surah.id);
    if (!response.ok) throw new Error("خدمة ألوان التجويد غير متاحة الآن.");
    const payload = await response.json();
    if (!Array.isArray(payload.verses) || payload.verses.length !== surah.verses) throw new Error("لم تكتمل بيانات التجويد لهذه السورة.");
    const annotated = new Map();
    for (const verse of payload.verses) {
      const parts = String(verse.verse_key || "").split(":").map(Number);
      if (parts[0] !== surah.id || !Number.isInteger(parts[1]) || !verse.text_uthmani_tajweed) continue;
      // Store every verse's markup; alignment is checked at render time
      // against the displayed text (only some ayahs are cached locally).
      annotated.set(parts[1], verse.text_uthmani_tajweed);
    }
    state.tajweedBySurah.set(surah.id, annotated);
    $("tajweedStatus").textContent = "ألوان أحكام التجويد مفعّلة في هذه السورة.";
  } catch (error) {
    $("tajweedStatus").textContent = error.message || "تعذر تحميل ألوان التجويد. يمكنك متابعة القراءة بالنص العثماني المعتاد.";
  } finally {
    state.tajweedLoading.delete(surah.id);
    if (state.selected === surah.id) renderAyahs(surah);
  }
}

function apiUrl(path, params = {}) {
  const url = new URL("https://api.quran.com/api/v4/" + path);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, String(value)));
  return url.toString();
}
async function apiJson(path, params = {}) {
  const response = await fetch(apiUrl(path, params), { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("خدمة بيانات القرآن غير متاحة الآن (" + response.status + ").");
  return response.json();
}
async function ensureSurahLoaded(surah) {
  if (surah.ayahs.length === surah.verses && surah.ayahs.every((item, index) => item.text && item.number === index + 1)) return;
  const textField = state.script === "simple" ? "text_uthmani_simple" : "text_uthmani";
  const verses = [];
  const pages = Math.ceil(surah.verses / 50);
  for (let page = 1; page <= pages; page++) {
    const payload = await apiJson("verses/by_chapter/" + surah.id, {
      fields: textField + ",page_number", per_page: 50, page
    });
    if (!Array.isArray(payload.verses)) throw new Error("لم تصل آيات سورة " + surah.name + " بصيغة صحيحة.");
    verses.push(...payload.verses);
  }
  if (verses.length !== surah.verses) {
    throw new Error("لم يكتمل تحميل سورة " + surah.name + "؛ لن نعرض نصًا ناقصًا.");
  }
  const parsed = verses.map((verse, index) => {
    const number = Number(verse.verse_number || String(verse.verse_key || "").split(":")[1]);
    const text = String(verse[textField] || "").trim();
    const pageNumber = Number(verse.page_number);
    if (number !== index + 1 || !text || !Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 604) {
      throw new Error("تعذر التحقق من ترتيب آيات سورة " + surah.name + ".");
    }
    return { number, text, pageNumber };
  });
  surah.ayahs = parsed;
}

// ---- Smart recitation word states (owned here so re-renders never wipe them) ----
const WORD_STATE_CLASSES = ["word-correct","word-likely","word-current","word-review","word-omitted","word-added","word-repeated","word-wrong"];
let smartWordStates = {};           // {"surah:ayah:wordIndex": status}
let smartHiddenRange = null;        // {surah, from, to} explicit memorization-test hiding only
let smartHiddenShowRecognized = false;
function wordKey(surah, ayah, wordIndex) { return surah + ":" + ayah + ":" + wordIndex; }
function applyWordStates(states, options = {}) {
  if (states && typeof states === "object") {
    smartWordStates = options.merge ? { ...smartWordStates, ...states } : { ...states };
  }
  document.querySelectorAll(".mushaf-word").forEach(node => {
    const key = wordKey(node.dataset.surah, node.dataset.ayah, node.dataset.wordIndex);
    // Core index counts the basmala inside ayah 1 (except surahs 1 and 9),
    // while the Mushaf display shows it as a separate heading: offset by 4.
    const basmalaOffset = Number(node.dataset.ayah) === 1 && ![1, 9].includes(Number(node.dataset.surah)) ? 4 : 0;
    const status = smartWordStates[key] || (basmalaOffset
      ? smartWordStates[wordKey(node.dataset.surah, node.dataset.ayah, Number(node.dataset.wordIndex) + basmalaOffset)]
      : undefined);
    node.classList.remove(...WORD_STATE_CLASSES, "word-test-hidden");
    if (status && WORD_STATE_CLASSES.includes("word-" + status)) node.classList.add("word-" + status);
    const inHidden = smartHiddenRange
      && Number(node.dataset.surah) === smartHiddenRange.surah
      && Number(node.dataset.ayah) >= smartHiddenRange.from
      && Number(node.dataset.ayah) <= smartHiddenRange.to;
    if (inHidden && !(smartHiddenShowRecognized && status === "correct")) node.classList.add("word-test-hidden");
    if (status) node.setAttribute("data-word-status", status); else node.removeAttribute("data-word-status");
  });
}
window.TAJWEED_APPLY_WORD_STATES = applyWordStates;
window.TAJWEED_SET_TEST_HIDDEN = (range, showRecognized) => {
  smartHiddenRange = range && Number.isInteger(range.surah) ? { surah: range.surah, from: range.from, to: range.to } : null;
  smartHiddenShowRecognized = !!showRecognized;
  applyWordStates();
};
window.TAJWEED_GET_WORD_STATES = () => ({ ...smartWordStates });

// Split an ayah into word spans without changing its text, diacritics or order.
// Tajweed-colored fragments keep their inner rule spans inside each word span;
// the recitation state class on the word span takes visual priority via CSS.
function appendAyahWords(parent, ayah, surahId) {
  const markup = state.script === "uthmani" && state.tajweedEnabled ? state.tajweedBySurah.get(surahId)?.get(ayah.number) : null;
  const colored = markup ? tajweedFragment(markup, ayah.text) : null;
  const segments = []; // {text, className|null}
  if (colored) {
    const walk = (node, className) => {
      node.childNodes.forEach(child => {
        if (child.nodeType === Node.TEXT_NODE) segments.push({ text: child.nodeValue, className });
        else if (child.nodeType === Node.ELEMENT_NODE) walk(child, child.className || className);
      });
    };
    walk(colored, null);
  } else {
    segments.push({ text: ayah.text, className: null });
  }
  const isPracticeAyah = state.practiceSurah === surahId && state.practiceAyah === ayah.number && state.practiceWords.length;
  let wordIndex = -1;
  let wordSpan = null;
  const openWord = () => {
    wordIndex++;
    wordSpan = document.createElement("span");
    wordSpan.className = "mushaf-word recitation-word";
    wordSpan.dataset.surah = String(surahId);
    wordSpan.dataset.ayah = String(ayah.number);
    wordSpan.dataset.wordIndex = String(wordIndex);
    wordSpan.dataset.practiceWord = String(wordIndex);
    if (isPracticeAyah) {
      const practiceWord = state.practiceWords[wordIndex];
      if (practiceWord && practiceWord.status && practiceWord.status !== "pending") wordSpan.classList.add("word-" + practiceWord.status);
    }
    parent.append(wordSpan);
  };
  for (const segment of segments) {
    for (const token of segment.text.split(/(\s+)/)) {
      if (!token) continue;
      if (/^\s+$/.test(token)) { parent.append(document.createTextNode(token)); wordSpan = null; continue; }
      if (!wordSpan) openWord();
      if (segment.className) {
        const inner = document.createElement("span");
        inner.className = segment.className;
        inner.textContent = token;
        wordSpan.append(inner);
      } else {
        wordSpan.append(document.createTextNode(token));
      }
    }
  }
  parent.append(document.createTextNode(" "));
}

function renderAyahs() {
  const root = $("readingContent");
  root.replaceChildren();
  const groups = [];
  for (const verse of state.pageVerses) {
    let group = groups[groups.length - 1];
    if (!group || group.surah.id !== verse.surahId) {
      group = { surah: state.surahs[verse.surahId - 1], ayahs: [] };
      groups.push(group);
    }
    group.ayahs.push(verse);
  }
  for (const group of groups) {
    if (group.ayahs[0].number === 1) {
      const heading = document.createElement("div");
      heading.className = "surah-heading";
      const title = document.createElement("h3");
      title.textContent = "سُورَةُ " + group.surah.name;
      const subtitle = document.createElement("p");
      subtitle.textContent = group.surah.verses + " آية";
      heading.append(title, subtitle);
      root.append(heading);
      if (group.surah.id !== 1 && group.surah.id !== 9) {
        const basmala = document.createElement("div");
        basmala.className = "page-basmala";
        basmala.textContent = "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ";
        root.append(basmala);
      }
    }
    const text = document.createElement("div");
    text.className = "ayah-text";
    for (const ayah of group.ayahs) {
      const span = document.createElement("span");
      span.className = "ayah" + (state.audioAyah === ayah.number && state.audioSurah === group.surah.id ? " audio-current" : "");
      span.dataset.ayah = String(ayah.number);
      span.dataset.surah = String(group.surah.id);
      span.setAttribute("role", "button");
      span.setAttribute("tabindex", "0");
      span.setAttribute("aria-label", "استمع إلى سورة " + group.surah.name + " الآية " + ayah.number);
      span.addEventListener("click", () => {
        state.selected = group.surah.id;
        $("surahSelect").value = String(group.surah.id);
        renderSurahs();
        playAyah(ayah.number);
      });
      span.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); span.click(); }
      });
      appendAyahWords(span, ayah, group.surah.id);
      const marker = document.createElement("span");
      marker.className = "ayah-marker";
      marker.setAttribute("aria-label", "تفسير سورة " + group.surah.name + " الآية " + ayah.number);
      marker.title = "اضغط لتفسير الآية";
      marker.textContent = "۞" + ayah.number + " ";
      span.append(marker);
      text.append(span);
    }
    root.append(text);
  }
  const first = state.pageVerses[0];
  const last = state.pageVerses[state.pageVerses.length - 1];
  $("currentLocation").textContent = "صفحة " + state.pageNumber;
  $("mushafEdition").textContent = first ? "سورة " + state.surahs[first.surahId - 1].name + (first.juzNumber ? " · الجزء " + first.juzNumber : "") : "مصحف المدينة";
  $("readerStatus").textContent = first && last
    ? "صفحة " + state.pageNumber + " من 604 · " + state.pageVerses.length + " آية"
    : "لا توجد آيات لهذه الصفحة";
  $("readingContent").style.setProperty("--quran-font-size", state.fontSize + "px");
  $("prevSurah").disabled = WIRD_SESSION ? state.pageNumber <= WIRD_SESSION.startPage : state.pageNumber <= 1;
  $("nextSurah").disabled = WIRD_SESSION ? state.pageNumber >= WIRD_SESSION.endPage : state.pageNumber >= 604;
  $("pageJump").value = String(state.pageNumber);
  applyWordStates();
  window.dispatchEvent(new CustomEvent("tajweed-rendered", { detail: { pageNumber: state.pageNumber, verses: state.pageVerses.map(v => v.surahId + ":" + v.number) } }));
}
async function loadMushafPage(page) {
  const requested = Math.round(Number(page) || 1);
  if (WIRD_SESSION?.invalid) return;
  if (WIRD_SESSION && (requested < WIRD_SESSION.startPage || requested > WIRD_SESSION.endPage)) {
    $("readerStatus").textContent = "هذا الورد محدد بالصفحات " + WIRD_SESSION.startPage + " إلى " + WIRD_SESSION.endPage + " فقط.";
    return;
  }
  const target = Math.max(1, Math.min(604, requested));
  const requestId = ++state.pageRequestId;
  $("readerStatus").textContent = "جارٍ تحميل الصفحة " + target + "…";
  $("prevSurah").disabled = true;
  $("nextSurah").disabled = true;
  try {
    const textField = state.script === "simple" ? "text_uthmani_simple" : "text_uthmani";
    const payload = await apiJson("verses/by_page/" + target, {
      fields: textField + ",page_number,juz_number,hizb_number", per_page: 50
    });
    if (requestId !== state.pageRequestId) return;
    if (!Array.isArray(payload.verses) || !payload.verses.length) throw new Error("لم تصل آيات الصفحة المطلوبة.");
    const verses = payload.verses.map(verse => {
      const parts = String(verse.verse_key || "").split(":").map(Number);
      const number = Number(verse.verse_number || parts[1]);
      const text = String(verse[textField] || "").trim();
      if (parts.length !== 2 || !Number.isInteger(parts[0]) || !Number.isInteger(number) || !text) {
        throw new Error("بيانات الصفحة غير مكتملة؛ أوقفنا العرض حفاظًا على سلامة النص.");
      }
      const chapter = state.surahs[parts[0] - 1];
      if (!chapter) throw new Error("رقم السورة الوارد من المصدر غير صالح.");
      const cached = chapter.ayahs.find(item => item.number === number);
      if (cached && cached.text !== text) throw new Error("اختلف نص الصفحة عن النص الذي تم التحقق منه للسورة؛ لم نعرض الصفحة.");
      if (!cached) chapter.ayahs.push({ number, text, pageNumber: Number(verse.page_number) || target });
      return {
        surahId: parts[0], number, text,
        pageNumber: Number(verse.page_number) || target,
        juzNumber: Number(verse.juz_number) || null,
        hizbNumber: Number(verse.hizb_number) || null
      };
    });
    state.pageNumber = target;
    state.pageVerses = verses;
    state.pageAyahKeys = verses.map(item => item.surahId + ":" + item.number);
    state.selected = verses[0].surahId;
    recordPageVisit(target);
    $("surahSelect").value = String(state.selected);
    const selectedChapter = state.surahs[state.selected - 1];
    if (state.practiceSurah !== state.selected || !selectedChapter.ayahs.some(item => item.number === state.practiceAyah)) {
      state.practiceAyah = verses.find(item => item.surahId === state.selected)?.number || 1;
      preparePracticeAyah();
    }
    renderSurahs();
    renderAyahs();
    if (state.tajweedEnabled && state.script === "uthmani") {
      const ids = [...new Set(verses.map(item => item.surahId))];
      for (const id of ids) loadTajweed(state.surahs[id - 1]);
    }
    $("bookmarkState").textContent = "♡ حفظ موضع القراءة";
  } catch (error) {
    if (requestId === state.pageRequestId) {
      $("readerStatus").textContent = error.message || "تعذر تحميل الصفحة.";
      $("prevSurah").disabled = WIRD_SESSION ? target <= WIRD_SESSION.startPage : target <= 1;
      $("nextSurah").disabled = WIRD_SESSION ? target >= WIRD_SESSION.endPage : target >= 604;
    }
  }
}
window.TAJWEED_LOAD_PAGE = loadMushafPage;
async function selectSurah(id) {
  const surah = state.surahs.find(item => item.id === Number(id));
  if (!surah) return;
  const requestId = ++state.surahRequestId;
  stopPractice();
  if (state.selected !== surah.id) stopRecitation();
  state.selected = surah.id;
  state.pageVerses = [];
  state.pageAyahKeys = [];
  $("surahSelect").value = String(surah.id);
  $("currentLocation").textContent = surah.name;
  $("readerStatus").textContent = "جارٍ فتح سورة " + surah.name + "…";
  $("readingContent").innerHTML = '<div class="loading-state"><div class="loading-symbol">۞</div><h3>سورة ' + surah.name + '</h3><p>جارٍ تحميل النص والتحقق من ترتيب الآيات…</p></div>';
  try {
    await ensureSurahLoaded(surah);
    if (requestId !== state.surahRequestId) return;
    state.practiceAyah = 1;
    preparePracticeAyah();
    const firstPage = surah.ayahs[0]?.pageNumber;
    if (!Number.isInteger(firstPage)) throw new Error("بيانات صفحة بداية السورة غير متاحة.");
    await loadMushafPage(firstPage);
    if (requestId === state.surahRequestId) {
      state.selected = surah.id;
      $("surahSelect").value = String(surah.id);
      state.practiceAyah = 1;
      preparePracticeAyah();
      renderSurahs();
    }
  } catch (error) {
    if (requestId === state.surahRequestId) showUnavailable(error.message || "تعذر تحميل سورة " + surah.name + ".");
  }
}
$("searchInput").addEventListener("input", event => {
  state.query = event.target.value.trim();
  renderSurahs();
});
$("surahSelect").addEventListener("change", event => selectSurah(event.target.value));
$("scriptSelect").addEventListener("change", async event => {
  const nextScript = event.target.value === "simple" ? "simple" : "uthmani";
  if (nextScript === state.script) return;
  const previousSurah = state.selected || 1;
  const previousPage = state.pageNumber;
  state.script = nextScript;
  state.surahs.forEach(surah => { surah.ayahs = []; });
  state.pageVerses = [];
  state.tajweedEnabled = false;
  $("tajweedToggle").checked = false;
  $("tajweedToggle").disabled = nextScript === "simple";
  $("tajweedLegend").hidden = true;
  $("tajweedStatus").textContent = nextScript === "simple"
    ? "الرسم المبسط لا يدعم ألوان التجويد في هذه النسخة."
    : "يمكنك تفعيل ألوان أحكام التجويد أثناء القراءة.";
  await selectSurah(previousSurah);
  if (previousPage !== state.pageNumber) await loadMushafPage(previousPage);
});
async function loadQuran() {
  state.surahs = SURAH_NAMES.map((name, index) => ({
    id: index + 1, name, verses: EXPECTED_AYAHS[index], ayahs: []
  }));
  renderSurahs();
  $("readerStatus").textContent = "جاهز لتحميل المصحف من مصدره النصي.";
  if (WIRD_SESSION?.invalid) {
    $("readerStatus").textContent = "رابط الورد غير صالح. ارجع إلى حياتي وافتح الورد من جديد.";
    return;
  }
  if (WIRD_SESSION) {
    await loadMushafPage(WIRD_SESSION.startPage);
    renderBookmarks();
    updateReadingProgress();
    return;
  }
  let position = null;
  try { position = JSON.parse(localStorage.getItem("tajweed-last-position") || "null"); } catch {}
  let legacyBookmark = null;
  try { legacyBookmark = JSON.parse(localStorage.getItem("tajweed-bookmark") || "null"); } catch {}
  const resumeLink = $("continueReading");
  const resumePage = Number(position?.page || legacyBookmark?.page);
  if (resumeLink) resumeLink.hidden = !(Number.isInteger(resumePage) && resumePage >= 1 && resumePage <= 604);
  const savedSurah = Number(position?.surah || legacyBookmark?.surah || legacyBookmark || 1);
  await selectSurah(Math.min(114, Math.max(1, savedSurah)));
  const savedPage = Number(position?.page || legacyBookmark?.page);
  if (Number.isInteger(savedPage) && savedPage >= 1 && savedPage <= 604) await loadMushafPage(savedPage);
  renderBookmarks();
  updateReadingProgress();
}

function setTheme(dark) {
  document.body.classList.toggle("dark", dark);
  $("themeToggle").textContent = dark ? "☀" : "◐";
  $("themeToggle").setAttribute("aria-label", dark ? "تفعيل الثيم الفاتح" : "تفعيل الثيم الأسود");
  try { localStorage.setItem("tajweed-theme", dark ? "dark" : "light"); } catch {}
}
try { setTheme(localStorage.getItem("tajweed-theme") === "dark"); } catch { setTheme(false); }

const COLOR_THEMES = new Set(["green", "blue", "red", "yellow"]);
function setColorTheme(theme) {
  const selected = COLOR_THEMES.has(theme) ? theme : "blue";
  document.body.dataset.colorTheme = selected;
  $("colorThemeSelect").value = selected;
  try { localStorage.setItem("tajweed-color-theme", selected); } catch {}
}
try { setColorTheme(localStorage.getItem("tajweed-color-theme") || "blue"); }
catch { setColorTheme("blue"); }
$("colorThemeSelect").addEventListener("change", event => setColorTheme(event.target.value));

$("themeToggle").addEventListener("click", () => setTheme(!document.body.classList.contains("dark")));
function setReaderFontSize(size) {
  state.fontSize = Math.max(24, Math.min(42, Number(size) || 33));
  $("readingContent").style.setProperty("--quran-font-size", state.fontSize + "px");
  try { localStorage.setItem("tajweed-reader-font-size", String(state.fontSize)); } catch {}
}
try { setReaderFontSize(Number(localStorage.getItem("tajweed-reader-font-size")) || 33); } catch { setReaderFontSize(33); }
$("fontDecrease").addEventListener("click", () => setReaderFontSize(state.fontSize - 2));
$("fontIncrease").addEventListener("click", () => setReaderFontSize(state.fontSize + 2));
$("fullscreenReader").addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) await $("mushafPanel").requestFullscreen();
    else await document.exitFullscreen();
  } catch { $("readerStatus").textContent = "وضع ملء الشاشة غير متاح في هذا المتصفح."; }
});
$("playSurahAudio").addEventListener("click", () => playAyah(WIRD_SESSION && state.selected === WIRD_SESSION.startSurah ? WIRD_SESSION.startAyah : 1));
document.addEventListener("keydown", event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(document.activeElement?.tagName)) return;
  if (event.key === "PageDown" && state.pageNumber < 604) { event.preventDefault(); loadMushafPage(state.pageNumber + 1); }
  if (event.key === "PageUp" && state.pageNumber > 1) { event.preventDefault(); loadMushafPage(state.pageNumber - 1); }
});
const navSections = ["home", "reader", "tajweedTools", "recitation", "practice"].map(id => $(id)).filter(Boolean);
if ("IntersectionObserver" in window) {
  const navObserver = new IntersectionObserver(entries => {
    const visible = entries.filter(entry => entry.isIntersecting).sort((a,b) => b.intersectionRatio-a.intersectionRatio)[0];
    if (!visible) return;
    document.querySelectorAll(".top-nav a").forEach(link => link.classList.toggle("active", link.getAttribute("href") === "#" + visible.target.id));
  }, { rootMargin: "-20% 0px -65% 0px", threshold: [0, .2, .5] });
  navSections.forEach(section => navObserver.observe(section));
}
$("tajweedToggle").addEventListener("change", async event => {
  state.tajweedEnabled = event.target.checked;
  $("tajweedLegend").hidden = !state.tajweedEnabled;
  if (!state.tajweedEnabled) {
    $("tajweedStatus").textContent = "تم إيقاف ألوان التجويد؛ النص العثماني الأصلي معروض كما هو.";
    if (state.selected) renderAyahs(state.surahs[state.selected - 1]);
    return;
  }
  if (state.selected) await loadTajweed(state.surahs[state.selected - 1]);
});
function readBookmarks() {
  try {
    const saved = JSON.parse(localStorage.getItem("tajweed-bookmarks") || "[]");
    return Array.isArray(saved) ? saved.filter(item => Number.isInteger(item.page) && item.page >= 1 && item.page <= 604).slice(0, 20) : [];
  } catch { return []; }
}
function renderBookmarks() {
  const select = $("bookmarksSelect");
  if (!select) return;
  select.replaceChildren(new Option("المواضع المحفوظة", ""));
  readBookmarks().forEach(item => select.add(new Option(item.label || ("صفحة " + item.page), item.id)));
}
$("bookmarkState").addEventListener("click", () => {
  if (!state.selected) return;
  const bookmarks = readBookmarks();
  const existing = bookmarks.find(item => item.page === state.pageNumber);
  if (existing) {
    $("bookmarkState").textContent = "العلامة محفوظة بالفعل";
    renderBookmarks();
    $("bookmarksSelect").value = existing.id;
    $("deleteBookmark").disabled = false;
    return;
  }
  const id = String(Date.now()) + "-" + state.pageNumber;
  const name = state.surahs[state.selected - 1]?.name || "القرآن";
  bookmarks.unshift({ id, page: state.pageNumber, surah: state.selected, label: "صفحة " + state.pageNumber + " · " + name, createdAt: new Date().toISOString() });
  try {
    localStorage.setItem("tajweed-bookmarks", JSON.stringify(bookmarks.slice(0, 20)));
    $("bookmarkState").textContent = "♥ تم حفظ العلامة";
    renderBookmarks();
    $("bookmarksSelect").value = id;
    $("deleteBookmark").disabled = false;
  } catch { $("bookmarkState").textContent = "تعذر حفظ العلامة"; }
});
$("bookmarksSelect").addEventListener("change", event => {
  const item = readBookmarks().find(bookmark => bookmark.id === event.target.value);
  $("deleteBookmark").disabled = !item;
  if (item) loadMushafPage(item.page);
});
$("deleteBookmark").addEventListener("click", () => {
  const selectedId = $("bookmarksSelect").value;
  if (!selectedId) return;
  const remaining = readBookmarks().filter(item => item.id !== selectedId);
  try {
    localStorage.setItem("tajweed-bookmarks", JSON.stringify(remaining));
    renderBookmarks();
    $("deleteBookmark").disabled = true;
    $("bookmarkState").textContent = "تم حذف العلامة";
  } catch {
    $("bookmarkState").textContent = "تعذر حذف العلامة";
  }
});
$("prevSurah").textContent = "الصفحة السابقة";
$("nextSurah").textContent = "الصفحة التالية";
$("prevSurah").addEventListener("click", () => state.pageNumber > 1 && loadMushafPage(state.pageNumber - 1));
$("nextSurah").addEventListener("click", () => state.pageNumber < 604 && loadMushafPage(state.pageNumber + 1));
$("goToPage").addEventListener("click", () => loadMushafPage($("pageJump").value));
$("pageJump").addEventListener("keydown", event => { if (event.key === "Enter") loadMushafPage($("pageJump").value); });

function localDayKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}
function readReadingStats() {
  try {
    const value = JSON.parse(localStorage.getItem("tajweed-reading-stats") || "{}");
    return { goal: Math.max(1, Math.min(20, Number(value.goal) || 3)), days: value.days && typeof value.days === "object" ? value.days : {} };
  } catch { return { goal: 3, days: {} }; }
}
function calculateReadingStreak(days) {
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  const todayKey = localDayKey(cursor);
  if (!Array.isArray(days[todayKey]) || !days[todayKey].length) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  for (let count = 0; count < 366; count++) {
    const key = localDayKey(cursor);
    if (!Array.isArray(days[key]) || !days[key].length) break;
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}
function updateReadingProgress() {
  const stats = readReadingStats();
  const today = stats.days[localDayKey()] || [];
  const unique = new Set(Object.values(stats.days).flat().filter(page => Number.isInteger(page) && page >= 1 && page <= 604));
  $("todayPages").textContent = String(today.length);
  $("visitedPages").textContent = String(unique.size);
  $("readingStreak").textContent = String(calculateReadingStreak(stats.days));
  $("dailyGoal").value = String(stats.goal);
  $("dailyProgress").max = stats.goal;
  $("dailyProgress").value = Math.min(today.length, stats.goal);
  $("dailyGoalText").textContent = today.length >= stats.goal ? "أحسنت، حققت هدف اليوم" : "باقي " + (stats.goal - today.length) + " صفحة لتحقيق هدفك";
}
function recordPageVisit(page) {
  try {
    const stats = readReadingStats();
    const key = localDayKey();
    const visited = new Set(Array.isArray(stats.days[key]) ? stats.days[key] : []);
    visited.add(page);
    stats.days[key] = [...visited].sort((a, b) => a - b);
    const keys = Object.keys(stats.days).sort();
    keys.slice(0, Math.max(0, keys.length - 90)).forEach(oldKey => delete stats.days[oldKey]);
    localStorage.setItem("tajweed-reading-stats", JSON.stringify(stats));
    localStorage.setItem("tajweed-last-position", JSON.stringify({ surah: state.selected, page }));
  } catch {}
  updateReadingProgress();
}
$("dailyGoal").addEventListener("change", event => {
  const stats = readReadingStats();
  stats.goal = Math.max(1, Math.min(20, Number(event.target.value) || 3));
  try { localStorage.setItem("tajweed-reading-stats", JSON.stringify(stats)); } catch {}
  updateReadingProgress();
});

function normalizeArabicWord(word) {
  return String(word || "").normalize("NFKC").replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/ة/g, "ه").replace(/ء/g, "").replace(/[^\u0621-\u064A]/g, "");
}
function currentPracticeAyah() {
  const surah = state.surahs.find(item => item.id === state.selected);
  return surah?.ayahs.find(item => item.number === state.practiceAyah) || surah?.ayahs[0] || null;
}
function practiceWordsFromAyah(ayah) {
  return ayah ? ayah.text.trim().split(/\s+/).filter(Boolean) : [];
}
function renderPracticeWords() {
  const target = $("practiceTarget");
  const words = state.practiceWords;
  if (!words.length) { target.textContent = "اختر سورة أولًا لبدء التسميع."; return; }
  target.replaceChildren();
  const hide = $("hidePracticeAyah").checked;
  words.forEach((word, index) => {
    const item = document.createElement("span");
    item.className = "practice-word";
    const status = word.status || "pending";
    if (status === "pending" && hide) {
      item.classList.add("word-hidden");
      item.textContent = "•••";
    } else {
      item.textContent = word.text;
      item.classList.add("word-" + status);
    }
    item.setAttribute("aria-label", status === "correct" ? "كلمة تم التعرف عليها" : status === "wrong" ? "اختلاف محتمل في الكلمة" : "كلمة لم يتم تسميعها بعد");
    target.append(item);
  });
}
function preparePracticeAyah() {
  const ayah = currentPracticeAyah();
  state.practiceAyah = ayah?.number || 1;
  state.practiceSurah = state.selected;
  state.practiceWords = practiceWordsFromAyah(ayah).map(text => ({text, status:"pending"}));
  state.practiceIndex = 0;
  renderPracticeWords();
  $("practiceStatus").textContent = ayah ? "جاهز لتسميع الآية " + ayah.number + " من سورة " + state.surahs[state.selected - 1].name + ". اضغط «ابدأ التسميع» لبدء الميكروفون." : "اختر سورة أولًا.";
  if (state.pageVerses.some(item => item.surahId === state.practiceSurah && item.number === state.practiceAyah)) renderAyahs();
}
function playPracticeErrorTone() {
  if (!$("practiceBeep").checked) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine"; oscillator.frequency.value = 220;
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.18);
    oscillator.connect(gain); gain.connect(context.destination);
    oscillator.start(); oscillator.stop(context.currentTime + 0.2);
    oscillator.onended = () => context.close();
  } catch {}
}
function applyPracticeTranscript(transcript, alternatives = []) {
  const candidates = [transcript, ...alternatives]
    .map(value => String(value || "").trim().split(/\s+/).filter(Boolean))
    .filter(words => words.length);
  if (!candidates.length) return;
  // Alternatives are competing hypotheses for the same audio, not extra words.
  // Choose the hypothesis that best follows the next expected Quran words.
  const scoreCandidate = words => {
    let cursor = state.practiceIndex, score = 0;
    for (const token of words) {
      const heard = normalizeArabicWord(token);
      if (!heard) continue;
      let found = -1;
      for (let offset = 0; offset <= Math.min(3, state.practiceWords.length - cursor - 1); offset++) {
        if (normalizeArabicWord(state.practiceWords[cursor + offset].text) === heard) { found = cursor + offset; break; }
      }
      if (found >= 0) { score += 5 - (found - cursor); cursor = found + 1; }
      else score -= 1;
    }
    return score;
  };
  const spoken = candidates.reduce((best, candidate) => scoreCandidate(candidate) > scoreCandidate(best) ? candidate : best);
  let changed = false;
  for (const token of spoken) {
    if (state.practiceIndex >= state.practiceWords.length) break;
    const heard = normalizeArabicWord(token);
    if (!heard) continue;
    const lookAhead = Math.min(3, state.practiceWords.length - state.practiceIndex - 1);
    let matchedAt = -1;
    for (let offset = 0; offset <= lookAhead; offset++) {
      if (normalizeArabicWord(state.practiceWords[state.practiceIndex + offset].text) === heard) {
        matchedAt = state.practiceIndex + offset; break;
      }
    }
    if (matchedAt >= 0) {
      while (state.practiceIndex < matchedAt) {
        state.practiceWords[state.practiceIndex++].status = "review";
        changed = true;
      }
      const expected = state.practiceWords[state.practiceIndex++];
      expected.status = "correct";
      expected.heard = token;
      changed = true;
    } else {
      const expected = state.practiceWords[state.practiceIndex++];
      expected.status = "wrong";
      expected.heard = token;
      playPracticeErrorTone();
      changed = true;
    }
  }
  if (changed) {
    renderPracticeWords();
    // Mirror word-by-word recognition in the original Mushaf line, not in a duplicate verse.
    document.querySelectorAll(".ayah[data-surah='" + state.practiceSurah + "'][data-ayah='" + state.practiceAyah + "'] [data-practice-word]").forEach(node => {
      const word = state.practiceWords[Number(node.dataset.practiceWord)];
      if (!word) return;
      node.classList.remove("word-pending", "word-correct", "word-wrong", "word-review");
      if (word.status && word.status !== "pending") node.classList.add("word-" + word.status);
      node.setAttribute("aria-label", word.status === "correct" ? "تم التعرف على الكلمة" : word.status === "wrong" ? "اختلاف محتمل في الكلمة" : "كلمة لم يتم تسميعها بعد");
    });
    const correct = state.practiceWords.filter(word => word.status === "correct").length;
    const wrong = state.practiceWords.filter(word => word.status === "wrong").length;
    const review = state.practiceWords.filter(word => word.status === "review").length;
    $("practiceStatus").textContent = "تمت مراجعة " + state.practiceIndex + " من " + state.practiceWords.length + " كلمة · مطابقة: " + correct + " · اختلاف محتمل: " + wrong + " · كلمات تحتاج مراجعة: " + review;
    if (state.practiceIndex >= state.practiceWords.length) { window.dispatchEvent(new CustomEvent("tajweed-practice-complete")); stopPractice("انتهى التسميع. راجع الكلمات المعلّمة؛ فقد يؤثر إسقاط كلمة أو دمجها في دقة المطابقة."); }
  }
}
const PRACTICE_SEGMENT_MS = 6500;

const ASR_API_URL = String(window.TAJWEED_ASR_API_URL || "").replace(/\/+$/, "");

async function transcribePracticeSegment(session, blob) {
  const apiUrl = ASR_API_URL;
  if (!apiUrl) throw new Error("محرك التسميع غير متصل حاليًا.");
  const form = new FormData();
  form.append("audio", blob, "recitation-audio");
  const response = await fetch(apiUrl + "/v1/transcribe", { method: "POST", body: form });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.detail || "تعذر على محرك التسميع معالجة التسجيل.");
  const transcript = String(payload.text || "").trim();
  if (!transcript) {
    $("practiceLiveTranscript").textContent = "لم يلتقط المحرك كلمات واضحة في هذا الجزء. واصل القراءة أو أعد الآية.";
    return;
  }
  $("practiceLiveTranscript").textContent = "تم التعرف: " + transcript;
  applyPracticeTranscript(transcript);
}

function finishPracticeSession(session, message) {
  if (state.practiceRecorder !== session) return;
  session.stream.getTracks().forEach(track => track.stop());
  state.practiceRecorder = null;
  $("startPractice").disabled = false;
  $("stopPractice").disabled = true;
  $("resetPractice").disabled = false;
  $("nextPracticeAyah").disabled = false;
  if (message) $("practiceStatus").textContent = message;
}

function startPracticeSegment(session) {
  if (session.stopped || state.practiceRecorder !== session) return;
  try {
    const mimeType = ["audio/webm;codecs=opus", "audio/mp4"].find(type =>
      window.MediaRecorder && MediaRecorder.isTypeSupported(type)
    );
    const recorder = mimeType
      ? new MediaRecorder(session.stream, { mimeType })
      : new MediaRecorder(session.stream);
    session.recorder = recorder;
    session.chunks = [];
    recorder.ondataavailable = event => {
      if (event.data && event.data.size) session.chunks.push(event.data);
    };
    recorder.onerror = () => stopPractice("حدث خطأ أثناء تسجيل الصوت. تحقق من الميكروفون ثم أعد المحاولة.");
    recorder.onstop = () => {
      const blob = new Blob(session.chunks, { type: recorder.mimeType || "audio/webm" });
      if (blob.size > 700) {
        session.uploadQueue = session.uploadQueue
          .then(() => transcribePracticeSegment(session, blob))
          .catch(error => {
            $("practiceLiveTranscript").textContent = error.message || "تعذر إرسال التسجيل إلى محرك التسميع.";
            $("practiceStatus").textContent = "تعذر التعرف على هذا الجزء. تحقق من رابط المحرك واتصال الإنترنت.";
          });
      }
      if (!session.stopped) {
        startPracticeSegment(session);
      } else {
        session.uploadQueue.finally(() => finishPracticeSession(
          session,
          session.stopMessage || "تم إيقاف التسميع."
        ));
      }
    };
    recorder.start();
    session.timer = setTimeout(() => {
      if (recorder.state === "recording") recorder.stop();
    }, PRACTICE_SEGMENT_MS);
  } catch {
    stopPractice("تعذر بدء تسجيل الصوت في هذا المتصفح.");
  }
}

function stopPractice(message) {
  const session = state.practiceRecorder;
  if (!session) {
    $("startPractice").disabled = false;
    $("stopPractice").disabled = true;
    if (message) $("practiceStatus").textContent = message;
    return;
  }
  session.stopped = true;
  session.stopMessage = message || "تم إيقاف التسميع.";
  clearTimeout(session.timer);
  $("stopPractice").disabled = true;
  $("practiceStatus").textContent = "جارٍ إرسال آخر جزء من التسجيل ومراجعته…";
  if (session.recorder && session.recorder.state === "recording") {
    session.recorder.stop();
  } else {
    session.uploadQueue.finally(() => finishPracticeSession(session, session.stopMessage));
  }
}

async function checkAsrAvailability() {
  const badge = $("asrAvailability");
  const button = $("startPractice");
  const setAvailability = ready => {
    window.TAJWEED_ASR_AVAILABLE = ready;
    window.dispatchEvent(new CustomEvent("tajweed-asr-availability", { detail: { ready } }));
  };
  if (!ASR_API_URL) {
    if (badge) badge.textContent = "التحقق من بديل المتصفح";
    if (button) button.disabled = true;
    setAvailability(false);
    return false;
  }
  try {
    const response = await fetch(ASR_API_URL + "/v1/health", { cache: "no-store" });
    const health = await response.json();
    const ready = response.ok && health.model_loaded === true;
    if (badge) badge.textContent = ready ? "محرك التسميع جاهز" : "المحرك لم يكتمل تحميله";
    if (button) button.disabled = !ready;
    setAvailability(ready);
    return ready;
  } catch {
    if (badge) badge.textContent = "تعذر الاتصال بمحرك التسميع";
    if (button) button.disabled = true;
    setAvailability(false);
    return false;
  }
}

async function startPractice() {
  if (!state.selected) { $("practiceStatus").textContent = "اختر سورة أولًا."; return; }
  if (!ASR_API_URL) {
    $("practiceStatus").textContent = "تعذر بدء تعرف المتصفح الصوتي هنا. أعد تحميل الصفحة، أو جرّب Chrome أو Edge حديثًا عبر HTTPS؛ ويمكنك أيضًا استخدام إخفاء الآية للمراجعة.";
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    $("practiceStatus").textContent = "المتصفح لا يدعم تسجيل الصوت المطلوب. جرّب Chrome أو Edge حديثًا عبر HTTPS.";
    return;
  }
  if (state.practiceRecorder) return;
  if (!state.practiceWords.length || state.practiceWords.every(word => word.status !== "pending")) preparePracticeAyah();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    const session = { stream, recorder: null, chunks: [], timer: null, stopped: false, stopMessage: "", uploadQueue: Promise.resolve() };
    state.practiceRecorder = session;
    $("startPractice").disabled = true;
    $("stopPractice").disabled = false;
    $("resetPractice").disabled = true;
    $("nextPracticeAyah").disabled = true;
    $("resetPractice").disabled = true;
    $("nextPracticeAyah").disabled = true;
    $("practiceStatus").textContent = "الميكروفون يعمل. اقرأ الآية؛ ستصل المقاطع تباعًا إلى محرك القرآن.";
    $("practiceLiveTranscript").textContent = "بانتظار أول نتيجة من المحرك القرآني…";
    startPracticeSegment(session);
  } catch (error) {
    $("practiceStatus").textContent = error?.name === "NotAllowedError"
      ? "لم تسمح باستخدام الميكروفون. اسمح للموقع بالوصول إليه من إعدادات المتصفح."
      : "تعذر فتح الميكروفون. تحقق من توصيله وصلاحيات المتصفح.";
  }
}

$("startPractice").addEventListener("click", startPractice);
$("stopPractice").addEventListener("click", () => stopPractice("تم إيقاف التسميع."));
$("hidePracticeAyah").addEventListener("change", renderPracticeWords);
$("resetPractice").addEventListener("click", () => {
  stopPractice();
  preparePracticeAyah();
  $("practiceLiveTranscript").textContent = "تمت إعادة الآية من البداية.";
});
$("nextPracticeAyah").addEventListener("click", () => {
  const surah = state.surahs.find(item => item.id === state.selected);
  if (!surah) return;
  stopPractice();
  state.practiceAyah = Math.min((state.practiceAyah || 1) + 1, surah.verses);
  preparePracticeAyah();
});
function audioFileUrl(surahId, ayahNumber) {
  const pad = value => String(value).padStart(3, "0");
  return "https://everyayah.com/data/" + state.reciter + "/" + pad(surahId) + pad(ayahNumber) + ".mp3";
}
function updateAudioStatus(message) { $("audioAyahStatus").textContent = message; }
function stopRecitation() {
  const audio = $("recitationAudio"); audio.pause(); audio.removeAttribute("src"); audio.load();
  state.audioAyah = null; state.audioSurah = null;
  $("playSelectedAyah").textContent = "تشغيل الآية";
  document.querySelectorAll(".ayah.audio-current").forEach(node => node.classList.remove("audio-current"));
}
async function playAyah(number, options = {}) {
  const surah = state.surahs.find(item => item.id === state.selected);
  if (!surah) return;
  try { await ensureSurahLoaded(surah); } catch (error) { updateAudioStatus(error.message || "تعذر تحميل الآية."); return; }
  const ayahNumber = Number(number);
  const ayah = surah.ayahs.find(item => item.number === ayahNumber);
  if (!ayah) return;
  if (WIRD_SESSION && (!isWirdVerse(surah.id, ayahNumber) || ayah.pageNumber < WIRD_SESSION.startPage || ayah.pageNumber > WIRD_SESSION.endPage)) {
    updateAudioStatus("الاستماع متاح داخل صفحات وردك المحددة فقط.");
    return;
  }
  if (Number.isInteger(ayah.pageNumber) && ayah.pageNumber !== state.pageNumber) await loadMushafPage(ayah.pageNumber);
  if (state.selected !== surah.id) {
    state.selected = surah.id;
    $("surahSelect").value = String(surah.id);
    renderSurahs();
  }
  const audio = $("recitationAudio");
  state.audioAyah = ayahNumber;
  state.audioSurah = surah.id;
  if (!options.preserveRepeat) state.repeatRemaining = state.repeatTarget;
  if (state.practiceSurah !== surah.id || state.practiceAyah !== ayahNumber) {
    stopPractice(); state.practiceAyah = ayahNumber; preparePracticeAyah();
  }
  renderAyahs(surah);
  const active = document.querySelector('.ayah[data-ayah="' + ayahNumber + '"][data-surah="' + surah.id + '"]');
  if (active) active.scrollIntoView({ behavior: "smooth", block: "nearest" });
  $("playSelectedAyah").textContent = "إعادة تشغيل الآية";
  updateAudioStatus("الآن: سورة " + surah.name + " · الآية " + ayahNumber);
  audio.pause(); audio.src = audioFileUrl(surah.id, ayahNumber); audio.load();
  try { await audio.play(); } catch { updateAudioStatus("تعذر بدء الصوت تلقائيًا. اضغط زر التشغيل داخل مشغل الصوت."); }
}
function moveAudioAyah(direction) {
  const surah = state.surahs.find(item => item.id === state.selected); if (!surah) return;
  const current = state.audioSurah === surah.id && state.audioAyah ? state.audioAyah : (WIRD_SESSION && surah.id === WIRD_SESSION.startSurah ? WIRD_SESSION.startAyah : 1);
  const next = current + direction; if (next < 1 || next > surah.verses || !isWirdVerse(surah.id,next)) return;
  playAyah(next);
}
const recitationToggle = $("toggleRecitationPanel");
const recitationBody = $("recitationBody");
recitationToggle.addEventListener("click", () => {
  const willOpen = recitationBody.hidden;
  recitationBody.hidden = !willOpen;
  recitationToggle.setAttribute("aria-expanded", String(willOpen));
  recitationToggle.textContent = willOpen ? "إخفاء المشغل −" : "فتح المشغل +";
});
try { state.reciter = localStorage.getItem("tajweed-reciter") || state.reciter; $("reciterSelect").value = state.reciter; } catch {}
$("repeatSelect").addEventListener("change", event => {
  state.repeatTarget = Math.max(0, Number(event.target.value) || 1);
  state.repeatRemaining = state.repeatTarget;
  updateAudioStatus(state.repeatTarget === 0 ? "تكرار الآية الحالية باستمرار." : "سيتم تكرار الآية " + state.repeatTarget + " مرة.");
});
$("reciterSelect").addEventListener("change", event => {
  state.reciter = event.target.value;
  try { localStorage.setItem("tajweed-reciter", state.reciter); } catch {}
  if (state.audioAyah && state.audioSurah === state.selected) playAyah(state.audioAyah);
  else updateAudioStatus("تم اختيار القارئ. اختر آية لبدء الاستماع.");
});
$("playSelectedAyah").addEventListener("click", () => playAyah(state.audioAyah || 1));
$("prevAyahAudio").addEventListener("click", () => moveAudioAyah(-1));
$("nextAyahAudio").addEventListener("click", () => moveAudioAyah(1));
$("recitationAudio").addEventListener("ended", () => {
  const surah = state.surahs.find(item => item.id === state.audioSurah);
  if (!surah) return;
  if (state.repeatTarget === 0 || state.repeatRemaining > 1) {
    if (state.repeatTarget > 0) state.repeatRemaining--;
    playAyah(state.audioAyah, { preserveRepeat: true });
  } else if (state.audioAyah < surah.verses && isWirdVerse(surah.id,state.audioAyah + 1)) {
    state.repeatRemaining = state.repeatTarget;
    playAyah(state.audioAyah + 1);
  } else updateAudioStatus(WIRD_SESSION ? "انتهت التلاوة ضمن حدود وردك." : "انتهت تلاوة سورة " + surah.name + ".");
});
$("recitationAudio").addEventListener("error", () => updateAudioStatus("تعذر تحميل هذا المقطع الصوتي. تحقق من الاتصال أو اختر قارئًا آخر."));
$("recitationAudio").addEventListener("play", () => { $("playSelectedAyah").textContent = "إعادة تشغيل الآية"; });
$("recitationAudio").addEventListener("pause", () => {
  if (!$("recitationAudio").ended && state.audioAyah) $("playSelectedAyah").textContent = "متابعة الآية";
});
loadQuran();
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {}));

checkAsrAvailability();


// Hooks used by smart-recitation.js; keeps page/audio ownership inside app.js.
window.TAJWEED_READER = {
  surahNames: SURAH_NAMES,
  expectedAyahs: EXPECTED_AYAHS,
  wirdSession: WIRD_SESSION,
  isWirdVerse,
  getState: () => ({
    pageNumber: state.pageNumber,
    selected: state.selected,
    pageVerses: state.pageVerses.map(v => ({ surahId: v.surahId, number: v.number, pageNumber: v.pageNumber })),
    practiceSurah: state.practiceSurah,
    practiceAyah: state.practiceAyah
  }),
  loadPage: loadMushafPage,
  cachedPageForAyah: (surah, ayah) => {
    const item = state.surahs[surah - 1]?.ayahs.find(entry => entry.number === ayah);
    const onPage = state.pageVerses.find(v => v.surahId === surah && v.number === ayah);
    return onPage ? state.pageNumber : (Number.isInteger(item?.pageNumber) ? item.pageNumber : null);
  },
  playAyahAt: async (surah, ayah, options = {}) => {
    if (!state.surahs[surah - 1]) return false;
    state.selected = surah;
    const select = $("surahSelect"); if (select) select.value = String(surah);
    renderSurahs();
    await playAyah(ayah, options);
    return true;
  },
  scrollToAyah: (surah, ayah) => {
    const node = document.querySelector('.ayah[data-surah="' + surah + '"][data-ayah="' + ayah + '"]');
    if (node) { node.scrollIntoView({ behavior: "smooth", block: "center" }); return true; }
    return false;
  }
};

// Hooks used by the Web Speech fallback (main practice + wird pages); ASR path unchanged.
window.TAJWEED_PRACTICE = {
  applyTranscript: applyPracticeTranscript,
  prepare: preparePracticeAyah,
  normalize: normalizeArabicWord,
  isComplete: () => state.practiceWords.length > 0 && state.practiceIndex >= state.practiceWords.length
};

/* Wird session page: reading + in-page voice recitation for a Hayati wird.
   Contract logic lives in wird-core.js; this file owns DOM, mic and storage. */
(() => {
  "use strict";
  const Core = window.WirdCore;
  const $ = id => document.getElementById(id);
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

  /* Theme (shared keys with index.html) */
  function setTheme(dark) {
    document.body.classList.toggle("dark", dark);
    $("themeToggle").textContent = dark ? "☀" : "◐";
    try { localStorage.setItem("tajweed-theme", dark ? "dark" : "light"); } catch {}
  }
  try { setTheme(localStorage.getItem("tajweed-theme") === "dark"); } catch { setTheme(false); }
  $("themeToggle").addEventListener("click", () => setTheme(!document.body.classList.contains("dark")));
  const COLOR_THEMES = new Set(["green", "blue", "red", "yellow"]);
  function setColorTheme(theme) {
    const selected = COLOR_THEMES.has(theme) ? theme : "blue";
    document.body.dataset.colorTheme = selected;
    $("colorThemeSelect").value = selected;
    try { localStorage.setItem("tajweed-color-theme", selected); } catch {}
  }
  try { setColorTheme(localStorage.getItem("tajweed-color-theme") || "blue"); } catch { setColorTheme("blue"); }
  $("colorThemeSelect").addEventListener("change", e => setColorTheme(e.target.value));

  const parsed = Core.parseWirdParams(window.location.search);
  if (!parsed.wird) {
    $("wirdError").hidden = false;
    return;
  }
  const wird = parsed.wird;
  const keys = Core.keysFor(wird);
  const extra = wird.mode === "extra";

  const state = {
    ayahs: [], flatWords: [], currentAyah: 0, pointer: 0,
    mode: "read", interacted: false, reachedEnd: false,
    completed: false, waitingAck: false, pending: null, confirmArmed: false,
    pageMapMatches: false, loaded: false,
    tajweedEnabled: false, tajweedByKey: new Map(), tajweedLoading: new Set()
  };

  /* Mushaf page map */
  const PAGE_STARTS = Array.isArray(window.TAJWEED_PAGE_STARTS) ? window.TAJWEED_PAGE_STARTS : [];
  const PAGE_MAP_VALID = PAGE_STARTS.length === 604 &&
    PAGE_STARTS[0]?.surah === 1 && PAGE_STARTS[0]?.ayah === 1 &&
    PAGE_STARTS[603]?.surah === 112 && PAGE_STARTS[603]?.ayah === 1 &&
    PAGE_STARTS.every((item, i, arr) => item && Number.isInteger(item.surah) &&
      item.surah >= 1 && item.surah <= 114 && Number.isInteger(item.ayah) &&
      item.ayah >= 1 && item.ayah <= Core.EXPECTED_AYAHS[item.surah - 1] &&
      (i === 0 || Core.verseOrder(item.surah, item.ayah) > Core.verseOrder(arr[i - 1].surah, arr[i - 1].ayah)));
  function pageForVerse(surah, ayah) {
    if (!PAGE_MAP_VALID) return null;
    const target = Core.verseOrder(surah, ayah);
    let low = 0, high = PAGE_STARTS.length - 1, found = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const item = PAGE_STARTS[mid];
      if (Core.verseOrder(item.surah, item.ayah) <= target) { found = mid; low = mid + 1; }
      else high = mid - 1;
    }
    return found + 1;
  }
  state.pageMapMatches = PAGE_MAP_VALID &&
    pageForVerse(wird.startSurah, wird.startAyah) === wird.startPage &&
    pageForVerse(wird.endSurah, wird.endAyah) === wird.endPage;

  /* ---------- summary ---------- */
  $("wirdApp").hidden = false;
  $("wirdKind").textContent = extra ? "ورد إضافي من حياتي" : "وردك من حياتي";
  $("wirdTitle").textContent = extra ? "وردك الإضافي" : "وردك اليوم";
  const pageCount = wird.endPage - wird.startPage + 1;
  $("wirdRangeLabel").textContent =
    "من سورة " + SURAH_NAMES[wird.startSurah - 1] + " آية " + wird.startAyah +
    " إلى سورة " + SURAH_NAMES[wird.endSurah - 1] + " آية " + wird.endAyah;
  $("wirdMetaLabel").textContent =
    (pageCount === 1 ? "صفحة واحدة" : pageCount + " صفحات") +
    " · صفحات المصحف " + wird.startPage + " – " + wird.endPage +
    (extra ? "" : " · تاريخ الورد " + wird.date);

  function totalAyahs() {
    return Core.verseOrder(wird.endSurah, wird.endAyah) -
      Core.verseOrder(wird.startSurah, wird.startAyah) + 1;
  }
  function currentPosition() {
    const a = state.ayahs[state.currentAyah];
    return a ? { surah: a.surah, ayah: a.ayah }
      : { surah: wird.startSurah, ayah: wird.startAyah };
  }

  function updateProgressUI() {
    const total = totalAyahs();
    const pos = currentPosition();
    const done = Math.max(1, Math.min(total,
      Core.verseOrder(pos.surah, pos.ayah) - Core.verseOrder(wird.startSurah, wird.startAyah) + 1));
    const pct = Math.round(done / total * 100);
    $("wirdProgressBar").style.width = pct + "%";
    $("wirdProgressTrack").setAttribute("aria-valuenow", String(pct));
    $("wirdProgressLabel").textContent =
      "موضعك الحالي: الآية " + done + " من " + total + " ضمن الورد" +
      (state.reachedEnd ? " · وصلت إلى نهاية الورد" : " · المتبقي حتى نهايته " + (total - done) + " آية");
    $("currentLocation").textContent =
      "سورة " + SURAH_NAMES[pos.surah - 1] + " · آية " + pos.ayah +
      (pageForVerse(pos.surah, pos.ayah) ? " · صفحة " + pageForVerse(pos.surah, pos.ayah) : "");
    $("readerStatus").textContent = "الآية " + done + " من " + total + " ضمن الورد";
    $("prevAyah").disabled = state.currentAyah <= 0;
    $("nextAyah").disabled = state.currentAyah >= state.ayahs.length - 1;
    updateFinishButton();
  }

  function updateFinishButton() {
    const btn = $("wirdFinishButton");
    if (state.completed) {
      btn.disabled = true; btn.textContent = "✓ تم إنهاء الورد"; return;
    }
    if (state.waitingAck) {
      btn.disabled = true; btn.textContent = "جارٍ انتظار تأكيد حياتي…"; return;
    }
    if (state.pending) {
      btn.disabled = false; btn.textContent = "إعادة إرسال تأكيد الإنهاء"; return;
    }
    if (!state.pageMapMatches) {
      btn.disabled = true; btn.textContent = "إنهاء الورد";
      btn.title = "تعذر التحقق من حدود صفحات المصحف؛ لن يتم تسجيل الإكمال.";
      return;
    }
    const canFinish = state.reachedEnd && state.interacted;
    btn.disabled = !canFinish;
    btn.textContent = state.confirmArmed ? "تأكيد الإنهاء؟ اضغط مرة أخرى" : "إنهاء الورد";
    btn.title = canFinish ? "وصلت إلى نهاية الورد؛ يمكنك إنهاؤه الآن."
      : "أكمل قراءة آيات الورد حتى آخر آية لتفعيل الإنهاء.";
  }

  function finishStatus(msg) { $("wirdFinishStatus").textContent = msg; }

  /* ---------- progress persistence ---------- */
  function saveProgress() {
    const pos = currentPosition();
    try {
      localStorage.setItem(keys.progress, JSON.stringify({
        surah: pos.surah, ayah: pos.ayah,
        reachedEnd: state.reachedEnd, updatedAt: Date.now()
      }));
    } catch {}
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(Core.progressPayload(wird, pos), Core.HAYATI_ORIGIN);
      }
    } catch {}
  }
  function savedPosition() {
    if (!wird.openAtStart) {
      try {
        const saved = JSON.parse(localStorage.getItem(keys.progress) || "null");
        if (saved && Core.inRange(wird, saved.surah, saved.ayah)) {
          return { surah: saved.surah, ayah: saved.ayah, reachedEnd: !!saved.reachedEnd };
        }
      } catch {}
      if (wird.resumeSurah && wird.resumeAyah && Core.inRange(wird, wird.resumeSurah, wird.resumeAyah)) {
        return { surah: wird.resumeSurah, ayah: wird.resumeAyah, reachedEnd: false };
      }
    }
    return { surah: wird.startSurah, ayah: wird.startAyah, reachedEnd: false };
  }

  function setCurrentAyah(index, opts = {}) {
    if (!state.ayahs.length) return;
    const clamped = Math.max(0, Math.min(state.ayahs.length - 1, index));
    const changed = clamped !== state.currentAyah;
    state.currentAyah = clamped;
    if (clamped >= state.ayahs.length - 1 && state.interacted) state.reachedEnd = true;
    state.ayahs.forEach((a, i) => a.el.classList.toggle("is-current-ayah", i === clamped));
    updateProgressUI();
    if (changed && state.interacted) saveProgress();
    if (opts.scroll) {
      state.ayahs[clamped].el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  /* ---------- corpus ---------- */
  function parseCorpus(raw) {
    const records = [];
    for (const line of raw.replace(/^\uFEFF/, "").split(/\r?\n/)) {
      if (!line || line.startsWith("#")) continue;
      const first = line.indexOf("|");
      const second = line.indexOf("|", first + 1);
      if (first < 1 || second < 0) throw new Error("صيغة سطر غير صحيحة في ملف المصحف.");
      const surah = Number(line.slice(0, first));
      const ayah = Number(line.slice(first + 1, second));
      const text = line.slice(second + 1);
      if (!Number.isInteger(surah) || !Number.isInteger(ayah) || !text.trim()) {
        throw new Error("بيانات آية غير صالحة في ملف المصحف.");
      }
      records.push({ surah, ayah, text });
    }
    if (records.length !== 6236) throw new Error("عدد الآيات غير مطابق: " + records.length + " بدلًا من 6236.");
    let expectedSurah = 1, expectedAyah = 1;
    for (const r of records) {
      if (r.surah !== expectedSurah || r.ayah !== expectedAyah) {
        throw new Error("ترتيب الآيات غير صحيح عند السورة " + expectedSurah + "، الآية " + expectedAyah + ".");
      }
      expectedAyah++;
      if (expectedAyah > Core.EXPECTED_AYAHS[expectedSurah - 1]) { expectedSurah++; expectedAyah = 1; }
    }
    return records;
  }

  function renderAyahs() {
    const root = $("readingContent");
    root.replaceChildren();
    const text = document.createElement("div");
    text.className = "ayah-text";
    let lastSurah = null, lastPage = null;
    state.flatWords = [];
    state.ayahs.forEach((a, ayahIdx) => {
      if (a.surah !== lastSurah) {
        const heading = document.createElement("div");
        heading.className = "surah-heading";
        const h = document.createElement("h3");
        h.textContent = "سُورَةُ " + SURAH_NAMES[a.surah - 1];
        const p = document.createElement("p");
        p.textContent = "آيات الورد من هذه السورة: " +
          state.ayahs.filter(x => x.surah === a.surah).length + " آية";
        heading.append(h, p);
        text.append(heading);
        lastSurah = a.surah;
      }
      const page = pageForVerse(a.surah, a.ayah);
      if (page && page !== lastPage) {
        const marker = document.createElement("div");
        marker.className = "page-number-marker";
        marker.textContent = "صفحة " + page;
        marker.setAttribute("aria-label", "بداية صفحة المصحف رقم " + page);
        text.append(marker);
        lastPage = page;
      }
      const span = document.createElement("span");
      span.className = "ayah wird-ayah";
      span.dataset.surah = String(a.surah);
      span.dataset.ayah = String(a.ayah);
      span.setAttribute("tabindex", "0");
      span.setAttribute("role", "button");
      span.setAttribute("aria-label", "سورة " + SURAH_NAMES[a.surah - 1] + " الآية " + a.ayah + " — اضغط لتحديد موضعك");
      a.el = span;
      a.words = a.text.split(/(\s+)/u).filter(part => part && !/^\s+$/u.test(part))
        .map(wordText => ({ text: wordText, state: "pending", el: null }));
      a.words.forEach((w, wordIdx) => {
        w.ayahIdx = ayahIdx;
        w.flatIdx = state.flatWords.length;
        state.flatWords.push(w);
      });
      renderAyahContent(a);
      const marker = document.createElement("span");
      marker.className = "ayah-marker";
      marker.textContent = "۞" + a.ayah + " ";
      span.append(marker);
      span.addEventListener("click", () => {
        state.interacted = true;
        setCurrentAyah(ayahIdx);
      });
      span.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          state.interacted = true;
          setCurrentAyah(ayahIdx);
        }
      });
      text.append(span, document.createTextNode(" "));
    });
    root.append(text);
  }

  function renderAyahContent(a) {
    const marker = a.el.querySelector(".ayah-marker");
    a.el.replaceChildren();
    const markup = state.mode === "read" && state.tajweedEnabled
      ? state.tajweedByKey.get(a.surah + ":" + a.ayah) : null;
    const colored = markup ? tajweedFragment(markup, a.text) : null;
    if (colored) {
      a.el.append(colored, document.createTextNode(" "));
    } else {
      a.words.forEach((w, i) => {
        const el = document.createElement("span");
        el.className = "wird-word" + (w.state !== "pending" ? " is-" + w.state : "") +
          (state.mode === "recite" && w.flatIdx === state.pointer ? " is-current" : "");
        el.textContent = w.text;
        el.title = state.mode === "recite" ? "اضغط لبدء التسميع من هذه الكلمة" : "";
        el.addEventListener("click", e => {
          if (state.mode !== "recite") return;
          e.stopPropagation();
          setPointer(w.flatIdx, true);
        });
        w.el = el;
        a.el.append(el, document.createTextNode(" "));
      });
    }
    if (marker) a.el.append(marker);
  }
  function renderAllAyahContent() { state.ayahs.forEach(renderAyahContent); }

  /* ---------- tajweed colors (exact-text verified, as in index) ---------- */
  function tajweedFragment(markup, expectedText) {
    const template = document.createElement("template");
    template.innerHTML = markup;
    template.content.querySelectorAll(".end").forEach(n => n.remove());
    if (template.content.textContent !== expectedText) return null;
    const fragment = document.createDocumentFragment();
    const allowed = new Set(["ham_wasl","laam_shamsiyah","silent","madda_normal","madda_permissible","madda_necessary","madda_obligatory","madda_6","ghunnah","idgham_ghunnah","idgham_no_ghunnah","idgham_shafawi","ikhafa","ikhafa_shafawi","iqlab","qalqalah","qalaqah"]);
    const copyNode = (node, parent) => {
      if (node.nodeType === Node.TEXT_NODE) { parent.append(document.createTextNode(node.nodeValue)); return; }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.tagName.toLowerCase() === "tajweed") {
        const rule = [...node.classList].find(name => allowed.has(name));
        if (rule) {
          const span = document.createElement("span");
          span.className = "tajweed-word " + rule;
          for (const child of node.childNodes) copyNode(child, span);
          parent.append(span);
          return;
        }
      }
      for (const child of node.childNodes) copyNode(child, parent);
    };
    for (const node of template.content.childNodes) copyNode(node, fragment);
    return fragment;
  }
  async function loadTajweed() {
    const surahs = [...new Set(state.ayahs.map(a => a.surah))];
    let colored = 0;
    for (const surah of surahs) {
      if (state.tajweedLoading.has(surah)) continue;
      state.tajweedLoading.add(surah);
      try {
        const res = await fetch("https://api.quran.com/api/v4/quran/verses/uthmani_tajweed?chapter_number=" + surah);
        if (!res.ok) throw new Error("خدمة ألوان التجويد غير متاحة الآن.");
        const payload = await res.json();
        if (!Array.isArray(payload.verses)) throw new Error("بيانات التجويد غير مكتملة.");
        for (const verse of payload.verses) {
          const parts = String(verse.verse_key || "").split(":").map(Number);
          const local = state.ayahs.find(a => a.surah === parts[0] && a.ayah === parts[1]);
          if (local && verse.text_uthmani_tajweed &&
              tajweedFragment(verse.text_uthmani_tajweed, local.text)) {
            state.tajweedByKey.set(parts[0] + ":" + parts[1], verse.text_uthmani_tajweed);
            colored++;
          }
        }
      } catch (error) {
        $("tajweedStatus").textContent =
          (error.message || "تعذر تحميل ألوان التجويد.") + " يمكنك متابعة القراءة بالنص العثماني المعتاد.";
      } finally {
        state.tajweedLoading.delete(surah);
      }
    }
    if (state.tajweedEnabled) {
      renderAllAyahContent();
      if (colored) {
        $("tajweedStatus").textContent =
          "تم تلوين " + colored + " من " + state.ayahs.length +
          " آية بعد المطابقة الحرفية مع النص؛ تُركت غير المتطابقة دون تلوين حفاظًا على النص." +
          (state.mode === "recite" ? " في وضع التسميع تظهر حالات الكلمات بدل ألوان الأحكام." : "");
      }
    }
  }
  $("tajweedToggle").addEventListener("change", e => {
    state.tajweedEnabled = e.target.checked;
    $("tajweedLegend").hidden = !state.tajweedEnabled;
    if (!state.tajweedEnabled) {
      $("tajweedStatus").textContent = "تم إيقاف ألوان التجويد؛ النص العثماني الأصلي معروض كما هو.";
      renderAllAyahContent();
      return;
    }
    $("tajweedStatus").textContent = "جارٍ تحميل ألوان التجويد والتحقق من مطابقة النص…";
    loadTajweed();
  });

  /* ---------- modes ---------- */
  function setMode(mode) {
    state.mode = mode;
    $("modeRead").classList.toggle("is-selected", mode === "read");
    $("modeRecite").classList.toggle("is-selected", mode === "recite");
    $("modeRead").setAttribute("aria-pressed", String(mode === "read"));
    $("modeRecite").setAttribute("aria-pressed", String(mode === "recite"));
    $("micPanel").hidden = mode !== "recite";
    if (mode === "read") mic.stop("manual");
    renderAllAyahContent();
    if (mode === "recite") mic.refreshSupport();
  }
  $("modeRead").addEventListener("click", () => setMode("read"));
  $("modeRecite").addEventListener("click", () => setMode("recite"));

  $("prevAyah").addEventListener("click", () => {
    state.interacted = true;
    setCurrentAyah(state.currentAyah - 1, { scroll: true });
  });
  $("nextAyah").addEventListener("click", () => {
    state.interacted = true;
    setCurrentAyah(state.currentAyah + 1, { scroll: true });
  });
  $("wirdResumeButton").addEventListener("click", () => {
    state.interacted = true;
    const pos = savedPosition();
    const idx = state.ayahs.findIndex(a => a.surah === pos.surah && a.ayah === pos.ayah);
    if (pos.reachedEnd) state.reachedEnd = true;
    setCurrentAyah(idx >= 0 ? idx : state.currentAyah, { scroll: true });
    saveProgress();
    finishStatus("يمكنك متابعة القراءة من آخر موضع محفوظ.");
  });

  /* Scrolling counts only after a real user gesture, so opening or
     refreshing the page can never by itself enable finishing. */
  ["wheel", "touchmove", "keydown"].forEach(name =>
    window.addEventListener(name, () => { state.interacted = true; }, { passive: true }));
  const observer = new IntersectionObserver(entries => {
    if (!state.interacted || state.completed) return;
    let furthest = -1;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const idx = state.ayahs.findIndex(a => a.el === entry.target);
      if (idx > furthest) furthest = idx;
    }
    if (furthest > state.currentAyah) setCurrentAyah(furthest);
    else if (furthest === state.ayahs.length - 1) setCurrentAyah(furthest);
  }, { threshold: 0.35 });

  /* ---------- completion: send once, wait ACK, pending-safe retry ---------- */
  let ackPollTimer = null, ackTimeoutTimer = null, confirmTimer = null;
  function clearAckTimers() {
    if (ackPollTimer) clearInterval(ackPollTimer);
    if (ackTimeoutTimer) clearTimeout(ackTimeoutTimer);
    ackPollTimer = ackTimeoutTimer = null;
  }
  function readPending() {
    try {
      const p = JSON.parse(localStorage.getItem(keys.pending) || "null");
      if (p && p.payload && p.payload.token === wird.token) return p;
    } catch {}
    return null;
  }
  function writePending(payload, attempts) {
    state.pending = { payload, attempts, sentAt: Date.now() };
    try { localStorage.setItem(keys.pending, JSON.stringify(state.pending)); } catch {}
    try { localStorage.setItem(keys.completionRequest, JSON.stringify(payload)); } catch {}
  }
  function clearPending() {
    state.pending = null;
    try { localStorage.removeItem(keys.pending); } catch {}
    try {
      const req = JSON.parse(localStorage.getItem(keys.completionRequest) || "null");
      if (req && req.token === wird.token) localStorage.removeItem(keys.completionRequest);
    } catch {}
  }
  function checkStoredAck() {
    try {
      const ack = JSON.parse(localStorage.getItem(keys.ack) || "null");
      if (Core.isAckFor(wird, ack)) { applyAck(ack); return true; }
    } catch {}
    return false;
  }
  function sendCompletion() {
    if (state.completed || state.waitingAck) return;
    const payload = state.pending ? state.pending.payload : Core.completionPayload(wird);
    const attempts = (state.pending ? state.pending.attempts : 0) + 1;
    writePending(payload, attempts);
    state.waitingAck = true;
    state.confirmArmed = false;
    updateFinishButton();
    finishStatus("جارٍ إرسال تأكيد الإكمال إلى حياتي وانتظار رده…");
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(payload, Core.HAYATI_ORIGIN);
      }
    } catch {}
    /* Same-origin localStorage request (written above) is the fallback path
       when the Hayati tab is not the opener; Hayati must dedupe by token. */
    clearAckTimers();
    if (checkStoredAck()) return;
    ackPollTimer = setInterval(checkStoredAck, 800);
    ackTimeoutTimer = setTimeout(() => {
      clearAckTimers();
      if (state.completed) return;
      state.waitingAck = false;
      updateFinishButton();
      finishStatus("لم يصل تأكيد حياتي بعد. إكمالك محفوظ كطلب معلّق على هذا الجهاز؛ " +
        "افتح حياتي ثم اضغط «إعادة إرسال تأكيد الإنهاء» — لن يتكرر التسجيل لأن الطلب يحمل نفس الرمز.");
    }, 15000);
  }
  function applyAck(data) {
    if (!Core.isAckFor(wird, data) || state.completed) return;
    clearAckTimers();
    state.waitingAck = false;
    if (data.ok) {
      state.completed = true;
      clearPending();
      mic.stop("manual");
      finishStatus(extra
        ? "ما شاء الله، أتممت وردك الإضافي وتم تسجيله في حياتي بنجاح."
        : "ما شاء الله، أتممت وردك اليوم وتم تسجيله في حياتي بنجاح.");
      $("wirdExitLink").textContent = "جارٍ الرجوع إلى حياتي…";
      updateFinishButton();
      setTimeout(() => window.location.assign(Core.HAYATI_URL), 1400);
    } else {
      clearPending();
      finishStatus(data.message || "تعذر حفظ الإكمال في حياتي. تحقق من حياتي ثم حاول مرة أخرى.");
      updateFinishButton();
    }
  }
  window.addEventListener("message", e => {
    if (e.origin !== Core.HAYATI_ORIGIN) return;
    applyAck(e.data);
  });
  window.addEventListener("storage", e => {
    if (e.key !== keys.ack || !e.newValue) return;
    try { applyAck(JSON.parse(e.newValue)); } catch {}
  });
  $("wirdFinishButton").addEventListener("click", () => {
    if (state.completed || state.waitingAck) return;
    if (state.pending) { sendCompletion(); return; }
    if (!state.pageMapMatches) {
      finishStatus("تعذر التحقق من حدود صفحات المصحف؛ لم يتم تسجيل الإكمال. أعد فتح الورد من حياتي.");
      return;
    }
    if (!state.reachedEnd || !state.interacted) {
      finishStatus("أكمل قراءة آيات الورد حتى آخر آية، وبعدها سيتاح لك زر الإنهاء.");
      return;
    }
    if (!state.confirmArmed) {
      state.confirmArmed = true;
      updateFinishButton();
      finishStatus("هل انتهيت فعلًا من قراءة وردك؟ اضغط الزر مرة أخرى للتأكيد.");
      clearTimeout(confirmTimer);
      confirmTimer = setTimeout(() => { state.confirmArmed = false; updateFinishButton(); }, 6000);
      return;
    }
    clearTimeout(confirmTimer);
    sendCompletion();
  });

  /* ---------- recitation pointer ---------- */
  function setPointer(index, resetFromHere) {
    state.pointer = Math.max(0, Math.min(state.flatWords.length, index));
    if (resetFromHere) {
      state.flatWords.forEach((w, i) => { if (i >= state.pointer) w.state = "pending"; });
    }
    state.interacted = true;
    renderAllAyahContent();
    updateMicButtons();
    const w = state.flatWords[Math.min(state.pointer, state.flatWords.length - 1)];
    if (w) setCurrentAyah(w.ayahIdx);
    if (state.pointer >= state.flatWords.length && state.flatWords.length) {
      state.reachedEnd = true;
      updateProgressUI();
      saveProgress();
    }
  }
  function applyMatchResult(result) {
    const affected = new Set();
    const mark = i => { if (state.flatWords[i]) affected.add(state.flatWords[i].ayahIdx); };
    mark(state.pointer);
    result.matched.forEach(i => { state.flatWords[i].state = "matched"; mark(i); });
    result.review.forEach(i => {
      if (state.flatWords[i].state !== "matched") state.flatWords[i].state = "review";
      mark(i);
    });
    state.pointer = result.index;
    mark(state.pointer);
    state.interacted = true;
    affected.forEach(idx => { if (state.ayahs[idx]) renderAyahContent(state.ayahs[idx]); });
    const w = state.flatWords[Math.min(state.pointer, state.flatWords.length - 1)];
    if (w) {
      setCurrentAyah(w.ayahIdx);
      w.el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (state.pointer >= state.flatWords.length) {
      state.reachedEnd = true;
      updateProgressUI();
      saveProgress();
      mic.stop("done");
      mic.setStatus("أتممت تسميع آيات الورد. راجع الكلمات الملوّنة بالأصفر إن وجدت، ثم اضغط «إنهاء الورد».");
    }
    updateMicButtons();
  }
  function updateMicButtons() {
    const done = state.pointer >= state.flatWords.length;
    $("micSkipWord").disabled = done || !state.loaded;
    $("micReset").disabled = !state.loaded || state.pointer === 0;
  }
  $("micSkipWord").addEventListener("click", () => {
    const w = state.flatWords[state.pointer];
    if (!w) return;
    w.state = "review";
    setPointer(state.pointer + 1, false);
    mic.setStatus("تم تخطي الكلمة ووُسمت للمراجعة. أكمل من الكلمة التالية.");
  });
  $("micReset").addEventListener("click", () => {
    state.flatWords.forEach(w => { w.state = "pending"; });
    setPointer(0, false);
    $("micTranscript").textContent = "";
    mic.setStatus("أعدنا التسميع إلى أول كلمة في الورد.");
  });
  $("micHideWords").addEventListener("change", e => {
    document.body.classList.toggle("mic-hide-unrevealed", e.target.checked);
  });

  /* ---------- microphone unit (single session, full cleanup) ---------- */
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = {
    recognition: null, stream: null, audioCtx: null, raf: 0,
    wantListening: false, starting: false, restarts: 0, silences: 0,
    setState(kind, label) {
      const el = $("micState");
      el.dataset.state = kind;
      el.textContent = label;
      const listening = kind === "listening" || kind === "starting";
      $("micToggle").setAttribute("aria-pressed", String(listening));
      $("micToggleLabel").textContent = listening ? "إيقاف التسميع" : "بدء التسميع";
      $("micToggle").classList.toggle("is-listening", listening);
    },
    setStatus(msg) { $("micStatus").textContent = msg; },
    refreshSupport() {
      if (!window.isSecureContext) {
        this.setState("error", "يحتاج اتصالًا آمنًا");
        this.setStatus("التعرف الصوتي يحتاج صفحة آمنة (HTTPS). أكمل بالقراءة اليدوية من وضع «قراءة».");
        $("micToggle").disabled = true;
        return false;
      }
      if (!SpeechRecognition) {
        this.setState("error", "غير مدعوم في هذا المتصفح");
        this.setStatus("هذا المتصفح لا يدعم التعرف الصوتي. جرّب Chrome أو Edge بإصدار حديث، أو أكمل بالقراءة اليدوية من وضع «قراءة».");
        $("micToggle").disabled = true;
        return false;
      }
      $("micToggle").disabled = false;
      return true;
    },
    async start() {
      if (this.wantListening || this.starting || this.recognition) return;
      if (!this.refreshSupport()) return;
      if (!state.loaded) {
        this.setStatus("جارٍ تجهيز آيات الورد؛ انتظر لحظة ثم اضغط «بدء التسميع».");
        return;
      }
      if (state.pointer >= state.flatWords.length) {
        this.setStatus("أتممت تسميع الورد بالفعل. يمكنك إعادة التسميع من البداية أو إنهاء الورد.");
        return;
      }
      this.starting = true;
      this.wantListening = true;
      this.restarts = 0;
      this.silences = 0;
      this.setState("starting", "جارٍ تشغيل الميكروفون…");
      this.setStatus("جارٍ طلب إذن الميكروفون…");
      /* getUserMedia first: clear permission/device errors + level meter.
         The stream is only analysed locally for the meter, never recorded. */
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          this.startMeter();
        } catch (error) {
          this.starting = false;
          this.wantListening = false;
          this.fail(error?.name === "NotFoundError" || error?.name === "OverconstrainedError"
            ? "لم نجد ميكروفونًا متصلًا بهذا الجهاز. وصّل ميكروفونًا ثم أعد المحاولة، أو أكمل بالقراءة اليدوية."
            : error?.name === "NotReadableError"
              ? "الميكروفون مشغول في تطبيق آخر. أغلق ما يستخدمه ثم أعد المحاولة."
              : "لم يُسمح باستخدام الميكروفون. اسمح للموقع بالوصول إليه من إعدادات المتصفح ثم اضغط «بدء التسميع» من جديد، أو أكمل بالقراءة اليدوية.");
          return;
        }
      }
      if (!this.wantListening) { this.cleanupStream(); this.starting = false; return; }
      this.startRecognition();
    },
    startMeter() {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx || !this.stream) return;
        this.audioCtx = new Ctx();
        const source = this.audioCtx.createMediaStreamSource(this.stream);
        const analyser = this.audioCtx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!this.stream) return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const v of data) { const d = (v - 128) / 128; sum += d * d; }
          const rms = Math.sqrt(sum / data.length);
          $("micLevel").style.width = Math.min(100, Math.round(rms * 320)) + "%";
          this.raf = requestAnimationFrame(tick);
        };
        tick();
      } catch { /* meter is optional; recognition continues without it */ }
    },
    cleanupStream() {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      if (this.stream) {
        this.stream.getTracks().forEach(t => { try { t.stop(); } catch {} });
        this.stream = null;
      }
      if (this.audioCtx) { this.audioCtx.close().catch(() => {}); this.audioCtx = null; }
      $("micLevel").style.width = "0%";
    },
    startRecognition() {
      if (!this.wantListening || this.recognition) return;
      const recognition = new SpeechRecognition();
      this.recognition = recognition;
      recognition.lang = "ar-SA";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 4;
      recognition.onstart = () => {
        this.starting = false;
        this.setState("listening", "جارٍ الاستماع");
        this.setStatus(navigator.onLine
          ? "أستمع إليك الآن. سمّع بالترتيب الطبيعي، ويمكنك الوقف ثم الإعادة."
          : "أنت غير متصل بالإنترنت؛ قد لا يعمل التعرف الصوتي. تحقق من الاتصال أو أكمل بالقراءة اليدوية.");
      };
      recognition.onresult = event => {
        this.restarts = 0;
        this.silences = 0;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const alternatives = Array.from(result).map(item => item.transcript || "");
          if (!result.isFinal) {
            $("micTranscript").textContent = alternatives[0] ? "أسمع: " + alternatives[0] : "";
            continue;
          }
          const expected = state.flatWords.map(w => w.text);
          let best = Core.chooseAlternative(expected, alternatives, state.pointer);
          /* The corpus prefixes surah-opening ayahs with the basmala; reciting
             with or without it are both accepted, never marked as an error. */
          const basmala = ["بسم", "الله", "الرحمن", "الرحيم"];
          let basmalaEnd = -1;
          for (let b = Math.max(0, state.pointer - 3); b <= state.pointer; b++) {
            if (basmala.every((word, i) => state.flatWords[b + i] &&
                Core.normalizeWord(state.flatWords[b + i].text) === word)) {
              basmalaEnd = b + 4;
              break;
            }
          }
          if (basmalaEnd > state.pointer) {
            const afterBasmala = Core.chooseAlternative(expected, alternatives, basmalaEnd);
            if (afterBasmala && (!best || afterBasmala.result.matched.length > best.result.matched.length)) {
              for (let i = state.pointer; i < basmalaEnd; i++) state.flatWords[i].state = "matched";
              best = afterBasmala;
            }
          }
          if (!best) continue;
          $("micTranscript").textContent = "سمعت: " + best.tokens.join(" ");
          if (best.result.unmatched.length && !best.result.matched.length) {
            this.setStatus("لم أطابق ما سمعته مع الكلمة الحالية. أعد نطقها بوضوح، أو اضغط الكلمة لبدء التسميع منها، أو تخطَّها للمراجعة.");
          } else if (best.result.review.length) {
            this.setStatus("تابعت معك، وبعض الكلمات وُسمت بالأصفر لتراجعها. أكمل التسميع.");
          } else {
            this.setStatus("أحسنت، أكمل التسميع.");
          }
          applyMatchResult(best.result);
          if (state.pointer >= state.flatWords.length) break;
        }
      };
      recognition.onerror = event => {
        const code = event.error || "";
        if (code === "no-speech") {
          this.silences++;
          this.setState("listening", "في انتظار الصوت");
          this.setStatus(this.silences >= 3
            ? "لم أسمع صوتًا منذ فترة. تحقق أن الميكروفون قريب وغير مكتوم، ثم اضغط «بدء التسميع» من جديد."
            : "لم أسمع صوتًا بعد. قرّب الميكروفون وسمّع بصوت واضح.");
          if (this.silences >= 3) this.stop("silence");
          return;
        }
        if (code === "aborted") {
          if (this.wantListening) {
            this.setStatus("توقف الاستماع فجأة. سأحاول الاستكمال…");
          }
          return; /* onend decides about restart */
        }
        if (code === "not-allowed" || code === "service-not-allowed") {
          this.fail("لم يُسمح باستخدام الميكروفون أو خدمة التعرف. اسمح للموقع بالوصول إلى الميكروفون من إعدادات المتصفح ثم أعد المحاولة، أو أكمل بالقراءة اليدوية.");
          return;
        }
        if (code === "audio-capture") {
          this.fail("لم نجد ميكروفونًا يعمل على هذا الجهاز. وصّل ميكروفونًا ثم أعد المحاولة، أو أكمل بالقراءة اليدوية.");
          return;
        }
        if (code === "network") {
          this.fail("انقطع اتصال خدمة التعرف الصوتي. تحقق من الإنترنت ثم اضغط «بدء التسميع» لإعادة المحاولة، أو أكمل بالقراءة اليدوية.");
          return;
        }
        if (code === "language-not-supported") {
          this.fail("خدمة التعرف في متصفحك لا تدعم العربية حاليًا. أكمل بالقراءة اليدوية من وضع «قراءة».");
          return;
        }
        this.fail("تعذر تشغيل التعرف الصوتي (" + code + "). أعد المحاولة، أو أكمل بالقراءة اليدوية.");
      };
      recognition.onend = () => {
        if (this.recognition !== recognition) return;
        this.recognition = null;
        this.starting = false;
        if (this.wantListening && state.pointer < state.flatWords.length) {
          this.restarts++;
          if (this.restarts > 8) {
            this.fail("توقف التعرف الصوتي مرات متتالية. اضغط «بدء التسميع» لإعادة المحاولة، أو أكمل بالقراءة اليدوية.");
            return;
          }
          setTimeout(() => this.startRecognition(), 300);
        }
      };
      try {
        recognition.start();
      } catch {
        this.recognition = null;
        this.fail("تعذر بدء الميكروفون. تحقق من إذن الميكروفون ثم أعد المحاولة.");
      }
    },
    fail(message) {
      this.wantListening = false;
      this.starting = false;
      const rec = this.recognition;
      this.recognition = null;
      if (rec) { rec.onend = null; rec.onerror = null; try { rec.abort(); } catch {} }
      this.cleanupStream();
      this.setState("error", "الميكروفون متوقف");
      this.setStatus(message);
    },
    stop(reason) {
      const wasListening = this.wantListening || this.recognition;
      this.wantListening = false;
      this.starting = false;
      const rec = this.recognition;
      this.recognition = null;
      if (rec) { rec.onend = null; rec.onerror = null; try { rec.stop(); } catch {} }
      this.cleanupStream();
      if (wasListening && reason === "manual") {
        this.setState("idle", "الميكروفون متوقف");
        this.setStatus("توقف التسميع. تقدمك في الكلمات محفوظ في هذه الصفحة، ويمكنك الاستكمال بضغط «بدء التسميع».");
      } else if (reason === "done") {
        this.setState("done", "اكتمل التسميع");
      } else if (reason === "silence") {
        this.setState("idle", "الميكروفون متوقف");
      }
    }
  };
  $("micToggle").addEventListener("click", () => {
    if (mic.wantListening || mic.recognition) mic.stop("manual");
    else mic.start();
  });
  window.addEventListener("offline", () => {
    if (mic.wantListening) mic.setStatus("انقطع اتصال الإنترنت؛ قد يتوقف التعرف الصوتي. يمكنك الانتظار أو الإكمال بالقراءة اليدوية.");
  });
  window.addEventListener("online", () => {
    if (mic.wantListening) mic.setStatus("عاد اتصال الإنترنت. أكمل التسميع.");
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && mic.wantListening) {
      mic.stop("manual");
      mic.setStatus("أوقفنا الميكروفون لأن الصفحة لم تعد ظاهرة. اضغط «بدء التسميع» للاستكمال.");
    }
  });
  window.addEventListener("pagehide", () => mic.stop("manual"));

  /* ---------- load ---------- */
  (async () => {
    try {
      const res = await fetch("./data/quran-uthmani.txt", { cache: "no-store" });
      if (!res.ok) throw new Error("ملف المصحف غير موجود في المستودع.");
      const records = parseCorpus(await res.text());
      state.ayahs = records
        .filter(r => Core.inRange(wird, r.surah, r.ayah))
        .map(r => ({ surah: r.surah, ayah: r.ayah, text: r.text, words: [], el: null }));
      if (!state.ayahs.length) throw new Error("نطاق الورد لا يحتوي آيات.");
      renderAyahs();
      state.ayahs.forEach(a => observer.observe(a.el));
      const pos = savedPosition();
      const idx = state.ayahs.findIndex(a => a.surah === pos.surah && a.ayah === pos.ayah);
      state.currentAyah = idx >= 0 ? idx : 0;
      state.reachedEnd = !!pos.reachedEnd && state.currentAyah >= state.ayahs.length - 1;
      state.loaded = true;
      setCurrentAyah(state.currentAyah);
      updateMicButtons();
      if (!state.pageMapMatches) {
        finishStatus("تعذر التحقق من مطابقة حدود الورد لصفحات المصحف؛ يمكنك القراءة والتسميع، لكن لن يُسجَّل الإكمال. أعد فتح الورد من حياتي بعد تحديثه.");
      } else if (state.currentAyah > 0) {
        finishStatus("استعدنا آخر موضع محفوظ لك داخل الورد. اضغط «متابعة من آخر موضع» للانتقال إليه.");
        state.ayahs[state.currentAyah].el.scrollIntoView({ block: "center" });
      }
      /* A previously confirmed completion that never got its ACK:
         check for the ACK, otherwise resend the same payload once. */
      state.pending = readPending();
      if (state.pending) {
        if (!checkStoredAck()) {
          finishStatus("وجدنا تأكيد إكمال معلّقًا من جلسة سابقة؛ نعيد إرساله إلى حياتي الآن…");
          sendCompletion();
        }
      }
      updateFinishButton();
    } catch (error) {
      $("readingContent").replaceChildren();
      const box = document.createElement("div");
      box.className = "loading-state";
      box.innerHTML = '<div class="loading-symbol">۞</div><h3>القرآن الكريم</h3><p></p><small>لن نعرض نصًا قرآنيًا قبل التحقق من مصدره وسلامته.</small>';
      box.querySelector("p").textContent = error.message || "تعذر تحميل ملف المصحف.";
      $("readingContent").append(box);
      $("readerStatus").textContent = "تعذر تحميل نص المصحف";
    }
  })();

  updateProgressUI();
})();

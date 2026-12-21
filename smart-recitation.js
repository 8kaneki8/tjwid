(function () {
  "use strict";
  /* Smart recitation panel, inside the Mushaf section (above the page text).
     Uses the TajweedRecitationCore contract when present and falls back to a
     small built-in tracker (clearly labelled) when the core has not loaded.
     Recognition is the browser's Web Speech service (ar-SA); we never record,
     store or send audio ourselves. The getUserMedia stream only drives the
     live level waveform and is closed when the session ends. */
  const $ = id => document.getElementById(id);
  const mushafPanel = $("mushafPanel");
  const readingContent = $("readingContent");
  if (!mushafPanel || !readingContent) return;
  const reader = window.TAJWEED_READER || null;
  const wird = reader ? reader.wirdSession : (window.TAJWEED_WIRD_SESSION || null);
  const SURAH_NAMES = reader ? reader.surahNames : [];
  const EXPECTED = reader ? reader.expectedAyahs : [];
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const LOG_KEY = "tajweed-smart-sessions-v1";

  // ---------- defensive core access ----------
  function core() {
    const c = window.TajweedRecitationCore;
    return c && typeof c.buildIndex === "function" && typeof c.createTracker === "function" ? c : null;
  }
  function normalizeWord(w) {
    const c = core();
    if (c && typeof c.normalizeWord === "function") { try { return c.normalizeWord(w); } catch {} }
    return String(w || "").normalize("NFKC")
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي").replace(/ة/g, "ه").replace(/ء/g, "")
      .replace(/[^\u0621-\u064A]/g, "");
  }
  function tokenize(text) {
    const c = core();
    if (c && typeof c.tokenize === "function") {
      try { const t = c.tokenize(text); if (Array.isArray(t)) return t.filter(Boolean); } catch {}
    }
    return String(text || "").trim().split(/\s+/).filter(Boolean);
  }

  // ---------- minimal fallback tracker (only if the core is absent) ----------
  function fallbackIndex(verses) {
    const flat = [];
    const byKey = new Map();
    for (const v of verses) {
      const words = tokenize(v.text);
      byKey.set(v.surah + ":" + v.ayah, { ...v, words });
      words.forEach((word, wordIndex) => flat.push({ surah: v.surah, ayah: v.ayah, wordIndex, norm: normalizeWord(word) }));
    }
    return { verses, flat, byKey, fallback: true };
  }
  function fallbackLocate(index, words) {
    const norms = words.map(normalizeWord).filter(Boolean);
    if (norms.length < 2) return [];
    const hits = [];
    for (let i = 0; i + norms.length <= index.flat.length && hits.length < 8; i++) {
      let ok = true;
      for (let j = 0; j < norms.length; j++) if (index.flat[i + j].norm !== norms[j]) { ok = false; break; }
      if (ok) { const f = index.flat[i]; hits.push({ surah: f.surah, ayah: f.ayah, wordIndex: f.wordIndex }); }
    }
    return hits;
  }
  function fallbackTracker(index) {
    let pos = null, located = false, candidates = [];
    const wordStates = {}, notes = [], spokenWords = [];
    let correct = 0;
    const flatAt = p => index.flat.findIndex(f => f.surah === p.surah && f.ayah === p.ayah && f.wordIndex === p.wordIndex);
    return {
      setPosition(a, b, c) { const p = typeof a === "object" ? a : { surah: a, ayah: b, wordIndex: c };
        pos = { surah: p.surah, ayah: p.ayah, wordIndex: p.wordIndex || 0 }; located = true; candidates = []; },
      feed(words) {
        spokenWords.push(...words);
        if (!located) {
          candidates = fallbackLocate(index, words);
          if (candidates.length === 1) { pos = { ...candidates[0] }; located = true; }
          else return;
        }
        for (const word of words) {
          const i = flatAt(pos); if (i < 0) break;
          const heard = normalizeWord(word); if (!heard) continue;
          let matched = -1;
          for (let off = 0; off <= 3 && i + off < index.flat.length; off++) {
            if (index.flat[i + off].norm === heard) { matched = off; break; }
          }
          if (matched >= 0) {
            for (let k = 0; k < matched; k++) {
              const f = index.flat[i + k];
              wordStates[f.surah + ":" + f.ayah + ":" + f.wordIndex] = "omitted";
              notes.push({ type: "omitted", surah: f.surah, ayah: f.ayah, wordIndex: f.wordIndex });
            }
            const f = index.flat[i + matched];
            wordStates[f.surah + ":" + f.ayah + ":" + f.wordIndex] = "correct"; correct++;
            const next = index.flat[i + matched + 1];
            if (next) pos = { surah: next.surah, ayah: next.ayah, wordIndex: next.wordIndex };
          } else {
            const f = index.flat[i];
            wordStates[f.surah + ":" + f.ayah + ":" + f.wordIndex] = "review";
            notes.push({ type: "review", surah: f.surah, ayah: f.ayah, wordIndex: f.wordIndex, heard: word });
            const next = index.flat[i + 1];
            if (next) pos = { surah: next.surah, ayah: next.ayah, wordIndex: next.wordIndex };
          }
        }
      },
      getState() {
        const states = { ...wordStates };
        if (located && pos) states[pos.surah + ":" + pos.ayah + ":" + pos.wordIndex] =
          states[pos.surah + ":" + pos.ayah + ":" + pos.wordIndex] || "current";
        return { located, position: pos, candidates, wordStates: states, notes: [...notes], spokenWords: [...spokenWords], stats: { correct } };
      },
      finish() { return this.getState(); }
    };
  }

  // ---------- panel DOM ----------
  const panel = document.createElement("section");
  panel.className = "smart-panel";
  panel.id = "smartRecitation";
  panel.setAttribute("aria-label", "التسميع الذكي");
  panel.innerHTML = `
    <div class="smart-head">
      <div><h3>التسميع الذكي</h3><p>ابدأ القراءة من أي موضع، وسنتعرّف على موضعك ونلوّن الكلمات على المصحف.</p></div>
      <span class="smart-signal" id="smartSignal" data-state="silent"><i aria-hidden="true"></i><span id="smartSignalText">لم تبدأ الجلسة</span></span>
    </div>
    <div class="smart-modes" role="group" aria-label="وضع التسميع">
      <button type="button" data-mode="smart" aria-pressed="true">ذكي</button>
      <button type="button" data-mode="teacher" aria-pressed="false">معلم هادئ</button>
      <button type="button" data-mode="test" aria-pressed="false">اختبار حفظ</button>
    </div>
    <div class="smart-engine">
      <label>محرك التعرف
        <select id="smartEngine" aria-label="محرك التعرف الصوتي">
          <option value="browser">متصفحك (سريع، يحتاج Chrome/Edge)</option>
          <option value="triple">المتخصص: 3 محركات على جهازك بإجماع (Moonshine + Whisper Base + Whisper Tiny، تنزيل مرة واحدة ~150MB، يعمل في Brave ودون إرسال صوت)</option>
        </select>
      </label>
      <div class="smart-engine-progress" id="smartEngineProgress" hidden>
        <progress id="smartEngineBar" max="100" value="0"></progress>
        <span id="smartEngineText">جارٍ تحميل المحركات…</span>
      </div>
    </div>
    <div class="smart-test-config" id="smartTestConfig" hidden>
      <label>السورة<select id="smartTestSurah" aria-label="سورة الاختبار"></select></label>
      <label>من آية<input id="smartTestFrom" type="number" min="1" value="1" inputmode="numeric"></label>
      <label>إلى آية<input id="smartTestTo" type="number" min="1" value="5" inputmode="numeric"></label>
      <label class="smart-check"><input id="smartTestHide" type="checkbox"> إخفاء نص النطاق أثناء الاختبار</label>
      <label class="smart-check"><input id="smartTestShow" type="checkbox" checked> إظهار الكلمات المتعرف عليها</label>
    </div>
    <div class="smart-actions">
      <button type="button" id="smartStart" class="smart-primary">ابدأ التسميع</button>
      <button type="button" id="smartPause" disabled>إيقاف مؤقت</button>
      <button type="button" id="smartResume" disabled hidden>استئناف</button>
      <button type="button" id="smartFinish" disabled>إنهاء ومراجعة</button>
      <button type="button" id="smartRestartAyah" disabled>إعادة الآية الحالية</button>
      <button type="button" id="smartListen" disabled>استمع للآية</button>
      <button type="button" id="smartListenThenRecite" disabled>استمع ثم سمّع</button>
      <button type="button" id="smartGoPosition" disabled>انتقل لموضع القراءة</button>
    </div>
    <canvas class="smart-wave" id="smartWave" width="640" height="52" aria-hidden="true"></canvas>
    <p class="smart-status" id="smartStatus" role="status" aria-live="polite"></p>
    <p class="smart-interim" id="smartInterim" aria-live="polite">سيظهر هنا النص المرحلي أثناء قراءتك.</p>
    <p class="smart-position" id="smartPosition"></p>
    <div class="smart-candidates" id="smartCandidates" aria-label="مواضع محتملة"></div>
    <div class="smart-legend" aria-label="دلالات ألوان الكلمات">
      <span><i style="background:#dff3e5"></i>متعرف عليها</span>
      <span><i style="background:#eef7ee"></i>مرجحة بالذكاء</span>
      <span><i style="background:#dbeafe"></i>الحالية</span>
      <span><i style="background:#ffedd5"></i>مراجعة</span>
      <span><i style="background:#fef3c7"></i>محذوفة محتملة</span>
      <span><i style="background:#ede9fe"></i>مضافة/مكررة</span>
    </div>
    <div class="smart-review" id="smartReview" hidden></div>
    <div class="smart-stats" id="smartStats"></div>
    <p class="smart-note">تحليل التجويد الصوتي المتخصص (المدود والغنة والقلقلة والمخارج) غير متاح بمحرك مجاني حاليًا؛ فلا ندّعي تقييمه. ملاحظات التسميع هنا مساعدة على المراجعة وليست حكمًا، ولا نعرض نسب دقة. التعرف يتم عبر خدمة متصفحك الصوتية، ولا نحفظ أو نرسل تسجيلات من عندنا.</p>`;
  mushafPanel.insertBefore(panel, readingContent);

  const els = {
    signal: $("smartSignal"), signalText: $("smartSignalText"), status: $("smartStatus"),
    interim: $("smartInterim"), position: $("smartPosition"), candidates: $("smartCandidates"),
    start: $("smartStart"), pause: $("smartPause"), resume: $("smartResume"), finish: $("smartFinish"),
    restartAyah: $("smartRestartAyah"), listen: $("smartListen"), listenThen: $("smartListenThenRecite"),
    go: $("smartGoPosition"), wave: $("smartWave"), review: $("smartReview"), stats: $("smartStats"),
    engine: $("smartEngine"), engineProgress: $("smartEngineProgress"),
    engineBar: $("smartEngineBar"), engineText: $("smartEngineText"),
    testConfig: $("smartTestConfig"), testSurah: $("smartTestSurah"), testFrom: $("smartTestFrom"),
    testTo: $("smartTestTo"), testHide: $("smartTestHide"), testShow: $("smartTestShow")
  };
  SURAH_NAMES.forEach((name, i) => {
    const opt = document.createElement("option");
    opt.value = String(i + 1); opt.textContent = (i + 1) + " · " + name;
    els.testSurah.append(opt);
  });
  if (wird && !wird.invalid) {
    els.testSurah.value = String(wird.startSurah);
    els.testFrom.value = String(wird.startAyah);
    els.testTo.value = String(wird.endSurah === wird.startSurah ? wird.endAyah : wird.startAyah);
  }

  // ---------- session state ----------
  let mode = "smart";
  let indexPromise = null, index = null, versesByKey = new Map();
  let tracker = null, running = false, paused = false, fatal = false;
  let recognition = null, restartTimer = null, restarts = 0;
  let stream = null, audioCtx = null, analyser = null, waveRaf = 0, level = 0;
  let startedAt = 0, pausedMs = 0, pauseStartedAt = 0;
  let lastResultAt = 0, lastFinalKey = "", lastFinalAt = 0, lastFeedAt = 0;
  let pauses = [], lastPosition = null, navigating = false;
  let reviewQueue = [], listenQueue = [];
  // Streaming performance / anti-lag state: latest interim wins, finals are
  // deduplicated by result id, provisional position jumps ahead of finals.
  let resultSeq = 0, interimSeq = 0, interimRaf = 0, graceTimer = 0;
  const seenFinalIds = new Set();
  const metrics = { interimProcessed: 0, interimDropped: 0, finalsDeduped: 0,
    provisionalJumps: 0, matchMsTotal: 0, matchCount: 0, graceHeld: 0 };
  window.__tajweedMetrics = metrics;
  // Triple-engine (on-device consensus) state.
  let asrWorker = null, asrReady = false, asrSeq = 0, asrBusy = false;
  let pcmChunks = [], pcmSamples = 0, speechSamples = 0, silenceMs = 0, lastChunkAt = 0;
  let captureNode = null, pendingFinal = null;
  const triple = () => els.engine && els.engine.value === "triple";
  try { const saved = localStorage.getItem("tajweed-engine"); if (saved && els.engine) els.engine.value = saved; } catch {}
  if (els.engine) els.engine.addEventListener("change", () => {
    try { localStorage.setItem("tajweed-engine", els.engine.value); } catch {}
    reflectButtons();
  });
  const pageCache = new Map();

  function setStatus(text) { els.status.textContent = text; }
  function surahName(n) { return SURAH_NAMES[n - 1] || ("سورة " + n); }
  function posLabel(p) { return p ? "سورة " + surahName(p.surah) + " · الآية " + p.ayah : ""; }
  function normPos(p) {
    if (!p) return null;
    const src = p.position && typeof p.position === "object" ? p.position : p;
    let surah = Number(src.surah ?? src.surahId), ayah = Number(src.ayah ?? src.ayahNumber), wordIndex = Number(src.wordIndex ?? src.word ?? 0);
    if ((!surah || !ayah) && typeof (src.verseKey || src.key) === "string") {
      const parts = String(src.verseKey || src.key).split(":").map(Number);
      surah = parts[0]; ayah = parts[1]; wordIndex = parts[2] || 0;
    }
    return Number.isInteger(surah) && Number.isInteger(ayah) ? { surah, ayah, wordIndex: Number.isInteger(wordIndex) ? wordIndex : 0 } : null;
  }
  function trackerState() {
    if (!tracker) return null;
    try { return tracker.getState() || null; } catch { return null; }
  }
  function trackerSetPosition(p) {
    if (!tracker || !p) return;
    // Ayah 1 in the core index starts with the basmala (except surahs 1, 9);
    // starting a recitation at ayah 1 means its first displayed word.
    if (p.ayah === 1 && p.surah !== 1 && p.surah !== 9 && !(p.wordIndex > 0)) p = { ...p, wordIndex: 4 };
    // Core signature is setPosition(surah, ayah, wordIndex); verify it took.
    try { tracker.setPosition(p.surah, p.ayah, p.wordIndex || 0); } catch {}
    const state = trackerState();
    const pos = state && normPos(state.position);
    if (!pos || pos.surah !== p.surah || pos.ayah !== p.ayah) {
      try { tracker.setPosition({ surah: p.surah, ayah: p.ayah, wordIndex: p.wordIndex || 0 }); } catch {}
    }
  }

  // ---------- index loading (once, cached) ----------
  function ensureIndex() {
    if (index) return Promise.resolve(index);
    if (indexPromise) return indexPromise;
    setStatus("جارٍ تحميل النص الكامل وبناء فهرس التسميع…");
    indexPromise = fetch("data/quran-simple.txt")
      .then(r => { if (!r.ok) throw new Error("http " + r.status); return r.text(); })
      .then(raw => {
        const verses = [];
        for (const line of raw.replace(/^﻿/, "").split(/\r?\n/)) {
          if (!line || line.startsWith("#")) continue;
          const a = line.indexOf("|"), b = line.indexOf("|", a + 1);
          if (a < 1 || b < 0) continue;
          const surah = Number(line.slice(0, a)), ayah = Number(line.slice(a + 1, b)), text = line.slice(b + 1).trim();
          if (Number.isInteger(surah) && Number.isInteger(ayah) && text) verses.push({ surah, ayah, text });
        }
        if (verses.length !== 6236) throw new Error("عدد الآيات " + verses.length);
        versesByKey = new Map(verses.map(v => [v.surah + ":" + v.ayah, v]));
        const c = core();
        index = c ? c.buildIndex(verses) : fallbackIndex(verses);
        setStatus(c ? "فهرس التسميع جاهز (٦٢٣٦ آية). اضغط «ابدأ التسميع» واقرأ من أي موضع."
                    : "فهرس التسميع جاهز بوضع احتياطي مبسط (محرك التتبع الأساسي غير محمّل بعد). اضغط «ابدأ التسميع» واقرأ من أي موضع.");
        return index;
      })
      .catch(err => { indexPromise = null; throw err; });
    return indexPromise;
  }

  // ---------- navigation ----------
  async function pageForAyah(surah, ayah) {
    const key = surah + ":" + ayah;
    if (pageCache.has(key)) return pageCache.get(key);
    let page = reader ? reader.cachedPageForAyah(surah, ayah) : null;
    if (!page) {
      try {
        const r = await fetch("https://api.quran.com/api/v4/verses/by_key/" + key + "?fields=page_number");
        if (r.ok) { const j = await r.json(); page = Number(j.verse && j.verse.page_number) || null; }
      } catch {}
    }
    if (page) pageCache.set(key, page);
    return page;
  }
  async function goToPosition(p, announce) {
    if (!p || !reader) return false;
    const st = reader.getState();
    if (st.pageVerses.some(v => v.surahId === p.surah && v.number === p.ayah)) {
      reader.scrollToAyah(p.surah, p.ayah);
      return true;
    }
    const page = await pageForAyah(p.surah, p.ayah);
    if (!page) { if (announce) setStatus("تعذر معرفة صفحة " + posLabel(p) + " الآن؛ تحقق من الاتصال."); return false; }
    if (wird && !wird.invalid && (page < wird.startPage || page > wird.endPage)) {
      if (announce) setStatus("موضع القراءة (" + posLabel(p) + ") خارج صفحات وردك (" + wird.startPage + "–" + wird.endPage + ")، فلم ننتقل إليه حفاظًا على حدود الورد.");
      return false;
    }
    navigating = true;
    try { await reader.loadPage(page); } finally { navigating = false; }
    reader.scrollToAyah(p.surah, p.ayah);
    return true;
  }

  // ---------- applying tracker state to the Mushaf ----------
  function applyState(state, final) {
    if (!state) return;
    let states = state.wordStates && typeof state.wordStates === "object" ? { ...state.wordStates } : {};
    const pos = normPos(state.position);
    if (pos && state.located) {
      const key = pos.surah + ":" + pos.ayah + ":" + pos.wordIndex;
      if (!states[key]) states[key] = "current";
    }
    // Grace period: a review/omitted mark is not shown until 1.2s after the
    // note, so late-arriving context can correct it first (no false alarms).
    if (!final && Array.isArray(state.notes)) {
      const now = Date.now();
      let held = false;
      for (const note of state.notes) {
        if (!note || note.at == null || now - note.at >= 1200) continue;
        const k = note.surah + ":" + note.ayah + ":" + (note.wordIndex || 0);
        if (states[k] === "review" || states[k] === "omitted") { delete states[k]; held = true; }
      }
      if (held) {
        metrics.graceHeld++;
        clearTimeout(graceTimer);
        graceTimer = setTimeout(() => applyState(trackerState(), false), 1250);
      }
    }
    // Quiet teacher: no review/omitted alarms while reading; reveal at finish.
    if (mode === "teacher" && !final) {
      for (const k of Object.keys(states)) {
        if (states[k] === "review" || states[k] === "omitted" || states[k] === "wrong") delete states[k];
      }
    }
    if (typeof window.TAJWEED_APPLY_WORD_STATES === "function") window.TAJWEED_APPLY_WORD_STATES(states);
    els.position.textContent = state.located && pos
      ? "موضعك المكتشف: " + posLabel(pos)
      : (running ? "لم يتحدد موضعك بعد؛ واصل القراءة بصوت واضح وسيتعرف عليك تلقائيًا." : "");
    renderCandidates(state);
    if (pos && state.located) {
      const prev = lastPosition;
      if (prev && (prev.surah !== pos.surah || prev.ayah !== pos.ayah)) {
        const done = document.querySelector('.ayah[data-surah="' + prev.surah + '"][data-ayah="' + prev.ayah + '"]');
        if (done) { done.classList.add("ayah-just-completed"); setTimeout(() => done.classList.remove("ayah-just-completed"), 1700); }
      }
      lastPosition = pos;
      els.restartAyah.disabled = els.listen.disabled = els.listenThen.disabled = els.go.disabled = false;
      if (running && !paused && !navigating) goToPosition(pos, false);
    }
  }
  function renderCandidates(state) {
    els.candidates.replaceChildren();
    const list = Array.isArray(state.candidates) ? state.candidates.map(normPos).filter(Boolean) : [];
    const unique = [...new Map(list.map(p => [p.surah + ":" + p.ayah + ":" + p.wordIndex, p])).values()];
    if (state.located || unique.length < 2) return;
    const label = document.createElement("span");
    label.textContent = "هذا المقطع يرد في أكثر من موضع؛ اختر موضعك:";
    label.style.cssText = "font-size:12px;align-self:center";
    els.candidates.append(label);
    unique.slice(0, 6).forEach(p => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = posLabel(p);
      btn.addEventListener("click", async () => {
        trackerSetPosition(p);
        applyState(trackerState(), false);
        await goToPosition(p, true);
        setStatus("تم ضبط الموضع على " + posLabel(p) + ". واصل القراءة.");
      });
      els.candidates.append(btn);
    });
  }

  // ---------- microphone level / waveform ----------
  async function openMic() {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      audioCtx = new AC();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      const src = audioCtx.createMediaStreamSource(stream);
      src.connect(analyser);
      drawWave();
      if (triple()) startCapture(src);
    }
  }
  function drawWave() {
    const canvas = els.wave, ctx = canvas.getContext("2d");
    const data = new Uint8Array(analyser ? analyser.fftSize : 0);
    const tick = () => {
      if (!analyser) return;
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
      level = Math.sqrt(sum / data.length);
      const w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--accent") || "#386da8";
      const bars = 48, step = Math.floor(data.length / bars);
      for (let b = 0; b < bars; b++) {
        let peak = 0;
        for (let i = b * step; i < (b + 1) * step; i++) peak = Math.max(peak, Math.abs(data[i] - 128) / 128);
        const bh = Math.max(2, peak * h);
        ctx.fillRect((b * w) / bars + 1, (h - bh) / 2, w / bars - 2, bh);
      }
      waveRaf = requestAnimationFrame(tick);
    };
    tick();
  }
  function startCapture(src) {
    pcmChunks = []; pcmSamples = 0; speechSamples = 0; silenceMs = 0;
    captureNode = audioCtx.createScriptProcessor(4096, 1, 1);
    const ratio = audioCtx.sampleRate / 16000;
    captureNode.onaudioprocess = e => {
      if (!running || paused) return;
      const input = e.inputBuffer.getChannelData(0);
      const out = new Float32Array(Math.floor(input.length / ratio));
      let energy = 0;
      for (let i = 0; i < out.length; i++) { out[i] = input[Math.floor(i * ratio)]; energy += out[i] * out[i]; }
      const rms = Math.sqrt(energy / Math.max(1, out.length));
      pcmChunks.push(out); pcmSamples += out.length;
      const ms = (out.length / 16000) * 1000;
      if (rms > 0.015) { speechSamples += out.length; silenceMs = 0; } else silenceMs += ms;
      const now = Date.now();
      // Provisional Moonshine chunk every 1.2s over last 4s (latest wins).
      if (speechSamples > 8000 && now - lastChunkAt > 1200 && !asrBusy) {
        lastChunkAt = now;
        sendAsr("chunk", tailPcm(4));
      }
      // Final segment on 800ms silence or 8s cap -> consensus.
      if (speechSamples > 12000 && (silenceMs > 800 || pcmSamples > 16000 * 8)) {
        const audio = allPcm();
        pcmChunks = []; pcmSamples = 0; speechSamples = 0; silenceMs = 0;
        pendingAudio = audio.slice();
        sendAsr("final", audio);
      } else if (pcmSamples > 16000 * 12 && speechSamples <= 12000) {
        pcmChunks = []; pcmSamples = 0; speechSamples = 0;
      }
    };
    src.connect(captureNode);
    captureNode.connect(audioCtx.destination);
  }
  function allPcm() {
    const out = new Float32Array(pcmSamples); let o = 0;
    for (const c of pcmChunks) { out.set(c, o); o += c.length; }
    return out;
  }
  function tailPcm(seconds) {
    const all = allPcm();
    return all.slice(Math.max(0, all.length - 16000 * seconds));
  }
  function sendAsr(type, audio, extra) {
    if (!asrWorker || !asrReady) return;
    asrBusy = type !== "chunk";
    asrWorker.postMessage({ type, seq: ++asrSeq, audio: audio.buffer, ...(extra || {}) }, [audio.buffer]);
  }
  async function initTriple() {
    if (asrReady && asrWorker) return true;
    els.engineProgress.hidden = false;
    els.engineBar.value = 0;
    els.engineText.textContent = "جارٍ تحميل 3 محركات على جهازك (مرة واحدة ~150MB ثم تُخزن)…";
    let device = "wasm";
    try {
      if (navigator.gpu) {
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
        if (adapter) device = "webgpu";
      }
    } catch {}
    return new Promise(resolve => {
      try {
        asrWorker = new Worker("asr-engines-worker.js?v=1", { type: "module" });
      } catch { resolve(false); return; }
      const readyEngines = new Set();
      asrWorker.onmessage = e => {
        const m = e.data || {};
        if (m.type === "progress") {
          els.engineBar.value = m.pct;
          els.engineText.textContent = "تحميل " + m.engine + "… " + m.pct + "%";
        } else if (m.type === "engine-ready") {
          readyEngines.add(m.engine);
          els.engineText.textContent = "جاهز: " + [...readyEngines].join(" + ") + " (" + m.device + ")";
        } else if (m.type === "engine-failed") {
          els.engineText.textContent = "تعذر تحميل " + m.engine + "؛ سنكمل بالمتاح.";
        } else if (m.type === "ready") {
          asrReady = m.results.some(r => r.ok);
          els.engineProgress.hidden = asrReady;
          if (!asrReady) els.engineText.textContent = "تعذر تحميل المحركات؛ تحقق من الاتصال وحاول مجددًا.";
          resolve(asrReady);
        } else if (m.type === "chunk-result") {
          if (m.result && m.result.text && running && !paused) {
            lastResultAt = Date.now();
            els.interim.textContent = "أسمعك الآن: " + m.result.text;
            provisionalFromInterim(m.result.text);
          }
        } else if (m.type === "final-result") {
          asrBusy = false;
          handleConsensus(m.outputs, m.seq);
        } else if (m.type === "tiebreak-result") {
          asrBusy = false;
          if (pendingFinal) {
            const outputs = [...pendingFinal.outputs, m.result];
            pendingFinal = null;
            adoptConsensus(outputs);
          }
        }
      };
      asrWorker.onerror = () => { if (!asrReady) resolve(false); };
      asrWorker.postMessage({ type: "init", device });
    });
  }
  function contextWords() {
    const pos = normPos((trackerState() || {}).position) || lastPosition;
    if (!pos || !index || !index.flat) return [];
    const words = [];
    for (const w of index.flat) {
      if (w.surah === pos.surah && Math.abs(w.ayah - pos.ayah) <= 1) words.push(w.word || w.text || "");
      if (words.length > 120) break;
    }
    return words;
  }
  function handleConsensus(outputs, seq) {
    const live = (outputs || []).filter(o => o.text);
    const C = window.TAJWEED_CONSENSUS;
    if (live.length === 2 && C && C.agreement(live[0].text, live[1].text) < 0.6 && pendingAudio) {
      pendingFinal = { outputs };
      els.interim.textContent = "المحركان اختلفا؛ Whisper Tiny يحسم…";
      sendAsr("tiebreak", pendingAudio);
      return;
    }
    adoptConsensus(outputs);
  }
  let pendingAudio = null;
  function adoptConsensus(outputs) {
    const C = window.TAJWEED_CONSENSUS;
    const live = (outputs || []).filter(o => o.text);
    if (!live.length) { setStatus("المحركات لم تتعرف على كلمات في هذا المقطع؛ واصل القراءة بصوت واضح."); return; }
    const result = C ? C.consensus(live, contextWords()) : { text: live[0].text, agreed: 0, disputed: 0 };
    metrics.consensusSegments = (metrics.consensusSegments || 0) + 1;
    metrics.consensusAgreedWords = (metrics.consensusAgreedWords || 0) + (result.agreed || 0);
    metrics.consensusDisputedWords = (metrics.consensusDisputedWords || 0) + (result.disputed || 0);
    if (!result.text) return;
    lastResultAt = Date.now();
    els.interim.textContent = "إجماع المحركات: " + result.text;
    feedFinal(result.text, live.map(o => o.text));
  }
  function closeMic() {
    cancelAnimationFrame(waveRaf);
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    if (audioCtx) { audioCtx.close().catch(() => {}); audioCtx = null; }
    if (captureNode) { captureNode.onaudioprocess = null; try { captureNode.disconnect(); } catch {} captureNode = null; }
    analyser = null; level = 0;
    const ctx = els.wave.getContext("2d");
    ctx && ctx.clearRect(0, 0, els.wave.width, els.wave.height);
  }

  // Honest signal indicator: driven by measured level + recognition results.
  setInterval(() => {
    let stateName, text;
    if (!Recognition && !triple()) { stateName = "unavailable"; text = "التعرف الصوتي غير متاح في هذا المتصفح"; }
    else if (!running) { stateName = "silent"; text = "لم تبدأ الجلسة"; }
    else if (paused) { stateName = "silent"; text = "إيقاف مؤقت"; }
    else if (Date.now() - lastResultAt < 3500) { stateName = "recognizing"; text = "يتعرف على قراءتك"; }
    else if (level > 0.02) { stateName = "sound"; text = "يصل صوت، لكن لم يتعرف على كلمات بعد"; }
    else { stateName = "silent"; text = "لا يصل صوت من الميكروفون"; }
    els.signal.dataset.state = stateName;
    els.signalText.textContent = text;
  }, 500);

  // ---------- speech recognition ----------
  function feedFinal(transcript, alternatives) {
    const now = Date.now();
    const key = tokenize(transcript).map(normalizeWord).filter(Boolean).join(" ");
    if (!key) return;
    if (key === lastFinalKey && now - lastFinalAt < 4000) return; // dedup repeated finals
    lastFinalKey = key; lastFinalAt = now;
    if (lastFeedAt && now - lastFeedAt > 5000 && running && !paused) {
      const pos = normPos((trackerState() || {}).position);
      pauses.push({ at: new Date(now).toISOString(), seconds: Math.round((now - lastFeedAt) / 1000), surah: pos && pos.surah, ayah: pos && pos.ayah });
    }
    lastFeedAt = now;
    if (!tracker) return;
    let words = tokenize(transcript);
    // If not located yet, pick the alternative that locates (when core allows).
    const c = core();
    const state = trackerState();
    if (c && typeof c.locate === "function" && state && !state.located && alternatives.length) {
      for (const alt of [transcript, ...alternatives]) {
        try {
          const found = c.locate(index, tokenize(alt), {});
          const list = Array.isArray(found) ? found : (found && found.candidates) || [];
          if (list.length) { words = tokenize(alt); break; }
        } catch {}
      }
    }
    try { tracker.feed(words, { final: true, at: now }); }
    catch { try { tracker.feed(words); } catch {} }
    applyState(trackerState(), false);
  }
  let provisionalAccum = {};
  function provisionalFromInterim(transcript) {
    const c = core();
    if (!c || !index) return;
    const state = trackerState();
    const from = state && normPos(state.position);
    const t0 = performance.now();
    let found = null;
    try {
      found = typeof c.provisionalStates === "function"
        ? c.provisionalStates(index, from, tokenize(transcript))
        : c.provisionalPosition(index, from, tokenize(transcript));
    } catch {}
    metrics.matchMsTotal += performance.now() - t0; metrics.matchCount++;
    if (!found || !found.position) return;
    const pos = normPos(found.position);
    if (!pos) return;
    // Only jump forward (or locate initially); never oscillate backwards.
    if (from && index.globalIndexOf) {
      const a = index.globalIndexOf(from.surah, from.ayah, from.wordIndex || 0);
      const b = index.globalIndexOf(pos.surah, pos.ayah, pos.wordIndex || 0);
      if (b <= a && !found.states) return;
    }
    metrics.provisionalJumps++;
    // الذكاء يحدد أثناء القراءة: حالات مرحلية متراكمة تلوّن كل كلمة مرّت،
    // والحالات النهائية المؤكدة تحل محلها عند وصولها.
    if (found.states) provisionalAccum = { ...provisionalAccum, ...found.states };
    const states = { ...provisionalAccum, ...(state && state.wordStates ? state.wordStates : {}) };
    states[pos.surah + ":" + pos.ayah + ":" + pos.wordIndex] = "current";
    if (mode === "teacher") {
      for (const k of Object.keys(states)) {
        if (states[k] === "review" || states[k] === "omitted") states[k] = "likely";
      }
    }
    if (typeof window.TAJWEED_APPLY_WORD_STATES === "function") window.TAJWEED_APPLY_WORD_STATES(states);
    els.position.textContent = "موضعك الآن: " + posLabel(pos);
    lastPosition = pos;
    if (running && !paused && !navigating) goToPosition(pos, false);
  }
  function handleResult(event) {
    restarts = 0;
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const transcript = result[0] ? result[0].transcript : "";
      if (!result.isFinal) { interim += transcript; continue; }
      const resultId = (event.timeStamp || 0) + ":" + i + ":" + transcript.trim();
      if (seenFinalIds.has(resultId)) { metrics.finalsDeduped++; continue; }
      seenFinalIds.add(resultId);
      if (seenFinalIds.size > 500) seenFinalIds.clear();
      lastResultAt = Date.now();
      const alternatives = [];
      for (let a = 1; a < result.length; a++) alternatives.push(result[a].transcript);
      els.interim.textContent = "تم التعرف: " + transcript.trim();
      feedFinal(transcript, alternatives);
    }
    if (interim.trim()) {
      lastResultAt = Date.now();
      els.interim.textContent = "أسمعك الآن: " + interim.trim();
      // Latest interim wins: coalesce bursts into one animation frame and
      // drop stale queued work instead of processing results in a queue.
      const seq = ++interimSeq;
      if (interimRaf) { cancelAnimationFrame(interimRaf); metrics.interimDropped++; }
      interimRaf = requestAnimationFrame(() => {
        interimRaf = 0;
        if (seq !== interimSeq || !running || paused) return;
        metrics.interimProcessed++;
        provisionalFromInterim(interim);
      });
    }
  }
  function handleError(event) {
    const code = event && event.error ? event.error : "";
    if (code === "not-allowed" || code === "service-not-allowed") {
      fatal = true;
      setStatus("لم تسمح باستخدام الميكروفون. اسمح للموقع بالوصول إليه من إعدادات المتصفح ثم حاول مجددًا.");
      stopSession(false);
    } else if (code === "audio-capture") {
      fatal = true;
      setStatus("تعذر فتح الميكروفون. تحقق من توصيله ومن صلاحيات المتصفح.");
      stopSession(false);
    } else if (code === "language-not-supported") {
      fatal = true;
      setStatus("متصفحك لا يدعم التعرف الصوتي بالعربية هنا (قد يحدث في Brave وFirefox). جرّب Chrome أو Edge حديثًا.");
      stopSession(false);
    } else if (code === "network") {
      setStatus("تعذر الاتصال بخدمة التعرف الصوتي في المتصفح؛ فهي تحتاج إنترنت، وقد تفشل في Brave وFirefox. تحقق من الاتصال أو جرّب Chrome أو Edge، وسنعيد المحاولة تلقائيًا.");
    } else if (code === "no-speech") {
      if (mode !== "teacher") setStatus("لم يلتقط الميكروفون كلمات بعد. واصل القراءة بصوت واضح قرب الميكروفون.");
    } else if (code && code !== "aborted") {
      setStatus("حدث خطأ في التعرف الصوتي (" + code + "). سنعيد المحاولة تلقائيًا؛ وإن تكرر أوقف الجلسة وحاول مجددًا.");
    }
  }
  function startRecognition() {
    if (!running || paused || fatal || !Recognition) return;
    recognition = new Recognition();
    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;
    recognition.onresult = handleResult;
    recognition.onerror = handleError;
    recognition.onend = () => {
      recognition = null;
      if (!running || paused || fatal) return;
      restarts++;
      restartTimer = setTimeout(startRecognition, Math.min(350 * restarts, 2000));
    };
    try { recognition.start(); }
    catch { restartTimer = setTimeout(startRecognition, 800); }
  }
  function stopRecognition() {
    clearTimeout(restartTimer);
    if (recognition) {
      recognition.onresult = recognition.onerror = recognition.onend = null;
      try { recognition.stop(); } catch {}
      recognition = null;
    }
  }

  // ---------- session control ----------
  function reflectButtons() {
    els.start.disabled = running || (!Recognition && !triple());
    els.start.textContent = running ? "الجلسة تعمل" : "ابدأ التسميع";
    els.pause.disabled = !running || paused;
    els.pause.hidden = paused;
    els.resume.disabled = !running || !paused;
    els.resume.hidden = !paused;
    els.finish.disabled = !running;
  }
  function testRange() {
    const surah = Math.min(114, Math.max(1, Number(els.testSurah.value) || 1));
    const max = EXPECTED[surah - 1] || 286;
    let from = Math.min(max, Math.max(1, Number(els.testFrom.value) || 1));
    let to = Math.min(max, Math.max(1, Number(els.testTo.value) || from));
    if (to < from) [from, to] = [to, from];
    return { surah, from, to };
  }
  async function startSession(startAt) {
    if (running) return;
    if (!Recognition && !triple()) {
      setStatus("متصفحك لا يدعم التعرف الصوتي (Web Speech)؛ وهذا شائع في Firefox، وقد يفشل التعرف الشبكي في Brave. اختر «المحرك المتخصص» ليعمل على جهازك، أو جرّب Chrome أو Edge.");
      return;
    }
    if (triple()) {
      els.start.disabled = true;
      const ok = await initTriple();
      if (!ok) { setStatus("تعذر تحميل محركات الجهاز؛ تحقق من الاتصال (التنزيل مرة واحدة) أو اختر محرك المتصفح."); reflectButtons(); return; }
    }
    els.start.disabled = true;
    try { await ensureIndex(); }
    catch {
      setStatus("تعذر تحميل نص المصحف لبناء فهرس التسميع. تحقق من الاتصال ثم حاول مجددًا.");
      reflectButtons();
      return;
    }
    const c = core();
    tracker = c ? c.createTracker(index) : fallbackTracker(index);
    pauses = []; lastPosition = null; lastFinalKey = ""; lastFeedAt = 0; fatal = false; restarts = 0;
    provisionalAccum = {}; if (typeof window.TAJWEED_APPLY_WORD_STATES === "function") window.TAJWEED_APPLY_WORD_STATES({});
    if (mode === "test") {
      const range = testRange();
      trackerSetPosition({ surah: range.surah, ayah: range.from, wordIndex: 0 });
      if (typeof window.TAJWEED_SET_TEST_HIDDEN === "function") {
        window.TAJWEED_SET_TEST_HIDDEN(els.testHide.checked ? range : null, els.testShow.checked);
      }
      goToPosition({ surah: range.surah, ayah: range.from, wordIndex: 0 }, true);
    } else if (startAt) {
      trackerSetPosition(startAt);
    }
    setStatus("جارٍ طلب صلاحية الميكروفون…");
    try { await openMic(); }
    catch (err) {
      setStatus(err && err.name === "NotAllowedError"
        ? "لم تسمح باستخدام الميكروفون. اسمح للموقع بالوصول إليه من إعدادات المتصفح ثم حاول مجددًا."
        : "تعذر فتح الميكروفون. تحقق من توصيله ومن صلاحيات المتصفح، وجرّب Chrome أو Edge حديثًا.");
      reflectButtons();
      return;
    }
    running = true; paused = false;
    startedAt = Date.now(); pausedMs = 0; lastResultAt = 0;
    els.review.hidden = true;
    els.interim.textContent = mode === "test"
      ? "بدأ اختبار الحفظ؛ اقرأ النطاق من ذاكرتك."
      : "بانتظار قراءتك… اقرأ من أي موضع وسنتعرف عليه تلقائيًا.";
    setStatus(mode === "teacher"
      ? "المعلم الهادئ يستمع؛ اقرأ على مهل، ولن تظهر تنبيهات أثناء القراءة، والملاحظات بعد الإنهاء."
      : "الميكروفون يعمل. اقرأ بصوت واضح؛ الكلمات المتعرف عليها تتلون على المصحف.");
    reflectButtons();
    applyState(trackerState(), false);
    if (!triple()) startRecognition();
    else setStatus("المحركات الثلاثة جاهزة على جهازك؛ اقرأ من أي موضع، وسنعتمد ما اتفقت عليه.");
  }
  function pauseSession() {
    if (!running || paused) return;
    paused = true; pauseStartedAt = Date.now();
    if (tracker && typeof tracker.pause === "function") { try { tracker.pause(); } catch {} }
    stopRecognition();
    if (audioCtx) audioCtx.suspend().catch(() => {});
    setStatus("إيقاف مؤقت؛ الميكروفون مفتوح للجلسة لكن التعرف متوقف. اضغط «استئناف» للمتابعة من موضعك.");
    reflectButtons();
  }
  function resumeSession() {
    if (!running || !paused) return;
    paused = false; pausedMs += Date.now() - pauseStartedAt;
    if (tracker && typeof tracker.resume === "function") { try { tracker.resume(Date.now()); } catch {} }
    if (audioCtx) audioCtx.resume().catch(() => {});
    setStatus("استأنفنا الاستماع؛ واصل القراءة من موضعك.");
    reflectButtons();
    if (!triple()) startRecognition();
  }
  function stopSession(showReview) {
    stopRecognition();
    closeMic();
    const wasRunning = running;
    running = false; paused = false;
    if (typeof window.TAJWEED_SET_TEST_HIDDEN === "function") window.TAJWEED_SET_TEST_HIDDEN(null, false);
    reflectButtons();
    if (wasRunning && showReview) finishReview();
  }
  els.start.addEventListener("click", () => startSession());
  els.pause.addEventListener("click", pauseSession);
  els.resume.addEventListener("click", resumeSession);
  els.finish.addEventListener("click", () => stopSession(true));
  els.restartAyah.addEventListener("click", () => {
    const pos = normPos((trackerState() || {}).position) || lastPosition;
    if (!pos) return;
    trackerSetPosition({ surah: pos.surah, ayah: pos.ayah, wordIndex: 0 });
    applyState(trackerState(), false);
    goToPosition(pos, true);
    setStatus("أعدنا الموضع إلى بداية " + posLabel(pos) + "؛ اقرأها من جديد.");
  });
  els.go.addEventListener("click", () => {
    const pos = normPos((trackerState() || {}).position) || lastPosition;
    if (pos) goToPosition(pos, true);
  });
  async function listenCurrent(thenRecite) {
    const pos = normPos((trackerState() || {}).position) || lastPosition;
    if (!pos || !reader) { setStatus("لم يتحدد موضع بعد؛ ابدأ التسميع واقرأ قليلًا أولًا."); return; }
    const wasRunning = running && !paused;
    if (wasRunning) pauseSession();
    const repeat = $("repeatSelect");
    const previousRepeat = repeat ? repeat.value : null;
    if (thenRecite && repeat) { repeat.value = "1"; repeat.dispatchEvent(new Event("change")); }
    await reader.playAyahAt(pos.surah, pos.ayah);
    const audio = $("recitationAudio");
    if (audio) {
      audio.addEventListener("ended", function onEnded() {
        audio.removeEventListener("ended", onEnded);
        if (repeat && previousRepeat !== null && thenRecite) { repeat.value = previousRepeat; repeat.dispatchEvent(new Event("change")); }
        if (thenRecite) {
          trackerSetPosition({ surah: pos.surah, ayah: pos.ayah, wordIndex: 0 });
          if (running) resumeSession(); else startSession({ surah: pos.surah, ayah: pos.ayah, wordIndex: 0 });
          setStatus("انتهى الاستماع؛ سمّع " + posLabel(pos) + " الآن.");
        }
      });
    }
  }
  els.listen.addEventListener("click", () => listenCurrent(false));
  els.listenThen.addEventListener("click", () => listenCurrent(true));

  panel.querySelectorAll(".smart-modes button").forEach(btn => {
    btn.addEventListener("click", () => {
      if (running) { setStatus("أنهِ الجلسة الحالية قبل تغيير الوضع."); return; }
      mode = btn.dataset.mode;
      panel.querySelectorAll(".smart-modes button").forEach(b => b.setAttribute("aria-pressed", String(b === btn)));
      els.testConfig.hidden = mode !== "test";
      setStatus(mode === "test" ? "اختر السورة ونطاق الآيات، وفعّل إخفاء النص إن أردت، ثم ابدأ."
        : mode === "teacher" ? "وضع المعلم الهادئ: ملاحظات بعد الإنهاء فقط، دون تنبيهات أثناء القراءة."
        : "الوضع الذكي: ابدأ القراءة من أي موضع دون اختيار آية.");
    });
  });
  window.addEventListener("pagehide", () => { if (running) stopSession(false); });

  // ---------- review, log, spaced suggestions ----------
  function readLog() {
    try { const v = JSON.parse(localStorage.getItem(LOG_KEY) || "[]"); return Array.isArray(v) ? v : []; }
    catch { return []; }
  }
  function noteLabel(note) {
    const types = { review: "موضع مراجعة", omitted: "حذف محتمل", added: "كلمة مضافة محتملة", repeated: "تكرار محتمل", "repeated-segment": "تكرار مقطع محتمل", substituted: "استبدال محتمل", "skipped-ayah": "آية متجاوزة محتملة", wrong: "اختلاف محتمل" };
    const verse = versesByKey.get(note.surah + ":" + note.ayah);
    const word = verse && Number.isInteger(note.wordIndex) ? tokenize(verse.text)[note.wordIndex] : "";
    return (types[note.type] || "ملاحظة") + " — " + posLabel(note) + (word ? " · «" + word + "»" : "") + (note.heard ? " · سُمع: «" + note.heard + "»" : "");
  }
  function collectNotes(state) {
    const REVIEW_TYPES = ["review", "omitted", "added", "repeated", "repeated-segment", "substituted", "skipped-ayah", "wrong"];
    const notes = Array.isArray(state.notes)
      ? state.notes.map(n => ({ ...n, ...normPos(n), type: n.type || n.kind || "review" }))
          .filter(n => n.surah && REVIEW_TYPES.includes(n.type))
      : [];
    const seen = new Set(notes.map(n => n.surah + ":" + n.ayah + ":" + n.wordIndex));
    const states = state.wordStates || {};
    for (const [key, status] of Object.entries(states)) {
      if (!["review", "omitted", "wrong"].includes(status)) continue;
      const [surah, ayah, wordIndex] = key.split(":").map(Number);
      if (!seen.has(key)) notes.push({ type: status, surah, ayah, wordIndex });
    }
    return notes;
  }
  function finishReview() {
    let state = trackerState();
    if (tracker && typeof tracker.finish === "function") {
      // Core finish() returns a summary; merge it over the full state so
      // wordStates survive for coloring and the review list.
      try { const summary = tracker.finish(); if (summary) state = { ...state, ...summary, wordStates: (state && state.wordStates) || summary.wordStates || {} }; } catch {}
    }
    if (!state) { setStatus("انتهت الجلسة دون بيانات كافية للمراجعة."); return; }
    applyState(state, true);
    const states = state.wordStates || {};
    const correctKeys = Object.keys(states).filter(k => states[k] === "correct");
    const ayahsRead = Array.isArray(state.verses) && state.verses.length
      ? state.verses.map(v => v.surah + ":" + v.ayah)
      : [...new Set(correctKeys.map(k => k.split(":").slice(0, 2).join(":")))];
    const notes = collectNotes(state);
    const durationSec = Math.max(0, Math.round((Date.now() - startedAt - pausedMs) / 1000));
    const inWird = wird && !wird.invalid && ayahsRead.some(key => {
      const [s, a] = key.split(":").map(Number);
      return reader && reader.isWirdVerse(s, a);
    });
    // Save session log (new key; existing keys untouched).
    const log = readLog();
    log.unshift({
      date: new Date().toISOString(), mode, ayahs: ayahsRead, durationSec,
      review: notes.map(n => ({ type: n.type, surah: n.surah, ayah: n.ayah, wordIndex: n.wordIndex })),
      pauses: pauses.length, wirdDate: inWird ? (wird.date || null) : null
    });
    try { localStorage.setItem(LOG_KEY, JSON.stringify(log.slice(0, 50))); } catch {}

    reviewQueue = [...new Map(notes.map(n => [n.surah + ":" + n.ayah, n])).values()];
    const stats = state.stats || {};
    const recognized = Number(stats.correct ?? stats.recognized ?? correctKeys.length) || correctKeys.length;
    els.review.replaceChildren();
    const title = document.createElement("h4");
    title.textContent = mode === "test" ? "تقرير اختبار الحفظ" : mode === "teacher" ? "ملاحظات المعلم الهادئ" : "مراجعة الجلسة";
    els.review.append(title);
    const summary = document.createElement("p");
    summary.textContent = "آيات قُرئت: " + ayahsRead.length + " · كلمات متعرف عليها: " + recognized +
      " · مواضع تحتاج مراجعة: " + notes.length + " · توقفات طويلة: " + pauses.length +
      " · مدة الجلسة: " + durationSec + " ثانية" + (inWird ? " · مرتبطة بورد اليوم" : "") + ".";
    els.review.append(summary);
    if (mode === "teacher" && !notes.length) {
      const p = document.createElement("p");
      p.textContent = "قراءة هادئة؛ لم تظهر مواضع مراجعة في هذه الجلسة. بارك الله فيك، واصل على مهل.";
      els.review.append(p);
    }
    if (notes.length) {
      const ul = document.createElement("ul");
      notes.slice(0, 40).forEach(note => {
        const li = document.createElement("li");
        li.textContent = noteLabel(note) + " ";
        const goBtn = document.createElement("button");
        goBtn.type = "button"; goBtn.textContent = "انتقل للموضع";
        goBtn.addEventListener("click", () => goToPosition(note, true));
        const againBtn = document.createElement("button");
        againBtn.type = "button"; againBtn.textContent = "إعادة تسميع الآية";
        againBtn.addEventListener("click", () => startSession({ surah: note.surah, ayah: note.ayah, wordIndex: 0 }));
        li.append(goBtn, " ", againBtn);
        ul.append(li);
      });
      els.review.append(ul);
    }
    if (pauses.length) {
      const p = document.createElement("p");
      p.textContent = "توقفات: " + pauses.map(x => x.seconds + " ثانية" + (x.ayah ? " عند " + posLabel(x) : "")).join("، ") + ".";
      els.review.append(p);
    }
    const actions = document.createElement("div");
    actions.className = "smart-review-actions";
    if (reviewQueue.length) {
      const onlyBtn = document.createElement("button");
      onlyBtn.type = "button"; onlyBtn.textContent = "إعادة مواضع المراجعة فقط";
      onlyBtn.addEventListener("click", () => {
        const first = reviewQueue[0];
        startSession({ surah: first.surah, ayah: first.ayah, wordIndex: 0 });
        setStatus("بدأنا من أول موضع مراجعة (" + posLabel(first) + ")؛ مواضع المراجعة: " +
          reviewQueue.map(posLabel).join("، ") + ".");
      });
      const listenBtn = document.createElement("button");
      listenBtn.type = "button"; listenBtn.textContent = "استمع لآيات المراجعة";
      listenBtn.addEventListener("click", () => playReviewQueue());
      actions.append(onlyBtn, listenBtn);
    }
    const clearBtn = document.createElement("button");
    clearBtn.type = "button"; clearBtn.textContent = "مسح ألوان الجلسة";
    clearBtn.addEventListener("click", () => {
      provisionalAccum = {}; if (typeof window.TAJWEED_APPLY_WORD_STATES === "function") window.TAJWEED_APPLY_WORD_STATES({});
      els.position.textContent = "";
    });
    actions.append(clearBtn);
    els.review.append(actions);
    const disclaimer = document.createElement("p");
    disclaimer.className = "smart-note";
    disclaimer.textContent = "هذه الملاحظات مساعدة من تعرف صوتي قد يخطئ، وليست حكمًا على صحة التلاوة أو التجويد.";
    els.review.append(disclaimer);
    els.review.hidden = false;
    setStatus("انتهت الجلسة. راجع المواضع المعلّمة على المصحف وفي قائمة المراجعة.");
    renderStats();
  }
  async function playReviewQueue() {
    if (!reader || !reviewQueue.length) return;
    listenQueue = [...reviewQueue];
    const audio = $("recitationAudio");
    const playNext = async () => {
      const next = listenQueue.shift();
      if (!next) { setStatus("انتهى الاستماع لآيات المراجعة."); return; }
      setStatus("تستمع الآن إلى " + posLabel(next) + " (بعدد التكرار المختار في المشغل).");
      await reader.playAyahAt(next.surah, next.ayah);
      if (!audio) return;
      const repeat = $("repeatSelect");
      const repeats = repeat ? Number(repeat.value) : 1;
      let heard = 1;
      audio.addEventListener("ended", function onEnded() {
        // app.js repeats/advances on its own; only chain when our repeats are done
        // and it has moved past this ayah or stopped.
        if (repeats === 0) { audio.removeEventListener("ended", onEnded); return; }
        heard++;
        if (heard <= repeats) return;
        audio.removeEventListener("ended", onEnded);
        setTimeout(playNext, 400);
      });
    };
    playNext();
  }
  function renderStats() {
    const log = readLog();
    if (!log.length) { els.stats.textContent = ""; return; }
    const today = new Date().toDateString();
    const todaySessions = log.filter(s => new Date(s.date).toDateString() === today);
    const todayAyahs = new Set(todaySessions.flatMap(s => s.ayahs || [])).size;
    const allNotes = log.flatMap(s => (s.review || []).map(n => ({ ...n, date: s.date, at: Date.parse(s.date) })));
    let suggestions = [];
    const c = core();
    if (c && typeof c.spacedPriority === "function" && allNotes.length) {
      try {
        const out = c.spacedPriority(allNotes, Date.now());
        if (Array.isArray(out)) suggestions = out.map(n => normPos(n)).filter(Boolean);
      } catch {}
    }
    if (!suggestions.length && allNotes.length) {
      const counts = new Map();
      allNotes.forEach(n => counts.set(n.surah + ":" + n.ayah, (counts.get(n.surah + ":" + n.ayah) || 0) + 1));
      suggestions = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
        .map(([key]) => { const [surah, ayah] = key.split(":").map(Number); return { surah, ayah, wordIndex: 0 }; });
    }
    els.stats.replaceChildren();
    const head = document.createElement("strong");
    head.textContent = "سجل جلساتك على هذا الجهاز";
    const body = document.createElement("div");
    body.textContent = "جلسات محفوظة: " + log.length + " · جلسات اليوم: " + todaySessions.length +
      " · آيات اليوم: " + todayAyahs + " · مواضع مراجعة متراكمة: " + allNotes.length + ".";
    els.stats.append(head, body);
    if (suggestions.length) {
      const sug = document.createElement("div");
      sug.textContent = "اقتراحات مراجعة متباعدة: ";
      suggestions.slice(0, 5).forEach(p => {
        const btn = document.createElement("button");
        btn.type = "button"; btn.textContent = posLabel(p);
        btn.style.cssText = "min-height:40px;margin:2px;padding:6px 10px;border:1px solid var(--line);border-radius:9px;background:var(--surface);color:var(--ink);cursor:pointer";
        btn.addEventListener("click", () => goToPosition(p, true));
        sug.append(btn);
      });
      els.stats.append(sug);
    }
    if (wird && !wird.invalid) {
      const w = document.createElement("div");
      w.textContent = "أنت في جلسة ورد اليوم؛ جلسات التسميع داخل نطاق الورد تُسجَّل كمرتبطة به دون التأثير على تأكيد الورد في حياتي.";
      els.stats.append(w);
    }
  }

  // ---------- init ----------
  if (!Recognition) {
    els.start.disabled = true;
    setStatus("التعرف الصوتي غير متاح في هذا المتصفح (شائع في Firefox، وقد يفشل في Brave). جرّب Chrome أو Edge حديثًا عبر HTTPS؛ ويمكنك الاستماع والقراءة كالمعتاد.");
  } else {
    setStatus("اضغط «ابدأ التسميع» واقرأ من أي موضع؛ لا حاجة لاختيار آية أولًا.");
    ensureIndex().catch(() => setStatus("تعذر تحميل فهرس التسميع الآن؛ سنحاول مجددًا عند بدء الجلسة."));
  }
  reflectButtons();
  renderStats();
})();

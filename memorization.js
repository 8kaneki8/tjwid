(() => {
  "use strict";

  const root = document.getElementById("readingContent");
  const panel = document.querySelector(".mushaf-panel");
  const controls = document.querySelector(".reader-display-controls");
  if (!root || !panel || !controls) return;

  const STORAGE_KEY = "tajweed-memorization-progress-v1";
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const state = {
    active: false, hidden: false, paused: false, errorPaused: false,
    currentPage: null, pages: [], wordsByPage: new Map(), revealed: 0,
    recognition: null, starting: false, sessionStartedAt: 0, errors: 0, hints: 0
  };

  let lastReaderIdentity = "";

  const toolbar = document.createElement("section");
  toolbar.className = "memorization-toolbar";
  toolbar.setAttribute("aria-label", "اختبار الحفظ والتسميع الصوتي");
  toolbar.innerHTML = [
    '<div class="memorization-toolbar-head"><div><strong>اختبار الحفظ</strong><p>سمّع من ذاكرتك، وستظهر كل كلمة بعد التحقق منها.</p></div><span class="memorization-mic-state" id="memMicState">الميكروفون غير نشط</span></div>',
    '<div class="memorization-actions">',
    '<button type="button" id="memStart">بدء التسميع</button>',
    '<button type="button" id="memHide" aria-pressed="false">إخفاء الصفحة</button>',
    '<button type="button" id="memPause" disabled>إيقاف مؤقت</button>',
    '<button type="button" id="memResume" disabled>استكمال</button>',
    '<button type="button" id="memHint" disabled>تلميح للكلمة</button>',
    '<button type="button" id="memReset" disabled>إعادة الصفحة</button>',
    '<button type="button" id="memEnd" disabled>إنهاء الاختبار</button>',
    '</div>',
    '<div class="memorization-progress-row"><div class="memorization-page-nav"><button type="button" id="memPrevPage" aria-label="الصفحة السابقة">السابق</button><span id="memPageLabel">صفحة —</span><button type="button" id="memNextPage" aria-label="الصفحة التالية">التالي</button></div><span id="memProgressLabel">0 / 0 كلمة</span></div>',
    '<div class="memorization-progress-track" role="progressbar" aria-label="تقدم التسميع" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="memProgressTrack"><span id="memProgressBar"></span></div>',
    '<p class="memorization-status" id="memStatus" role="status" aria-live="polite">اختر «بدء التسميع» لإخفاء الصفحة والبدء.</p>',
    '<p class="memorization-note">التعرف الصوتي يعتمد على دعم المتصفح لخدمة Web Speech API واتصالها. لا يُعد هذا النظام حكمًا على صحة التجويد.</p>'
  ].join("");
  controls.insertAdjacentElement("afterend", toolbar);

  const $ = id => document.getElementById(id);
  const status = message => { $("memStatus").textContent = message; };
  const readProgress = () => {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      return value && typeof value === "object" ? value : {};
    } catch { return {}; }
  };
  const progressKey = page => {
    const surahText = $("currentLocation")?.textContent || "";
    const surah = surahText.split("·")[0].trim();
    return surah + ":" + (page ?? state.currentPage);
  };
  const saveProgress = () => {
    if (!Number.isInteger(state.currentPage)) return;
    const all = readProgress();
    all[progressKey()] = {
      revealed: state.revealed, errors: state.errors, hints: state.hints,
      updatedAt: Date.now()
    };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(all)); } catch {}
  };
  const normalize = value => String(value || "")
    .normalize("NFD")
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
    .replace(/[ـ]/g, "")
    .replace(/[ٱأإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[^\u0621-\u063A\u0641-\u064A0-9]/g, "")
    .trim();

  function scanReader() {
    const identity = ($("currentLocation")?.textContent || "").split("·")[0].trim();
    if (lastReaderIdentity && identity && identity !== lastReaderIdentity) {
      stopRecognition();
      state.active = false; state.hidden = false; state.paused = false; state.errorPaused = false;
      state.currentPage = null; state.revealed = 0;
      status("تغير موضع المصحف؛ انتهت جلسة الاختبار السابقة. ابدأ اختبارًا جديدًا.");
      $("memMicState").textContent = "الميكروفون غير نشط";
    }
    if (identity) lastReaderIdentity = identity;
    const text = root.querySelector(".ayah-text");
    if (!text) return;
    const pages = new Map();
    let page = null;
    for (const child of text.children) {
      if (child.classList.contains("page-number-marker")) {
        const match = child.textContent.match(/\d+/);
        page = match ? Number(match[0]) : page;
        continue;
      }
      if (!child.classList.contains("ayah")) continue;
      if (!Number.isInteger(page)) page = 1;
      child.dataset.memPage = String(page);
      const marker = child.querySelector(".ayah-marker");
      if (!child.dataset.memPrepared) {
        const verseText = [...child.childNodes]
          .filter(node => node !== marker)
          .map(node => node.textContent || "")
          .join("");
        const fragment = document.createDocumentFragment();
        let wordIndex = 0;
        for (const part of verseText.split(/(\s+)/u)) {
          if (!part) continue;
          if (/^\s+$/u.test(part)) {
            fragment.append(document.createTextNode(part));
          } else {
            const word = document.createElement("span");
            word.className = "memorization-word";
            word.textContent = part;
            word.dataset.memWord = String(wordIndex++);
            fragment.append(word);
          }
        }
        child.replaceChildren(fragment);
        if (marker) child.append(marker.cloneNode(true));
        child.dataset.memPrepared = "1";
      }
      if (!pages.has(page)) pages.set(page, []);
      pages.get(page).push(...child.querySelectorAll(".memorization-word"));
    }
    state.pages = [...pages.keys()].sort((a, b) => a - b);
    state.wordsByPage = pages;
    if (!state.pages.length) return;
    if (!state.pages.includes(state.currentPage)) state.currentPage = state.pages[0];
    applyVisibility();
    updateProgress();
    updatePageNav();
  }

  function applyVisibility() {
    for (const [page, words] of state.wordsByPage) {
      words.forEach((word, index) => {
        const concealed = state.hidden && page === state.currentPage && index >= state.revealed;
        word.classList.toggle("is-concealed", concealed);
        word.classList.toggle("is-revealed", state.hidden && page === state.currentPage && index < state.revealed);
        word.style.visibility = concealed ? "hidden" : "visible";
      });
    }
    $("memHide").setAttribute("aria-pressed", String(state.hidden));
    $("memHide").textContent = state.hidden ? "إظهار الصفحة" : "إخفاء الصفحة";
    panel.classList.toggle("memorization-active", state.active);
    root.querySelectorAll(".ayah").forEach(ayah => { ayah.style.pointerEvents = state.active ? "none" : ""; });
  }

  function updateProgress() {
    const words = state.wordsByPage.get(state.currentPage) || [];
    const total = words.length;
    const percent = total ? Math.round(state.revealed / total * 100) : 0;
    $("memProgressLabel").textContent = state.revealed + " / " + total + " كلمة";
    $("memProgressBar").style.width = percent + "%";
    $("memProgressTrack").setAttribute("aria-valuenow", String(percent));
    $("memPageLabel").textContent = "صفحة " + (state.currentPage || "—");
    $("memPause").disabled = !state.active || state.paused;
    $("memResume").disabled = !state.active || !state.paused || state.revealed >= total;
    $("memHint").disabled = !state.active || !total || state.revealed >= total;
    $("memReset").disabled = !state.currentPage;
    $("memEnd").disabled = !state.active;
    $("memPrevPage").disabled = !state.pages.length || state.pages.indexOf(state.currentPage) <= 0;
    $("memNextPage").disabled = !state.pages.length || state.pages.indexOf(state.currentPage) >= state.pages.length - 1;
    if (total && state.revealed >= total && state.hidden) {
      stopRecognition();
      state.paused = true;
      $("memMicState").textContent = "اكتملت الصفحة";
      status("أحسنت! أتممت تسميع الصفحة. يمكنك الانتقال للصفحة التالية أو إنهاء الاختبار.");
    }
  }

  function updatePageNav() {
    $("memPrevPage").disabled = !state.pages.length || state.pages.indexOf(state.currentPage) <= 0;
    $("memNextPage").disabled = !state.pages.length || state.pages.indexOf(state.currentPage) >= state.pages.length - 1;
  }

  function stopRecognition() {
    state.starting = false;
    if (state.recognition) {
      const current = state.recognition;
      state.recognition = null;
      current.onend = null;
      try { current.stop(); } catch {}
    }
    $("memMicState").textContent = "الميكروفون متوقف";
  }

  function startRecognition() {
    if (!SpeechRecognition) {
      status("هذا المتصفح لا يدعم التعرف الصوتي. جرّب Chrome أو Edge بإصدار حديث.");
      $("memMicState").textContent = "التعرف الصوتي غير مدعوم";
      return;
    }
    if (!state.active || state.paused || state.starting || state.recognition || state.revealed >= (state.wordsByPage.get(state.currentPage) || []).length) return;
    const recognition = new SpeechRecognition();
    state.recognition = recognition;
    state.starting = true;
    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 4;
    recognition.onstart = () => {
      state.starting = false;
      $("memMicState").textContent = "جارٍ الاستماع";
      status("استمع إليك الآن. انطق الكلمات بالترتيب الطبيعي.");
    };
    recognition.onresult = event => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (!result.isFinal) continue;
        const words = state.wordsByPage.get(state.currentPage) || [];
        const alternatives = Array.from(result).map(item => ({
          tokens: String(item.transcript || "").trim().split(/\s+/u).map(normalize).filter(Boolean),
          confidence: Number(item.confidence) || 0
        })).sort((a, b) => b.confidence - a.confidence);
        const candidate = alternatives.find(item => item.tokens.length) || { tokens: [] };
        for (const spoken of candidate.tokens) {
          if (!state.active || state.paused) break;
          const expected = words[state.revealed];
          if (!expected) break;
          const expectedText = normalize(expected.textContent);
          if (spoken === expectedText) {
            expected.classList.remove("memorization-error");
            expected.classList.add("is-revealed");
            expected.style.visibility = "visible";
            state.revealed++;
            saveProgress();
            updateProgress();
          } else if (state.revealed > 0 && spoken === normalize(words[state.revealed - 1]?.textContent)) {
            continue;
          } else {
            handleMistake(expected, spoken);
            break;
          }
        }
      }
    };
    recognition.onerror = event => {
      if (event.error === "no-speech" || event.error === "aborted") {
        $("memMicState").textContent = "في انتظار الصوت";
        return;
      }
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        state.paused = true;
        stopRecognition();
        status("لم يُسمح باستخدام الميكروفون. اسمح للموقع بالوصول إليه من إعدادات المتصفح ثم اضغط استكمال.");
      } else {
        $("memMicState").textContent = "تعذر الاتصال بالصوت";
        status("تعذر تشغيل التعرف الصوتي: " + event.error + ". يمكنك إعادة المحاولة.");
      }
    };
    recognition.onend = () => {
      if (state.recognition !== recognition) return;
      state.recognition = null;
      if (state.active && !state.paused && state.revealed < (state.wordsByPage.get(state.currentPage) || []).length) {
        window.setTimeout(startRecognition, 250);
      } else {
        $("memMicState").textContent = state.revealed >= (state.wordsByPage.get(state.currentPage) || []).length ? "اكتملت الصفحة" : "الميكروفون متوقف";
      }
    };
    try { recognition.start(); }
    catch {
      state.recognition = null;
      state.starting = false;
      status("تعذر بدء الميكروفون. تحقق من إذن الميكروفون ثم أعد المحاولة.");
    }
  }

  function beep() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      const context = new AudioContextClass();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 520;
      gain.gain.value = 0.045;
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.09);
      oscillator.onended = () => context.close();
    } catch {}
  }

  function handleMistake(word) {
    state.errors++;
    state.paused = true;
    state.errorPaused = true;
    word.classList.remove("memorization-error");
    void word.offsetWidth;
    word.classList.add("memorization-error");
    beep();
    stopRecognition();
    saveProgress();
    $("memMicState").textContent = "توقّف عند كلمة";
    status("لم أتمكن من مطابقة الكلمة المطلوبة. أعد المحاولة من نفس الموضع؛ لن نُظهر الكلمة تلقائيًا.");
    updateProgress();
  }

  function setPage(page, reset = false) {
    if (!state.pages.includes(page)) return;
    stopRecognition();
    state.currentPage = page;
    state.paused = !state.active;
    state.errorPaused = false;
    const saved = readProgress();
    const surahText = $("currentLocation")?.textContent || "";
    const surah = surahText.split("·")[0].trim();
    const record = saved[surah + ":" + page];
    state.revealed = reset ? 0 : Math.min(Number(record?.revealed) || 0, (state.wordsByPage.get(page) || []).length);
    state.hidden = state.active;
    applyVisibility();
    updateProgress();
    if (state.active && !state.paused) startRecognition();
  }

  $("memStart").addEventListener("click", () => {
    scanReader();
    if (!state.pages.length) { status("لم تكتمل بيانات صفحة المصحف بعد."); return; }
    state.active = true;
    state.paused = false;
    state.errorPaused = false;
    state.hidden = true;
    const saved = readProgress()[progressKey()];
    state.revealed = Math.min(Number(saved?.revealed) || 0, (state.wordsByPage.get(state.currentPage) || []).length);
    state.errors = Number(saved?.errors) || 0;
    state.hints = Number(saved?.hints) || 0;
    state.sessionStartedAt = Date.now();
    applyVisibility();
    updateProgress();
    status("تم إخفاء الصفحة. ابدأ التسميع بصوت واضح وبالترتيب.");
    startRecognition();
  });
  $("memHide").addEventListener("click", () => {
    scanReader();
    state.hidden = !state.hidden;
    applyVisibility();
    status(state.hidden ? "تم إخفاء كلمات الصفحة المحددة." : "تم إظهار كلمات الصفحة المحددة.");
  });
  $("memPause").addEventListener("click", () => {
    state.paused = true;
    stopRecognition();
    status("تم إيقاف التسميع مؤقتًا. تقدمك محفوظ.");
    updateProgress();
  });
  $("memResume").addEventListener("click", () => {
    state.active = true;
    state.paused = false;
    state.errorPaused = false;
    state.hidden = true;
    applyVisibility();
    updateProgress();
    startRecognition();
  });
  $("memHint").addEventListener("click", () => {
    const word = (state.wordsByPage.get(state.currentPage) || [])[state.revealed];
    if (!word) return;
    word.style.visibility = "visible";
    word.classList.add("is-revealed", "is-hint");
    state.revealed++;
    state.hints++;
    saveProgress();
    updateProgress();
    status("تم إظهار الكلمة كتلميح. أكمل من الكلمة التالية.");
  });
  $("memReset").addEventListener("click", () => {
    stopRecognition();
    state.revealed = 0;
    state.errors = 0;
    state.hints = 0;
    state.paused = false;
    state.active = true;
    state.hidden = true;
    const all = readProgress();
    const surah = ($("currentLocation")?.textContent || "").split("·")[0].trim();
    delete all[surah + ":" + state.currentPage];
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(all)); } catch {}
    applyVisibility();
    updateProgress();
    startRecognition();
  });
  $("memEnd").addEventListener("click", () => {
    stopRecognition();
    state.active = false;
    state.paused = false;
    state.hidden = false;
    applyVisibility();
    updateProgress();
    $("memMicState").textContent = "انتهت الجلسة";
    const total = (state.wordsByPage.get(state.currentPage) || []).length;
    const summary = { page: state.currentPage, wordsRevealed: state.revealed, totalWords: total, errors: state.errors, hints: state.hints, durationMs: Math.max(0, Date.now() - state.sessionStartedAt), completed: total > 0 && state.revealed >= total, endedAt: new Date().toISOString() };
    try { const history = JSON.parse(localStorage.getItem("tajweed-memorization-sessions-v1") || "[]"); history.push(summary); localStorage.setItem("tajweed-memorization-sessions-v1", JSON.stringify(history.slice(-100))); } catch {}
    status("انتهى اختبار الحفظ. حُفظ ملخص الجلسة على هذا الجهاز.");
  });
  $("memPrevPage").addEventListener("click", () => {
    const index = state.pages.indexOf(state.currentPage);
    if (index > 0) setPage(state.pages[index - 1]);
  });
  $("memNextPage").addEventListener("click", () => {
    const index = state.pages.indexOf(state.currentPage);
    if (index >= 0 && index < state.pages.length - 1) setPage(state.pages[index + 1]);
  });

  const observer = new MutationObserver(() => {
    if (root.querySelector(".ayah-text")) scanReader();
  });
  observer.observe(root, { childList: true, subtree: true });
  scanReader();
})();
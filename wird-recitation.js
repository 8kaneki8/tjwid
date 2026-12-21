(function () {
  "use strict";
  // Web Speech fallback for the main practice panel and the wird page, used
  // when the backend ASR engine is unavailable. The ASR path in app.js is untouched.
  // We never record, store, or send audio ourselves; recognition is done by
  // the browser's own speech service, which may process audio per its policy.
  const $ = id => document.getElementById(id);
  const startButton = $("startPractice");
  const stopButton = $("stopPractice");
  const statusEl = $("practiceStatus");
  const liveEl = $("practiceLiveTranscript");
  const badge = $("asrAvailability");
  const panel = $("practice");
  if (!startButton || !stopButton || !statusEl) return;

  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let fallbackActive = false;
  let recognition = null;
  let wantListening = false;
  let fatalError = false;
  let restartTimer = null;
  let silenceTimer = null;
  let restartsWithoutResult = 0;
  let lastFinalNormalized = "";
  let stream = null;

  function setStatus(text) { statusEl.textContent = text; }
  function setLive(text) { if (liveEl) liveEl.textContent = text; }
  function normalize(text) {
    const fn = window.TAJWEED_PRACTICE && window.TAJWEED_PRACTICE.normalize;
    return String(text || "").trim().split(/\s+/).map(word => fn ? fn(word) : word).filter(Boolean).join(" ");
  }
  function cleanupStream() {
    if (stream) { stream.getTracks().forEach(track => track.stop()); stream = null; }
  }
  function clearTimers() {
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
    if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; }
  }
  function armSilenceTimer() {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      if (wantListening) setStatus("الميكروفون يعمل لكن لم أسمع كلمات واضحة بعد. اقرأ بصوت مسموع قرب الميكروفون، أو أوقف التسميع وحاول مجددًا.");
    }, 9000);
  }
  function reflectButtons() {
    const listening = wantListening;
    startButton.disabled = listening || !fallbackActive || !Recognition;
    startButton.textContent = listening ? "جارٍ الاستماع…" : "ابدأ التسميع بالميكروفون";
    stopButton.hidden = !listening;
    stopButton.disabled = !listening;
    if (panel) panel.classList.toggle("is-listening", listening);
  }
  function teardown(message) {
    wantListening = false;
    clearTimers();
    cleanupStream();
    if (recognition) {
      recognition.onresult = recognition.onerror = recognition.onend = recognition.onstart = recognition.onaudiostart = null;
      try { recognition.stop(); } catch {}
      recognition = null;
    }
    reflectButtons();
    if (message) setStatus(message);
  }

  function handleResult(event) {
    restartsWithoutResult = 0;
    armSilenceTimer();
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const transcript = result[0] ? result[0].transcript : "";
      if (!result.isFinal) { interim += transcript; continue; }
      const normalized = normalize(transcript);
      if (!normalized) continue;
      // Browsers sometimes repeat the same final segment; apply it once only.
      if (normalized === lastFinalNormalized) continue;
      lastFinalNormalized = normalized;
      setLive("تم التعرف: " + transcript.trim());
      const alternatives = [];
      for (let a = 1; a < result.length; a++) alternatives.push(result[a].transcript);
      if (window.TAJWEED_PRACTICE) window.TAJWEED_PRACTICE.applyTranscript(transcript, alternatives);
      else setLive("النص المعترف به: " + transcript.trim() + " (تعذر ربطه بالآيات المعروضة الآن).");
    }
    if (interim.trim()) setLive("أسمعك الآن: " + interim.trim());
  }

  function handleError(event) {
    const code = event && event.error ? event.error : "";
    if (code === "not-allowed" || code === "service-not-allowed") {
      fatalError = true;
      teardown("لم تسمح باستخدام الميكروفون. اسمح للموقع بالوصول إليه من إعدادات المتصفح ثم حاول مجددًا.");
    } else if (code === "audio-capture") {
      fatalError = true;
      teardown("تعذر فتح الميكروفون. تحقق من توصيله ومن صلاحيات المتصفح.");
    } else if (code === "language-not-supported") {
      fatalError = true;
      teardown("متصفحك لا يدعم التعرف الصوتي بالعربية هنا (قد يحدث هذا في Brave وFirefox). جرّب Chrome أو Edge حديثًا.");
    } else if (code === "no-speech") {
      setStatus("لم يلتقط الميكروفون كلمات. واصل القراءة بصوت واضح، أو أوقف التسميع وأعد المحاولة.");
    } else if (code === "network") {
      setStatus("تعذر الاتصال بخدمة التعرف الصوتي في المتصفح؛ فهي تحتاج إنترنت، وقد تفشل في Brave وFirefox. تحقق من الاتصال، أو جرّب Chrome أو Edge حديثًا.");
    } else if (code === "aborted") {
      // expected when we stop deliberately
    } else if (code) {
      setStatus("حدث خطأ في التعرف الصوتي (" + code + "). أوقف التسميع وحاول مجددًا.");
    }
  }

  function startRecognition() {
    if (!wantListening || fatalError) return;
    recognition = new Recognition();
    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;
    recognition.onstart = () => { setStatus("الميكروفون يعمل وأستمع إليك الآن. اقرأ الآية المحددة؛ الكلمات المطابقة تتلون على المصحف، وما يحتاج مراجعة يظهر بلون مختلف."); armSilenceTimer(); };
    recognition.onaudiostart = () => armSilenceTimer();
    recognition.onresult = handleResult;
    recognition.onerror = handleError;
    recognition.onend = () => {
      recognition = null;
      if (!wantListening || fatalError) { reflectButtons(); return; }
      // Chrome ends continuous sessions after pauses; resume a few times.
      if (restartsWithoutResult >= 6) {
        teardown("توقف الاستماع بعد صمت طويل. اضغط «ابدأ التسميع بالميكروفون» للمتابعة من حيث وصلت.");
        return;
      }
      restartsWithoutResult++;
      restartTimer = setTimeout(startRecognition, 350);
    };
    try { recognition.start(); }
    catch { teardown("تعذر بدء التعرف الصوتي في هذا المتصفح. جرّب Chrome أو Edge حديثًا عبر HTTPS."); }
  }

  async function start() {
    if (!fallbackActive || wantListening) return;
    if (!Recognition) {
      setStatus("متصفحك لا يدعم التعرف الصوتي (Web Speech)؛ وهذا شائع في Firefox. جرّب Chrome أو Edge حديثًا، أو استخدم إخفاء الآية للمراجعة.");
      return;
    }
    if (window.TAJWEED_PRACTICE && window.TAJWEED_PRACTICE.isComplete()) window.TAJWEED_PRACTICE.prepare();
    wantListening = true;
    fatalError = false;
    restartsWithoutResult = 0;
    lastFinalNormalized = "";
    reflectButtons();
    setStatus("جارٍ طلب صلاحية الميكروفون…");
    // Permission check only: tracks are stopped immediately, nothing is recorded.
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        cleanupStream();
      }
    } catch (error) {
      teardown(error && error.name === "NotAllowedError"
        ? "لم تسمح باستخدام الميكروفون. اسمح للموقع بالوصول إليه من إعدادات المتصفح ثم حاول مجددًا."
        : "تعذر فتح الميكروفون. تحقق من توصيله ومن صلاحيات المتصفح.");
      return;
    }
    if (!wantListening) return; // stopped while waiting for permission
    setLive("بانتظار قراءتك… اضغط أي آية في المصحف لتحديدها قبل التسميع.");
    startRecognition();
  }
  function stop(message) { teardown(message || "تم إيقاف التسميع. راجع الكلمات الملونة؛ التعرف مساعد وقد يخطئ."); }

  function activateFallback() {
    if (fallbackActive) return;
    fallbackActive = true;
    if (badge) badge.textContent = Recognition ? "بديل المتصفح جاهز" : "التعرف الصوتي غير مدعوم هنا";
    reflectButtons();
    if (Recognition) {
      setStatus("فعّلنا تعرف متصفحك الصوتي (ar-SA) داخل هذه الصفحة. اضغط آية لتحديدها ثم «ابدأ التسميع بالميكروفون». التعرف مساعد قد يخطئ، ولا نحفظ أو نرسل تسجيلات من عندنا؛ خدمة متصفحك هي التي تعالج الصوت.");
    } else {
      startButton.disabled = true;
      setStatus("متصفحك لا يدعم التعرف الصوتي البديل (وهذا شائع في Firefox، وقد يفشل التعرف الشبكي في Brave). يمكنك استخدام إخفاء الآية والمراجعة، أو تجربة Chrome أو Edge حديثًا.");
    }
  }
  function deactivateFallback() {
    fallbackActive = false;
    if (wantListening) teardown();
    reflectButtons();
  }

  // Intercept only in fallback mode; when ASR is ready app.js owns the buttons.
  document.addEventListener("click", event => {
    if (!fallbackActive) return;
    const id = event.target && event.target.id;
    if (id === "startPractice") { event.preventDefault(); event.stopPropagation(); start(); }
    else if (id === "stopPractice") { event.preventDefault(); event.stopPropagation(); stop(); }
    else if ((id === "resetPractice" || id === "nextPracticeAyah") && wantListening) stop("أوقفنا الاستماع؛ ابدأ التسميع من جديد للآية الحالية.");
  }, true);

  window.addEventListener("tajweed-asr-availability", event => {
    if (event.detail && event.detail.ready) deactivateFallback();
    else activateFallback();
  });
  window.addEventListener("tajweed-practice-complete", () => {
    if (fallbackActive && wantListening) stop("انتهى تسميع الآية. راجع الكلمات الملونة على المصحف؛ فقد يؤثر إسقاط كلمة أو دمجها في المطابقة، والتعرف مساعد قد يخطئ.");
  });
  window.addEventListener("pagehide", () => { if (wantListening) teardown(); });

  // If app.js already reported availability before this script ran:
  if (window.TAJWEED_ASR_AVAILABLE === false) activateFallback();
  else if (!String(window.TAJWEED_ASR_API_URL || "").trim()) {
    // No ASR endpoint configured at all: fallback without waiting for health check.
    setTimeout(() => { if (window.TAJWEED_ASR_AVAILABLE !== true) activateFallback(); }, 0);
  }
  reflectButtons();
})();

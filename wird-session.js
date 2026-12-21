(function () {
  "use strict";
  const HAYATI_ORIGIN = "https://8kaneki8.github.io";
  const HAYATI_URL = "https://8kaneki8.github.io/tnzim-alwkt/";
  const ACK_TIMEOUT_MS = 15000;
  const ACK_POLL_MS = 500;
  const session = window.TAJWEED_WIRD_SESSION;
  const $ = id => document.getElementById(id);
  const panel = $("dailyWirdSession");
  if (!session || session.invalid) {
    if (panel) panel.innerHTML = "<strong>تعذر فتح الورد</strong><p>بيانات الورد غير مكتملة أو غير صحيحة. ارجع إلى حياتي وافتح الورد من جديد.</p><a href='" + HAYATI_URL + "'>العودة إلى حياتي</a>";
    const reader = $("reader"); if (reader) reader.hidden = true;
    return;
  }
  const isExtra = session.mode === "extra";
  const kindLabel = isExtra ? "الورد الإضافي" : "الورد";
  const progressKey = "tajweed-wird-progress:" + session.token;
  const reachedKey = "tajweed-wird-reached-end:" + session.token;
  const pendingKey = "tajweed-wird-pending:" + session.token;
  const ackKey = isExtra ? "tajweed-extra-wird-ack:" + session.token : "tajweed-wird-ack:" + session.token;
  const requestKey = isExtra ? "hayati-extra-wird-completion-request" : "hayati-wird-completion-request";
  const COUNTS = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
  const indexOf = (surah, ayah) => COUNTS.slice(0, Number(surah) - 1).reduce((sum, n) => sum + n, 0) + Number(ayah);
  const startIndex = indexOf(session.startSurah, session.startAyah);
  const endIndex = indexOf(session.endSurah, session.endAyah);
  const inRange = (surah, ayah) => {
    const n = indexOf(surah, ayah);
    return Number.isInteger(Number(surah)) && Number.isInteger(Number(ayah)) && n >= startIndex && n <= endIndex;
  };

  let interacted = false;      // real user interaction (scroll / keys / navigation), not just opening
  let reachedEnd = false;      // end of range actually seen after interaction (or in a previous session)
  let sending = false;         // waiting for ACK; blocks double sends
  let settled = false;         // ACK ok received
  let ackTimer = null;
  let ackPoll = null;

  const finishButton = $("wirdFinishButton");
  const retryButton = $("wirdRetryButton");
  const resumeButton = $("wirdResumeButton");
  const statusEl = $("wirdStatus");

  function setStatus(text) { if (statusEl) statusEl.textContent = text; }
  function readJson(key) { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } }
  function writeJson(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }
  function removeKey(key) { try { localStorage.removeItem(key); } catch {} }

  function readSaved() {
    const x = readJson(progressKey);
    if (x && inRange(x.surah, x.ayah) && Number.isInteger(x.page) && x.page >= session.startPage && x.page <= session.endPage) return x;
    if (session.resumeSurah && session.resumeAyah && inRange(session.resumeSurah, session.resumeAyah)) {
      return { surah: session.resumeSurah, ayah: session.resumeAyah, page: Number(session.resumePage) || session.startPage };
    }
    return null;
  }
  function pageNow() { const p = Number($("pageJump")?.value); return Number.isInteger(p) ? p : session.startPage; }
  function updateProgress(page) {
    const clamped = Math.max(session.startPage, Math.min(session.endPage, Number(page) || session.startPage));
    const total = session.endPage - session.startPage + 1, done = clamped - session.startPage + 1;
    const bar = $("wirdProgressBar");
    if (bar) bar.style.transform = "scaleX(" + (done / total) + ")";
    if ($("wirdProgressLabel")) $("wirdProgressLabel").textContent = "الصفحات " + done + " من " + total + " · " + (total - done) + " متبقية";
  }

  function sendProgress(pos) {
    if (isExtra) return; // extra wird contract is completion-only
    const payload = { type: "TAJWEED_WIRD_PROGRESS", token: session.token, planId: session.planId, taskId: session.taskId, date: session.date, startPage: session.startPage, endPage: session.endPage, startSurah: session.startSurah, startAyah: session.startAyah, endSurah: session.endSurah, endAyah: session.endAyah, currentSurah: Number(pos.surah), currentAyah: Number(pos.ayah), currentPage: Number(pos.page), updatedAt: Date.now() };
    try { if (window.opener && !window.opener.closed) window.opener.postMessage(payload, HAYATI_ORIGIN); } catch {}
  }

  function refreshGate() {
    if (settled || sending) return;
    const pending = readJson(pendingKey);
    if (pending) return; // pending UI owns the buttons
    if (finishButton) {
      finishButton.disabled = !reachedEnd;
      finishButton.title = reachedEnd ? "" : "مرّر القراءة حتى آخر آية في النطاق أولًا";
    }
    if (retryButton) retryButton.hidden = true;
  }
  function markReachedEnd() {
    if (reachedEnd) return;
    reachedEnd = true;
    try { localStorage.setItem(reachedKey, "1"); } catch {}
    refreshGate();
    if (!settled && !sending && !readJson(pendingKey)) {
      setStatus("وصلت إلى نهاية النطاق. يمكنك الآن إنهاء " + kindLabel + " وتسجيله في حياتي.");
    }
  }

  function savePosition(pos, furthest) {
    if (!pos || !inRange(pos.surah, pos.ayah) || !Number.isInteger(pos.page) || pos.page < session.startPage || pos.page > session.endPage) return;
    const prior = readSaved();
    const saved = { surah: Number(pos.surah), ayah: Number(pos.ayah), page: Number(pos.page), updatedAt: Date.now() };
    // Furthest point only advances on real interaction, never merely by opening the link.
    let furthestIndex = prior && inRange(prior.furthestSurah, prior.furthestAyah) ? indexOf(prior.furthestSurah, prior.furthestAyah) : 0;
    if (interacted && furthest && inRange(furthest.surah, furthest.ayah)) {
      furthestIndex = Math.max(furthestIndex, indexOf(furthest.surah, furthest.ayah));
    }
    if (furthestIndex >= startIndex) {
      // store furthest as surah/ayah derived from the furthest node when available
      if (interacted && furthest && indexOf(furthest.surah, furthest.ayah) >= furthestIndex) {
        saved.furthestSurah = Number(furthest.surah); saved.furthestAyah = Number(furthest.ayah);
      } else if (prior && prior.furthestSurah) {
        saved.furthestSurah = prior.furthestSurah; saved.furthestAyah = prior.furthestAyah;
      }
    }
    writeJson(progressKey, saved);
    updateProgress(saved.page);
    sendProgress(saved);
    if (interacted && furthestIndex >= endIndex && pos.page >= session.endPage) markReachedEnd();
  }

  function visiblePositions() {
    const nodes = [...document.querySelectorAll("#readingContent .ayah")];
    const visible = nodes.filter(el => {
      const r = el.getBoundingClientRect();
      return r.bottom > window.innerHeight * 0.12 && r.top < window.innerHeight * 0.94;
    }).map(el => ({ surah: Number(el.dataset.surah), ayah: Number(el.dataset.ayah), page: pageNow() }))
      .filter(pos => inRange(pos.surah, pos.ayah));
    if (!visible.length) return null;
    visible.sort((a, b) => indexOf(a.surah, a.ayah) - indexOf(b.surah, b.ayah));
    return { first: visible[0], furthest: visible[visible.length - 1] };
  }
  function saveVisible() {
    const positions = visiblePositions();
    if (positions) savePosition(positions.first, positions.furthest);
  }
  function scrollToPosition(pos) {
    const node = document.querySelector('#readingContent .ayah[data-surah="' + pos.surah + '"][data-ayah="' + pos.ayah + '"]');
    if (node) node.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  async function resume() {
    interacted = true;
    const pos = readSaved() || { surah: session.startSurah, ayah: session.startAyah, page: session.startPage };
    const page = Number(pos.page) >= session.startPage && Number(pos.page) <= session.endPage ? Number(pos.page) : session.startPage;
    if (typeof window.TAJWEED_LOAD_PAGE !== "function") { setStatus("المصحف ما زال يُحمّل؛ حاول مرة أخرى بعد لحظات."); return; }
    if (resumeButton) resumeButton.disabled = true;
    try {
      await window.TAJWEED_LOAD_PAGE(page);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        scrollToPosition(pos);
        savePosition({ ...pos, page }, pos);
        if (resumeButton && !settled) resumeButton.disabled = false;
        setStatus("تم فتح آخر موضع وصلت إليه.");
        setTimeout(saveVisible, 450);
      }));
    } catch {
      if (resumeButton) resumeButton.disabled = false;
      setStatus("تعذر استكمال القراءة الآن؛ حاول مجددًا.");
    }
  }

  function completionPayload() {
    const base = {
      type: isExtra ? "TAJWEED_EXTRA_WIRD_COMPLETE" : "TAJWEED_WIRD_COMPLETE",
      token: session.token,
      planId: session.planId,
      date: session.date,
      startPage: session.startPage,
      endPage: session.endPage,
      startSurah: session.startSurah,
      startAyah: session.startAyah,
      endSurah: session.endSurah,
      endAyah: session.endAyah,
      requestId: session.token // stable: Hayati registration is idempotent per token
    };
    if (!isExtra) base.taskId = session.taskId;
    return base;
  }

  function stopAckWatch() {
    if (ackTimer) { clearTimeout(ackTimer); ackTimer = null; }
    if (ackPoll) { clearInterval(ackPoll); ackPoll = null; }
  }
  function showPending(message) {
    sending = false;
    stopAckWatch();
    if (finishButton) { finishButton.disabled = true; finishButton.hidden = false; }
    if (retryButton) { retryButton.hidden = false; retryButton.disabled = false; }
    setStatus(message || ("لم يصل تأكيد حياتي بعد. طلب إنهاء " + kindLabel + " محفوظ كمعلّق على هذا الجهاز؛ افتح حياتي ثم اضغط «إعادة إرسال التأكيد» بنفس الطلب، ولن يُسجَّل مرتين."));
  }
  function applyAck(data) {
    if (!data || data.token !== session.token) return;
    if (data.kind && data.kind !== (isExtra ? "extra" : "daily")) return;
    if (data.ok === true) {
      settled = true;
      sending = false;
      stopAckWatch();
      removeKey(pendingKey);
      if (finishButton) { finishButton.disabled = true; finishButton.hidden = false; finishButton.textContent = "✓ تم إنهاء " + kindLabel; }
      if (retryButton) retryButton.hidden = true;
      if (resumeButton) resumeButton.disabled = true;
      setStatus("ما شاء الله، تم تسجيل إنهاء " + kindLabel + " في حياتي بنجاح. يمكنك الرجوع الآن.");
    } else {
      showPending(data.message || ("تعذر تسجيل " + kindLabel + " في حياتي. الطلب ما زال معلّقًا؛ يمكنك إعادة إرساله."));
    }
  }
  function checkStoredAck() {
    const ack = readJson(ackKey);
    if (ack && ack.token === session.token) { applyAck(ack); return true; }
    return false;
  }
  function watchAck() {
    stopAckWatch();
    ackPoll = setInterval(checkStoredAck, ACK_POLL_MS);
    ackTimer = setTimeout(() => {
      if (!settled && sending) showPending();
    }, ACK_TIMEOUT_MS);
  }

  function sendCompletion() {
    if (settled || sending) return; // no double sends
    const payload = completionPayload();
    // Persist as pending first so reopening the link restores the exact same request.
    writeJson(pendingKey, { payload, savedAt: Date.now() });
    sending = true;
    if (finishButton) finishButton.disabled = true;
    if (retryButton) { retryButton.hidden = true; retryButton.disabled = true; }
    setStatus("جارٍ تسجيل إنهاء " + kindLabel + " في حياتي… بانتظار تأكيدها.");
    let delivered = false;
    // Channel 1: localStorage request (Hayati processes it when opened).
    if (writeJson(requestKey, payload)) delivered = true;
    // Channel 2: postMessage to the opener, when there is one. Both channels always.
    try {
      if (window.opener && !window.opener.closed) { window.opener.postMessage(payload, HAYATI_ORIGIN); delivered = true; }
    } catch {}
    if (!delivered) { showPending("تعذر إرسال التأكيد من هذا المتصفح. الطلب محفوظ كمعلّق؛ جرّب إعادة الإرسال أو افتح الورد من حياتي."); return; }
    if (checkStoredAck()) return;
    watchAck();
  }

  function finish() {
    if (settled || sending) return;
    if (!reachedEnd && !readJson(pendingKey)) {
      setStatus("أكمل القراءة حتى آخر آية في النطاق أولًا (مرّر الصفحة أو تنقّل بين الصفحات حتى النهاية)، ثم أنهِ " + kindLabel + ".");
      return;
    }
    if (!confirm("هل تؤكد أنك أنهيت " + kindLabel + " المحدد (صفحات " + session.startPage + " – " + session.endPage + ")؟")) return;
    sendCompletion();
  }
  function retry() {
    if (settled || sending) return;
    if (checkStoredAck()) return;
    sendCompletion(); // same token / same payload: idempotent
  }

  // ---- initial UI ----
  if ($("wirdRangeLabel")) $("wirdRangeLabel").textContent = "صفحات " + session.startPage + " – " + session.endPage + " · " + (session.endPage - session.startPage + 1) + " صفحة";
  if (isExtra) {
    if ($("wirdTitle")) $("wirdTitle").textContent = "ورد إضافي";
    if ($("wirdTopTitle")) $("wirdTopTitle").textContent = "جلسة الورد الإضافي";
    if (finishButton) finishButton.textContent = "إنهاء الورد الإضافي";
    setStatus("اقرأ حتى نهاية النطاق، ثم أنهِ الورد الإضافي ليُسجَّل في حياتي دون تغيير وردك اليومي.");
  } else if (finishButton) {
    finishButton.textContent = "أنهيت الورد";
  }
  if (resumeButton) resumeButton.addEventListener("click", resume);
  if (finishButton) finishButton.addEventListener("click", finish);
  if (retryButton) retryButton.addEventListener("click", retry);
  if ($("wirdExitLink")) $("wirdExitLink").href = HAYATI_URL;

  const saved = readSaved();
  updateProgress(saved ? saved.page : session.startPage);
  if (saved && resumeButton) resumeButton.textContent = "استكمال من آخر موضع";
  // Gate restored only from a previous session's real progress, not from opening now.
  try { if (localStorage.getItem(reachedKey) === "1") reachedEnd = true; } catch {}
  if (!reachedEnd && saved && inRange(saved.furthestSurah, saved.furthestAyah) && indexOf(saved.furthestSurah, saved.furthestAyah) >= endIndex) reachedEnd = true;

  const markInteracted = () => { interacted = true; requestAnimationFrame(saveVisible); };
  window.addEventListener("scroll", markInteracted, { passive: true });
  window.addEventListener("wheel", markInteracted, { passive: true });
  window.addEventListener("touchmove", markInteracted, { passive: true });
  window.addEventListener("keydown", markInteracted);
  ["nextSurah", "prevSurah", "goToPage"].forEach(id => { const el = $(id); if (el) el.addEventListener("click", () => { interacted = true; setTimeout(saveVisible, 600); }); });
  const root = $("readingContent");
  if (root) {
    root.addEventListener("click", () => { interacted = true; });
    const observer = new MutationObserver(() => requestAnimationFrame(saveVisible));
    observer.observe(root, { childList: true, subtree: true });
  }
  window.addEventListener("message", event => {
    if (event.origin === HAYATI_ORIGIN && event.data && event.data.type === "HAYATI_WIRD_ACK") applyAck(event.data);
  });
  window.addEventListener("storage", event => {
    if (event.key === ackKey && event.newValue) { try { applyAck(JSON.parse(event.newValue)); } catch {} }
  });

  // Restore state: settled ACK first, then a pending request from a previous visit.
  if (!checkStoredAck()) {
    const pending = readJson(pendingKey);
    if (pending && pending.payload && pending.payload.token === session.token) {
      reachedEnd = true; // gate was passed before the request was made
      showPending("وجدنا طلب إنهاء " + kindLabel + " معلّقًا من زيارة سابقة. سنعيد إرساله الآن بنفس الطلب؛ إن لم يصل التأكيد افتح حياتي ثم أعد الإرسال.");
      sendCompletion();
    } else {
      refreshGate();
      if (!reachedEnd) setStatus("اقرأ حتى آخر آية في النطاق (مرّر أو تنقّل حتى النهاية) لتفعيل زر إنهاء " + kindLabel + ".");
      else setStatus("وصلت سابقًا إلى نهاية النطاق. يمكنك إنهاء " + kindLabel + " وتسجيله في حياتي.");
    }
  }
})();

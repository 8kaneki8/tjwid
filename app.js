const DATA_URLS = { uthmani: "./data/quran-uthmani.txt", simple: "./data/quran-simple.txt" };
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
const paramsAtLoad = new URLSearchParams(window.location.search);
const rawWird = {
  mode: paramsAtLoad.get("mode") === "extra" ? "extra" : "plan",
  token: paramsAtLoad.get("token") || "",
  planId: paramsAtLoad.get("planId") || "",
  taskId: paramsAtLoad.get("taskId") || "",
  date: paramsAtLoad.get("date") || "",
  startSurah: Number(paramsAtLoad.get("startSurah") || paramsAtLoad.get("surah")),
  startAyah: Number(paramsAtLoad.get("startAyah") || paramsAtLoad.get("ayah")),
  endSurah: Number(paramsAtLoad.get("endSurah") || paramsAtLoad.get("end_surah")),
  endAyah: Number(paramsAtLoad.get("endAyah") || paramsAtLoad.get("end_ayah")),
  startPage: Number(paramsAtLoad.get("startPage")),
  endPage: Number(paramsAtLoad.get("endPage")),
  resumeSurah: Number(paramsAtLoad.get("resumeSurah")) || null,
  resumeAyah: Number(paramsAtLoad.get("resumeAyah")) || null,
  resumePage: Number(paramsAtLoad.get("resumePage")) || null
};
const validWird = /^[a-zA-Z0-9-]{12,100}$/.test(rawWird.token) &&
  Number.isInteger(rawWird.startSurah) && rawWird.startSurah >= 1 && rawWird.startSurah <= 114 &&
  Number.isInteger(rawWird.startAyah) && rawWird.startAyah >= 1 &&
  rawWird.startAyah <= EXPECTED_AYAHS[rawWird.startSurah - 1] &&
  Number.isInteger(rawWird.endSurah) && rawWird.endSurah >= rawWird.startSurah && rawWird.endSurah <= 114 &&
  Number.isInteger(rawWird.endAyah) && rawWird.endAyah >= 1 && rawWird.endAyah <= EXPECTED_AYAHS[rawWird.endSurah - 1] &&
  (rawWird.startSurah < rawWird.endSurah || rawWird.startAyah <= rawWird.endAyah) &&
  Number.isInteger(rawWird.startPage) && rawWird.startPage >= 1 &&
  Number.isInteger(rawWird.endPage) && rawWird.endPage >= rawWird.startPage && rawWird.endPage <= 604 &&
  (rawWird.mode === "extra" || (/^\d{4}-\d{2}-\d{2}$/.test(rawWird.date) &&
  !Number.isNaN(Date.parse(rawWird.date + "T00:00:00Z")) &&
  new Date(rawWird.date + "T00:00:00Z").toISOString().slice(0,10) === rawWird.date &&
  rawWird.planId && rawWird.taskId));
const state = { surahs: [], selected: null, query: "", script: "uthmani", tajweedEnabled: false, tajweedBySurah: new Map(), tajweedLoading: new Set(), reciter: "Minshawy_Murattal_128kbps", audioAyah: null, audioSurah: null, audioSources: [], audioSourceIndex: 0, wird: validWird ? rawWird : null, wirdCompleted: false, wirdPending: false, wirdPendingRecord: null };
const $ = id => document.getElementById(id);
const HAYATI_ORIGIN = "https://8kaneki8.github.io";
function wirdKeys() {
  if (window.WirdCore && state.wird) return window.WirdCore.keysFor(state.wird);
  const extra = state.wird?.mode === "extra";
  const token = state.wird?.token || "";
  return {
    progress: "tajweed-wird-progress:" + token,
    pending: (extra ? "tajweed-extra-wird-pending:" : "tajweed-wird-pending:") + token,
    ack: (extra ? "tajweed-extra-wird-ack:" : "tajweed-wird-ack:") + token,
    completionRequest: extra ? "hayati-extra-wird-completion-request" : "hayati-wird-completion-request"
  };
}
let wirdAckPollTimer = null, wirdAckTimeoutTimer = null;
function clearWirdAckTimers() {
  if (wirdAckPollTimer) clearInterval(wirdAckPollTimer);
  if (wirdAckTimeoutTimer) clearTimeout(wirdAckTimeoutTimer);
  wirdAckPollTimer = wirdAckTimeoutTimer = null;
}
function verseOrder(surah, ayah) {
  return EXPECTED_AYAHS.slice(0, surah - 1).reduce((sum, n) => sum + n, 0) + ayah;
}

const MUSHAF_PAGE_STARTS = Array.isArray(window.TAJWEED_PAGE_STARTS) ? window.TAJWEED_PAGE_STARTS : [];
const MUSHAF_PAGE_MAP_VALID = MUSHAF_PAGE_STARTS.length === 604 &&
  MUSHAF_PAGE_STARTS[0]?.surah === 1 && MUSHAF_PAGE_STARTS[0]?.ayah === 1 &&
  MUSHAF_PAGE_STARTS[603]?.surah === 112 && MUSHAF_PAGE_STARTS[603]?.ayah === 1 &&
  MUSHAF_PAGE_STARTS.every((item,index,array) => item && Number.isInteger(item.surah) &&
    item.surah >= 1 && item.surah <= 114 && Number.isInteger(item.ayah) && item.ayah >= 1 &&
    item.ayah <= EXPECTED_AYAHS[item.surah - 1] &&
    (index === 0 || verseOrder(item.surah,item.ayah) > verseOrder(array[index - 1].surah,array[index - 1].ayah)));
function pageForVerse(surah, ayah) {
  if (!MUSHAF_PAGE_MAP_VALID) return null;
  const target = verseOrder(Number(surah),Number(ayah));
  let low = 0, high = MUSHAF_PAGE_STARTS.length - 1, found = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const item = MUSHAF_PAGE_STARTS[mid];
    if (verseOrder(item.surah,item.ayah) <= target) { found = mid; low = mid + 1; }
    else high = mid - 1;
  }
  return found + 1;
}

function inWird(surah, ayah) {
  if (!state.wird) return true;
  const n = verseOrder(Number(surah), Number(ayah));
  return n >= verseOrder(state.wird.startSurah, state.wird.startAyah) &&
    n <= verseOrder(state.wird.endSurah, state.wird.endAyah);
}
function savedWirdPosition() {
  if (!state.wird) return null;
  try {
    const saved = JSON.parse(localStorage.getItem("tajweed-wird-progress:" + state.wird.token) || "null");
    if (saved && inWird(saved.surah, saved.ayah)) return saved;
  } catch {}
  if (state.wird.resumeSurah && state.wird.resumeAyah && inWird(state.wird.resumeSurah,state.wird.resumeAyah)) return {surah:state.wird.resumeSurah,ayah:state.wird.resumeAyah};
  return {surah:state.wird.startSurah,ayah:state.wird.startAyah};
}
function saveWirdPosition(surah, ayah) {
  if (!state.wird || !inWird(surah, ayah)) return;
  const position={surah:Number(surah),ayah:Number(ayah)};
  try { localStorage.setItem("tajweed-wird-progress:" + state.wird.token, JSON.stringify(position)); } catch {}
  updateWirdProgress(surah, ayah);
  reportWirdProgress(position);
}
function reportWirdProgress(position) {
  if (!state.wird || !position || !inWird(position.surah,position.ayah)) return;
  const payload={
    type:state.wird.mode==="extra"?"TAJWEED_EXTRA_WIRD_PROGRESS":"TAJWEED_WIRD_PROGRESS",token:state.wird.token,
    ...(state.wird.mode==="extra"?{}:{planId:state.wird.planId,taskId:state.wird.taskId,date:state.wird.date}),
    startPage:state.wird.startPage,endPage:state.wird.endPage,
    startSurah:state.wird.startSurah,startAyah:state.wird.startAyah,
    endSurah:state.wird.endSurah,endAyah:state.wird.endAyah,
    currentSurah:Number(position.surah),currentAyah:Number(position.ayah),updatedAt:Date.now()
  };
  try { if(window.opener&&!window.opener.closed) window.opener.postMessage(payload,HAYATI_ORIGIN); } catch {}
}
function updateWirdProgress(surah, ayah) {
  if (!state.wird) return;
  const start = verseOrder(state.wird.startSurah,state.wird.startAyah);
  const end = verseOrder(state.wird.endSurah,state.wird.endAyah);
  const current = Math.max(start,Math.min(end,verseOrder(surah,ayah)));
  const total = end-start+1, done = current-start+1;
  const bar = document.getElementById("wirdProgressBar");
  const label = document.getElementById("wirdProgressLabel");
  if (bar) bar.style.width = (done/total*100)+"%";
  if (label) label.textContent = "موضعك الحالي: "+done+" من "+total+" آية ضمن الورد · المتبقي حتى نهايته "+Math.max(0,total-done)+" آية";
  const finishButton = document.getElementById("wirdFinishButton");
  const pageMapMatches = MUSHAF_PAGE_MAP_VALID &&
    pageForVerse(state.wird.startSurah,state.wird.startAyah) === state.wird.startPage &&
    pageForVerse(state.wird.endSurah,state.wird.endAyah) === state.wird.endPage;
  const reachedEnd = Number(surah) === state.wird.endSurah && Number(ayah) >= state.wird.endAyah;
  if (finishButton && !state.wirdCompleted && !state.wirdPending && state.wirdPendingRecord) {
    finishButton.disabled = false;
    finishButton.textContent = "إعادة إرسال تأكيد الإنهاء";
    finishButton.title = "طلب الإكمال محفوظ كمعلّق؛ أعد إرساله إلى حياتي.";
  } else if (finishButton && !state.wirdCompleted && !state.wirdPending) {
    finishButton.disabled = !reachedEnd || !pageMapMatches;
    finishButton.title = !pageMapMatches ? "تعذر التحقق من حدود صفحات المصحف؛ لن يتم تسجيل الإكمال." :
      reachedEnd ? "وصلت إلى نهاية الورد؛ يمكنك إنهاؤه الآن." : "أكمل قراءة الصفحات المحددة حتى آخر آية لتفعيل الإنهاء.";
  }
  const status = document.getElementById("wirdFinishStatus");
  if (status && !pageMapMatches) status.textContent = "تعذر التحقق من مطابقة حدود الورد لصفحات المصحف؛ أعد فتح الورد من حياتي بعد تحديث التطبيق.";
}
function installWirdPanel() {
  if (!state.wird || document.getElementById("wirdSessionPanel")) return;
  const readerSection = document.querySelector(".reader-section");
  const heading = readerSection?.querySelector(".section-heading");
  const insertionPoint = heading || readerSection?.querySelector(".reader-tools") || readerSection;
  if (!insertionPoint) {
    const retry = () => {
      const target = document.querySelector(".reader-section .section-heading") ||
        document.querySelector(".reader-section .reader-tools") || document.querySelector(".reader-section");
      if (target) installWirdPanel();
    };
    requestAnimationFrame(retry);
    return;
  }
  const panel = document.createElement("section");
  panel.id = "wirdSessionPanel";
  panel.className = "wird-session-panel";
  panel.innerHTML = '<div class="wird-session-top"><div><strong>' + (state.wird.mode === "extra" ? "وردك الإضافي من حياتي" : "وردك من حياتي") + '</strong><p id="wirdRangeLabel"></p></div><span class="wird-session-mark">۞</span></div><div class="wird-progress-track"><span id="wirdProgressBar"></span></div><p id="wirdProgressLabel" aria-live="polite"></p><div class="wird-session-actions"><button type="button" id="wirdResumeButton">متابعة القراءة</button><button type="button" id="wirdFinishButton" disabled title="أكمل قراءة الصفحات المحددة حتى آخر آية لتفعيل الإنهاء.">إنهاء الورد</button><a href="https://8kaneki8.github.io/tnzim-alwkt/" id="wirdExitLink">الخروج دون إنهاء</a></div><p id="wirdFinishStatus" role="status" aria-live="polite"></p>';
  insertionPoint.insertAdjacentElement(heading ? "afterend" : "beforebegin",panel);
  document.body.classList.add("wird-mode");
  document.getElementById("wirdRangeLabel").textContent = "الصفحات "+state.wird.startPage+" – "+state.wird.endPage+" · من "+SURAH_NAMES[state.wird.startSurah-1]+" آية "+state.wird.startAyah+" إلى "+SURAH_NAMES[state.wird.endSurah-1]+" آية "+state.wird.endAyah;
  document.getElementById("wirdResumeButton").addEventListener("click",resumeWird);
  document.getElementById("wirdFinishButton").addEventListener("click",finishWird);
  updateWirdProgress(state.wird.startSurah,state.wird.startAyah);
  restoreWirdPending();
}
function resumeWird() {
  if (!state.wird) return;
  const pos=savedWirdPosition();
  selectSurah(pos.surah);
  requestAnimationFrame(()=>document.querySelector('.ayah[data-ayah="'+pos.ayah+'"]')?.scrollIntoView({behavior:"smooth",block:"center"}));
  saveWirdPosition(pos.surah,pos.ayah);
  document.getElementById("wirdFinishStatus").textContent="يمكنك متابعة القراءة من آخر موضع محفوظ.";
}
function readWirdPending() {
  try {
    const pending = JSON.parse(localStorage.getItem(wirdKeys().pending) || "null");
    if (pending && pending.payload && pending.payload.token === state.wird.token) return pending;
  } catch {}
  return null;
}
function clearWirdPending() {
  state.wirdPendingRecord = null;
  try { localStorage.removeItem(wirdKeys().pending); } catch {}
  try {
    const request = JSON.parse(localStorage.getItem(wirdKeys().completionRequest) || "null");
    if (request && request.token === state.wird.token) localStorage.removeItem(wirdKeys().completionRequest);
  } catch {}
}
function checkStoredWirdAck() {
  try {
    const ack = JSON.parse(localStorage.getItem(wirdKeys().ack) || "null");
    if (ack && ack.type === "HAYATI_WIRD_ACK" && ack.token === state.wird.token) {
      applyWirdAck(ack);
      return true;
    }
  } catch {}
  return false;
}
function restoreWirdPending() {
  if (!state.wird) return;
  state.wirdPendingRecord = readWirdPending();
  if (!state.wirdPendingRecord) return;
  if (checkStoredWirdAck()) return;
  document.getElementById("wirdFinishStatus").textContent =
    "وجدنا تأكيد إكمال معلّقًا من جلسة سابقة؛ نعيد إرساله إلى حياتي الآن…";
  sendWirdCompletion();
}
function sendWirdCompletion() {
  if (!state.wird || state.wirdCompleted || state.wirdPending) return;
  const payload = state.wirdPendingRecord ? state.wirdPendingRecord.payload : {
    type:state.wird.mode==="extra"?"TAJWEED_EXTRA_WIRD_COMPLETE":"TAJWEED_WIRD_COMPLETE",
    token:state.wird.token,
    ...(state.wird.mode==="extra"?{}:{planId:state.wird.planId,taskId:state.wird.taskId,date:state.wird.date}),
    startPage:state.wird.startPage,endPage:state.wird.endPage,
    startSurah:state.wird.startSurah,startAyah:state.wird.startAyah,
    endSurah:state.wird.endSurah,endAyah:state.wird.endAyah,
    completedAt:Date.now()
  };
  const attempts = (state.wirdPendingRecord ? state.wirdPendingRecord.attempts : 0) + 1;
  state.wirdPendingRecord = { payload, attempts, sentAt: Date.now() };
  try { localStorage.setItem(wirdKeys().pending, JSON.stringify(state.wirdPendingRecord)); } catch {}
  try { localStorage.setItem(wirdKeys().completionRequest, JSON.stringify(payload)); } catch {}
  state.wirdPending = true;
  const finishButton = document.getElementById("wirdFinishButton");
  if (finishButton) { finishButton.disabled = true; finishButton.textContent = "جارٍ انتظار تأكيد حياتي…"; }
  document.getElementById("wirdFinishStatus").textContent = "جارٍ إرسال تأكيد الإكمال إلى حياتي وانتظار رده…";
  try {
    if (window.opener && !window.opener.closed) window.opener.postMessage(payload, HAYATI_ORIGIN);
    else throw new Error("Hayati opener is unavailable");
  } catch (error) {
    /* No opener: the same-origin localStorage completion request written
       above is the delivery path; Hayati dedupes by token and ACKs back. */
  }
  clearWirdAckTimers();
  if (checkStoredWirdAck()) return;
  wirdAckPollTimer = setInterval(checkStoredWirdAck, 800);
  wirdAckTimeoutTimer = setTimeout(() => {
    clearWirdAckTimers();
    if (state.wirdCompleted) return;
    state.wirdPending = false;
    const button = document.getElementById("wirdFinishButton");
    if (button) { button.disabled = false; button.textContent = "إعادة إرسال تأكيد الإنهاء"; }
    document.getElementById("wirdFinishStatus").textContent =
      "لم يصل تأكيد حياتي بعد. إكمالك محفوظ كطلب معلّق على هذا الجهاز؛ افتح حياتي ثم اضغط «إعادة إرسال تأكيد الإنهاء» — لن يتكرر التسجيل لأن الطلب يحمل نفس الرمز.";
  }, 15000);
}
function finishWird() {
  if (!state.wird || state.wirdCompleted || state.wirdPending) return;
  if (state.wirdPendingRecord) { sendWirdCompletion(); return; }
  const saved = savedWirdPosition();
  const pageMapMatches = MUSHAF_PAGE_MAP_VALID &&
    pageForVerse(state.wird.startSurah,state.wird.startAyah) === state.wird.startPage &&
    pageForVerse(state.wird.endSurah,state.wird.endAyah) === state.wird.endPage;
  if (!pageMapMatches) {
    document.getElementById("wirdFinishStatus").textContent = "تعذر التحقق من حدود صفحات المصحف؛ لم يتم تسجيل الإكمال.";
    return;
  }
  const reachedEnd = saved && saved.surah === state.wird.endSurah && saved.ayah >= state.wird.endAyah;
  if (!reachedEnd) {
    document.getElementById("wirdFinishStatus").textContent = "أكمل الصفحات المحددة حتى آخر آية في الورد، وبعدها سيتاح لك زر الإنهاء.";
    return;
  }
  if (!confirm("هل انتهيت من قراءة صفحات وردك المحددة؟")) return;
  sendWirdCompletion();
}
function applyWirdAck(data) {
  if(!data||data.type!=="HAYATI_WIRD_ACK"||data.token!==state.wird?.token||state.wirdCompleted)return;
  clearWirdAckTimers();
  state.wirdPending=false;
  const status=document.getElementById("wirdFinishStatus");
  const button=document.getElementById("wirdFinishButton");
  if(data.ok){
    state.wirdCompleted=true;
    clearWirdPending();
    if(status)status.textContent=state.wird.mode==="extra"
      ?"ما شاء الله، أتممت وردك الإضافي وتم تسجيله في حياتي بنجاح."
      :"ما شاء الله، أتممت وردك القرآني اليوم وتم تسجيله في حياتي بنجاح.";
    if(button){button.textContent="✓ تم إنهاء الورد";button.disabled=true;}
    document.getElementById("wirdResumeButton").disabled=true;
    const exit=document.getElementById("wirdExitLink");if(exit)exit.textContent="جارٍ الرجوع إلى حياتي…";
    window.setTimeout(()=>{ window.location.assign("https://8kaneki8.github.io/tnzim-alwkt/"); },900);
  }else{
    clearWirdPending();
    if(status)status.textContent=data.message||"تعذر حفظ الإكمال في حياتي. حاول مرة أخرى.";
    if(button){button.textContent="إنهاء الورد";button.disabled=false;}
  }
}

window.addEventListener("message",event=>{
  if(event.origin!==HAYATI_ORIGIN)return;
  applyWirdAck(event.data);
});
window.addEventListener("storage",event=>{
  if(!state.wird||event.key!==wirdKeys().ack||!event.newValue)return;
  try{applyWirdAck(JSON.parse(event.newValue))}catch{}
});
let progressScrollQueued=false,lastVisibleWirdKey="";
window.addEventListener("scroll",()=>{
  if(!state.wird||state.wirdCompleted||progressScrollQueued)return;
  progressScrollQueued=true;
  requestAnimationFrame(()=>{
    progressScrollQueued=false;
    const nodes=[...document.querySelectorAll(".ayah")];
    const visible=nodes.find(node=>{
      const rect=node.getBoundingClientRect();
      return rect.bottom>window.innerHeight*.32&&rect.top<window.innerHeight*.82;
    });
    if(!visible)return;
    const ayah=Number(visible.dataset.ayah),key=state.selected+":"+ayah;
    if(key!==lastVisibleWirdKey&&inWird(state.selected,ayah)){
      lastVisibleWirdKey=key;
      saveWirdPosition(state.selected,ayah);
    }
  });
},{passive:true});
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

function renderSurahs() {
  const list = $("surahList"), select = $("surahSelect");
  list.replaceChildren();
  select.innerHTML = '<option value="">اختر السورة</option>';
  const q = state.query;
  const filtered = state.surahs.filter(s =>
    (!state.wird || (s.id >= state.wird.startSurah && s.id <= state.wird.endSurah)) &&
    (!q || s.name.includes(q) || s.ayahs.some(a => a.text.includes(q)))
  );
  if (state.wird) {
    const panel=$("surahList")?.closest(".surah-panel"); if(panel)panel.hidden=true;
    const search=$("searchInput")?.closest(".search-box"); if(search)search.hidden=true;
    const selector=$("surahSelect")?.closest(".select-wrap"); if(selector)selector.hidden=true;
    const side=document.querySelector(".side-nav"); if(side)side.hidden=true;
    document.querySelector(".hero")?.setAttribute("hidden","");
    document.querySelector(".about-section")?.setAttribute("hidden","");
  }
  $("surahCount").textContent = state.surahs.length ? state.surahs.length + " سورة" : "—";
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

function tajweedFragment(markup, expectedText) {
  const template = document.createElement("template");
  template.innerHTML = markup;
  template.content.querySelectorAll(".end").forEach(node => node.remove());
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
      const localAyah = surah.ayahs.find(item => item.number === parts[1]);
      if (localAyah && tajweedFragment(verse.text_uthmani_tajweed, localAyah.text)) annotated.set(parts[1], verse.text_uthmani_tajweed);
    }
    state.tajweedBySurah.set(surah.id, annotated);
    $("tajweedStatus").textContent = annotated.size === surah.verses
      ? "تم تحميل ألوان التجويد ومطابقة جميع آيات السورة مع النص العثماني."
      : "تم تلوين " + annotated.size + " من " + surah.verses + " آية بعد المطابقة الحرفية؛ تُركت الآيات غير المتطابقة دون تلوين حفاظًا على النص.";
  } catch (error) {
    $("tajweedStatus").textContent = error.message || "تعذر تحميل ألوان التجويد. يمكنك متابعة القراءة بالنص العثماني المعتاد.";
  } finally {
    state.tajweedLoading.delete(surah.id);
    if (state.selected === surah.id) renderAyahs(surah);
  }
}

function renderAyahs(surah) {
  const root = $("readingContent");
  root.replaceChildren();
  const heading = document.createElement("div");
  heading.className = "surah-heading";
  const title = document.createElement("h3");
  title.textContent = "سُورَةُ " + surah.name;
  const subtitle = document.createElement("p");
  subtitle.textContent = state.wird
    ? "آيات الورد المحدد · " + surah.ayahs.filter(a=>inWird(surah.id,a.number)).length + " آية ظاهرة"
    : surah.verses + " آية";
  heading.append(title, subtitle);
  root.append(heading);
  const text = document.createElement("div");
  text.className = "ayah-text";
  let previousPage = null;
  for (const ayah of surah.ayahs) {
    if (!inWird(surah.id,ayah.number)) continue;
    const page = pageForVerse(surah.id,ayah.number);
    if (page && page !== previousPage) {
      const pageMarker = document.createElement("div");
      pageMarker.className = "page-number-marker";
      pageMarker.textContent = "صفحة " + page;
      pageMarker.setAttribute("aria-label","بداية صفحة المصحف رقم " + page);
      text.append(pageMarker);
      previousPage = page;
    }
    const span = document.createElement("span");
    span.className = "ayah" + (state.audioAyah === ayah.number && state.audioSurah === surah.id ? " audio-current" : "");
    span.dataset.ayah = String(ayah.number);
    span.setAttribute("role", "button");
    span.setAttribute("tabindex", "0");
    span.setAttribute("aria-label", "استمع إلى الآية " + ayah.number);
    span.addEventListener("click", () => playAyah(ayah.number));
    span.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); playAyah(ayah.number); }
    });
    const markup = state.script === "uthmani" && state.tajweedEnabled ? state.tajweedBySurah.get(surah.id)?.get(ayah.number) : null;
    const colored = markup ? tajweedFragment(markup, ayah.text) : null;
    if (colored) span.append(colored); else span.append(document.createTextNode(ayah.text));
    span.append(document.createTextNode(" "));
    const marker = document.createElement("span");
    marker.className = "ayah-marker";
    marker.setAttribute("aria-label", "الآية " + ayah.number);
    marker.textContent = "۞" + ayah.number + " ";
    span.append(marker);
    text.append(span);
  }
  root.append(text);
}

function selectSurah(id) {
  const surah = state.surahs.find(s => s.id === Number(id));
  if (!surah || (state.wird && (surah.id < state.wird.startSurah || surah.id > state.wird.endSurah))) return;
  if (!surah.ayahs.length) {
    state.selected = surah.id;
    $("surahSelect").value = String(surah.id);
    $("currentLocation").textContent = surah.name + (pageForVerse(surah.id, state.wird ? state.wird.startSurah === surah.id ? state.wird.startAyah : surah.ayahs.find(a=>inWird(surah.id,a.number))?.number || 1 : 1) ? " · صفحة " + pageForVerse(surah.id, state.wird ? state.wird.startSurah === surah.id ? state.wird.startAyah : surah.ayahs.find(a=>inWird(surah.id,a.number))?.number || 1 : 1) : "");
    $("prevSurah").disabled = state.wird ? surah.id <= state.wird.startSurah : surah.id === 1;
    $("nextSurah").disabled = state.wird ? surah.id >= state.wird.endSurah : surah.id === 114;
    renderSurahs();
    showUnavailable("نص سورة " + surah.name + " غير متاح حاليًا؛ لم يتم إدراج نص بديل.");
    return;
  }
  if (state.selected !== surah.id) stopRecitation();
  state.selected = surah.id;
  $("surahSelect").value = String(surah.id);
  const firstVisibleAyah = state.wird ? surah.ayahs.find(item => inWird(surah.id,item.number))?.number : 1;
  const currentPage = firstVisibleAyah ? pageForVerse(surah.id,firstVisibleAyah) : null;
  $("currentLocation").textContent = surah.name + (currentPage ? " · صفحة " + currentPage : "");
  $("readerStatus").textContent = state.script === "simple"
    ? "الرسم المبسط · " + surah.verses + " آية (فحص بنيوي)"
    : "تم التحقق من " + surah.verses + " آية";
  $("prevSurah").disabled = state.wird ? surah.id <= state.wird.startSurah : surah.id === 1;
  $("nextSurah").disabled = state.wird ? surah.id >= state.wird.endSurah : surah.id === 114;
  renderSurahs();
  renderAyahs(surah);
  if (state.tajweedEnabled && state.script === "uthmani") loadTajweed(surah);
}

async function loadQuran(preferredSurah = null) {
  try {
    const response = await fetch(DATA_URLS[state.script], { cache: "no-store" });
    if (!response.ok) throw new Error("ملف " + DATA_URLS[state.script] + " غير موجود في المستودع.");
    const raw = await response.text();
    state.surahs = parseCorpus(raw);
    renderSurahs();
    $("readerStatus").textContent = "تم التحقق من 114 سورة و6236 آية";
    const params = new URLSearchParams(window.location.search);
    const linkedSurah = Number(params.get("startSurah") || params.get("surah"));
    const linkedAyah = Number(params.get("startAyah") || params.get("ayah"));
    installWirdPanel();
    if (params.has("token") && !state.wird) {
      const notice = document.createElement("section");
      notice.className = "wird-session-panel";
      notice.setAttribute("role","alert");
      notice.innerHTML = "<strong>تعذر تفعيل جلسة الورد</strong><p>بيانات الرابط غير مكتملة أو غير صحيحة؛ لذلك لم نعرض زر إنهاء قد يسجل إنجازًا غير موثوق. ارجع إلى حياتي وافتح الورد من جديد.</p><a href='https://8kaneki8.github.io/tnzim-alwkt/'>العودة إلى حياتي</a>";
      const target = document.querySelector(".reader-section .section-heading") || document.querySelector(".reader-section");
      target?.insertAdjacentElement("afterend",notice);
    }
    const resume = state.wird && params.get("openAtStart") !== "1" ? savedWirdPosition() : null;
    const hasLinkedLocation = !preferredSurah && Number.isInteger(linkedSurah) && linkedSurah >= 1 && linkedSurah <= 114 && Number.isInteger(linkedAyah) && linkedAyah >= 1 && linkedAyah <= EXPECTED_AYAHS[linkedSurah - 1];
    let saved = preferredSurah || (resume ? resume.surah : hasLinkedLocation ? linkedSurah : 1);
    if (!preferredSurah && !hasLinkedLocation) {
      try { const stored = Number(localStorage.getItem("tajweed-bookmark")); if (Number.isInteger(stored) && stored >= 1 && stored <= 114) saved = stored; } catch {}
    }
    selectSurah(saved);
    if (state.wird) {
      const pos=resume||{surah:state.wird.startSurah,ayah:state.wird.startAyah};
      if(state.selected!==pos.surah)selectSurah(pos.surah);
      requestAnimationFrame(()=>{
        const target=document.querySelector('.ayah[data-ayah="'+pos.ayah+'"]');
        if(target)target.scrollIntoView({behavior:"smooth",block:"center"});
      });
      updateWirdProgress(pos.surah,pos.ayah);
      updateAudioStatus("وردك محدد من حياتي؛ اضغط الآية لبدء الاستماع.");
    } else if (hasLinkedLocation && Number.isInteger(linkedAyah) && linkedAyah >= 1) {
      const target = document.querySelector('.ayah[data-ayah="' + linkedAyah + '"]');
      if (target) {
        target.classList.add("audio-current");
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        updateAudioStatus("موضع وردك من حياتي: اضغط الآية لبدء الاستماع.");
      }
    }
  } catch (error) {
    state.surahs = SURAH_NAMES.map((name, index) => ({
      id: index + 1, name, verses: EXPECTED_AYAHS[index], ayahs: []
    }));
    renderSurahs();
    showUnavailable(error.message || "تعذر تحميل ملف المصحف.");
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
  state.script = nextScript;
  state.tajweedEnabled = false;
  $("tajweedToggle").checked = false;
  $("tajweedToggle").disabled = nextScript === "simple";
  $("tajweedLegend").hidden = true;
  $("tajweedStatus").textContent = nextScript === "simple"
    ? "الرسم المبسط لا يدعم ألوان التجويد في هذه النسخة."
    : "يمكنك تفعيل ألوان أحكام التجويد أثناء القراءة.";
  await loadQuran(previousSurah);
});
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
$("bookmarkState").addEventListener("click", () => {
  if (!state.selected) return;
  try {
    localStorage.setItem("tajweed-bookmark", String(state.selected));
    $("bookmarkState").textContent = "♥ تم حفظ موضع القراءة";
  } catch { $("bookmarkState").textContent = "تعذر حفظ الموضع"; }
});
function scrollReaderToTop() {
  const heading = document.querySelector("#readingContent .surah-heading") ||
    document.querySelector(".mushaf-top");
  if (!heading) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const top = heading.getBoundingClientRect().top + window.scrollY - 88;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }));
}
function navigateSurah(direction) {
  const targetId = Number(state.selected) + direction;
  if (!Number.isInteger(targetId) || targetId < 1 || targetId > 114) return;
  if (state.wird && (targetId < state.wird.startSurah || targetId > state.wird.endSurah)) return;
  selectSurah(targetId);
  if (state.selected === targetId) scrollReaderToTop();
}
$("prevSurah").addEventListener("click", () => navigateSurah(-1));
$("nextSurah").addEventListener("click", () => navigateSurah(1));
const RECITATION_IDS = {
  Minshawy_Murattal_128kbps: 9,
  Abdul_Basit_Murattal_192kbps: 1,
  Alafasy_128kbps: 7,
  Husary_128kbps: 6
};
try {
  const savedReciter = localStorage.getItem("tajweed-reciter");
  if (Object.prototype.hasOwnProperty.call(RECITATION_IDS,savedReciter)) state.reciter = savedReciter;
} catch {}
$("reciterSelect").value = state.reciter;
function audioFallbackUrls(surahId, ayahNumber) {
  const pad = value => String(value).padStart(3, "0");
  const file = pad(surahId) + pad(ayahNumber) + ".mp3";
  const folder = state.reciter;
  return [
    "https://everyayah.com/data/" + folder + "/" + file,
    "https://cdn.mp3quran.net/verse/data/" + folder + "/" + file
  ];
}
function updateAudioStatus(message) { $("audioAyahStatus").textContent = message; }
function formatAudioTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60).toString().padStart(2, "0");
  return minutes + ":" + remainder;
}
function startAudioSource(index) {
  const audio = $("recitationAudio");
  const source = state.audioSources[index];
  if (!source) {
    updateAudioStatus("تعذر تحميل التلاوة من المصادر المتاحة. تحقق من اتصال الإنترنت ثم حاول مجددًا.");
    return;
  }
  state.audioSourceIndex = index;
  audio.pause();
  audio.muted = false;
  audio.volume = 1;
  audio.src = source;
  audio.load();
  updateAudioStatus("جارٍ تحميل الصوت…");
  const playRequest = audio.play();
  if (playRequest && typeof playRequest.catch === "function") {
    playRequest.catch(error => {
      if (error && error.name === "NotAllowedError") {
        updateAudioStatus("اضغط زر التشغيل داخل مشغل الصوت للسماح بالتشغيل.");
      } else {
        tryNextAudioSource(index);
      }
    });
  }
}
function tryNextAudioSource(failedIndex = state.audioSourceIndex) {
  // Ignore duplicate error notifications from the same failed source.
  if (failedIndex !== state.audioSourceIndex) return;
  if (failedIndex + 1 < state.audioSources.length) {
    startAudioSource(failedIndex + 1);
  } else {
    updateAudioStatus("فشل تحميل التلاوة. جرّب اتصالًا آخر أو أعد المحاولة لاحقًا.");
  }
}
function stopRecitation() {
  const audio = $("recitationAudio");
  audio.pause(); audio.removeAttribute("src"); audio.load();
  state.audioAyah = null; state.audioSurah = null;
  state.audioSources = []; state.audioSourceIndex = 0;
  $("playSelectedAyah").textContent = "تشغيل الآية";
  updateAudioStatus("تم إيقاف التلاوة.");
  document.querySelectorAll(".ayah.audio-current").forEach(node => node.classList.remove("audio-current"));
}
function playAyah(number) {
  const surah = state.surahs.find(item => item.id === state.selected);
  if (!surah || !inWird(surah.id,Number(number)) || !surah.ayahs.some(item => item.number === Number(number))) return;
  saveWirdPosition(surah.id,Number(number));
  state.audioAyah = Number(number);
  state.audioSurah = surah.id;
  state.audioSources = audioFallbackUrls(surah.id, Number(number));
  state.audioSourceIndex = 0;
  renderAyahs(surah);
  const active = document.querySelector('.ayah[data-ayah="' + number + '"]');
  if (active) active.scrollIntoView({ behavior: "smooth", block: "nearest" });
  $("playSelectedAyah").textContent = "إعادة تشغيل الآية";
  updateAudioStatus("جارٍ تحميل تلاوة سورة " + surah.name + " · الآية " + number + "…");
  // Start immediately inside the user's click gesture so browser autoplay rules do not block it.
  startAudioSource(0);
}
$("recitationAudio").addEventListener("error", () => {
  if (state.audioSources.length) tryNextAudioSource(state.audioSourceIndex);
});
$("recitationAudio").addEventListener("loadedmetadata", () => {
  const audio = $("recitationAudio");
  updateAudioStatus("مدة الآية: " + formatAudioTime(audio.duration));
});
$("recitationAudio").addEventListener("timeupdate", () => {
  const audio = $("recitationAudio");
  updateAudioStatus("وقت التلاوة: " + formatAudioTime(audio.currentTime) + " / " + formatAudioTime(audio.duration));
});
$("recitationAudio").addEventListener("playing", () => {
  updateAudioStatus("التلاوة تعمل الآن.");
});
function moveAudioAyah(direction) {
  const surah = state.surahs.find(item => item.id === state.selected); if (!surah) return;
  const firstAvailableAyah = surah.ayahs.find(item => inWird(surah.id,item.number))?.number || 1;
  const current = state.audioSurah === surah.id && state.audioAyah ? state.audioAyah : firstAvailableAyah;
  const next = current + direction; if (next < 1 || next > surah.verses || !inWird(surah.id,next)) return;
  playAyah(next);
}
$("reciterSelect").addEventListener("change", event => {
  state.reciter = Object.prototype.hasOwnProperty.call(RECITATION_IDS,event.target.value) ? event.target.value : "Minshawy_Murattal_128kbps";
  try { localStorage.setItem("tajweed-reciter",state.reciter); } catch {}
  if (state.audioAyah && state.audioSurah === state.selected) playAyah(state.audioAyah);
  else updateAudioStatus("تم اختيار القارئ. اختر آية لبدء الاستماع.");
});
$("playSelectedAyah").addEventListener("click", () => {
  const surah = state.surahs.find(item => item.id === state.selected);
  const firstAvailableAyah = surah?.ayahs.find(item => inWird(surah.id,item.number))?.number || 1;
  playAyah(state.audioAyah || firstAvailableAyah);
});
$("prevAyahAudio").addEventListener("click", () => moveAudioAyah(-1));
$("nextAyahAudio").addEventListener("click", () => moveAudioAyah(1));
$("recitationAudio").addEventListener("ended", () => {
  const surah = state.surahs.find(item => item.id === state.audioSurah);
  if (surah && state.audioAyah < surah.verses && inWird(surah.id,state.audioAyah+1)) playAyah(state.audioAyah + 1);
  else updateAudioStatus(state.wird ? "انتهت تلاوة الآية المحددة. يمكنك متابعة القراءة أو إنهاء الورد." : "انتهت تلاوة سورة " + (surah ? surah.name : "") + ".");
});
$("recitationAudio").addEventListener("play", () => { $("playSelectedAyah").textContent = "إعادة تشغيل الآية"; });
$("recitationAudio").addEventListener("pause", () => {
  if (!$("recitationAudio").ended && state.audioAyah) $("playSelectedAyah").textContent = "متابعة الآية";
});

/* Reader display controls: independent Quran text zoom and distraction-free reading. */
const READER_ZOOM_KEY = "tajweed-reader-zoom-v1";
const READER_ZOOM_LEVELS = [1,1.1,1.25,1.5,1.75,2,2.5];
let readerZoomIndex = 0;
function applyReaderZoom(index, persist = true) {
  readerZoomIndex = Math.max(0, Math.min(READER_ZOOM_LEVELS.length - 1, Number(index) || 0));
  const scale = READER_ZOOM_LEVELS[readerZoomIndex];
  const mushaf = document.querySelector(".mushaf-panel");
  if (mushaf) mushaf.style.setProperty("--reader-zoom", String(scale));
  const output = $("readerZoomValue");
  if (output) output.textContent = Math.round(scale * 100) + "%";
  const minus = $("readerZoomOut"), plus = $("readerZoomIn");
  if (minus) minus.disabled = readerZoomIndex === 0;
  if (plus) plus.disabled = readerZoomIndex === READER_ZOOM_LEVELS.length - 1;
  if (persist) {
    try { localStorage.setItem(READER_ZOOM_KEY, String(readerZoomIndex)); } catch {}
  }
}
try {
  const savedZoom = Number(localStorage.getItem(READER_ZOOM_KEY));
  applyReaderZoom(Number.isInteger(savedZoom) ? savedZoom : 0, false);
} catch { applyReaderZoom(0, false); }
$("readerZoomOut").addEventListener("click", () => applyReaderZoom(readerZoomIndex - 1));
$("readerZoomIn").addEventListener("click", () => applyReaderZoom(readerZoomIndex + 1));
$("readerZoomReset").addEventListener("click", () => applyReaderZoom(0));

const READER_FOCUS_KEY = "tajweed-reader-focus-v1";
function setReaderFocus(enabled, persist = true) {
  document.body.classList.toggle("reading-focus-mode", !!enabled);
  const button = $("readerFocusToggle");
  if (button) {
    button.setAttribute("aria-pressed", String(!!enabled));
    button.textContent = enabled ? "إنهاء وضع القراءة" : "وضع القراءة";
  }
  if (persist) {
    try { localStorage.setItem(READER_FOCUS_KEY, enabled ? "1" : "0"); } catch {}
  }
}
let savedFocus = false;
try { savedFocus = localStorage.getItem(READER_FOCUS_KEY) === "1"; } catch {}
setReaderFocus(savedFocus, false);
$("readerFocusToggle").addEventListener("click", () => {
  setReaderFocus(!document.body.classList.contains("reading-focus-mode"));
});

const mushafPanel = document.querySelector(".mushaf-panel");
function syncFullscreenButton() {
  const active = document.fullscreenElement === mushafPanel || document.body.classList.contains("reader-fullscreen-fallback");
  const button = $("readerFullscreenToggle");
  if (!button) return;
  button.setAttribute("aria-pressed", String(active));
  button.textContent = active ? "إنهاء ملء الشاشة" : "ملء الشاشة";
}
$("readerFullscreenToggle").addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (mushafPanel && mushafPanel.requestFullscreen) {
      await mushafPanel.requestFullscreen();
    } else {
      document.body.classList.toggle("reader-fullscreen-fallback");
    }
  } catch (error) {
    document.body.classList.toggle("reader-fullscreen-fallback");
  }
  syncFullscreenButton();
});
document.addEventListener("fullscreenchange", syncFullscreenButton);
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && document.body.classList.contains("reader-fullscreen-fallback")) {
    document.body.classList.remove("reader-fullscreen-fallback");
    syncFullscreenButton();
  }
});

loadQuran();

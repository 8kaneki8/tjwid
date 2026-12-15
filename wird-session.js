(function(){
"use strict";
const HAYATI_ORIGIN="https://8kaneki8.github.io";
const HAYATI_URL="https://8kaneki8.github.io/tnzim-alwkt/";
const session=window.TAJWEED_WIRD_SESSION;
const isExtra=session&&session.mode==="extra";
const $=id=>document.getElementById(id);
const panel=$("dailyWirdSession");
if(!session||session.invalid){
  if(panel){panel.innerHTML="<strong>تعذر فتح الورد</strong><p>بيانات الورد غير مكتملة أو غير صحيحة. ارجع إلى حياتي وافتح ورد اليوم من جديد.</p><a href='"+HAYATI_URL+"'>العودة إلى حياتي</a>";}
  const reader=$("reader");if(reader)reader.hidden=true;
  return;
}
const progressKey="tajweed-wird-progress:"+session.token;
const ackKey="tajweed-wird-ack:"+session.token;
const inRange=(surah,ayah)=>{
  const before=(s,a)=>{let total=0;for(let i=1;i<s;i++)total+=([7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6][i-1]||0);return total+a;};
  const n=before(Number(surah),Number(ayah));
  return n>=before(session.startSurah,session.startAyah)&&n<=before(session.endSurah,session.endAyah);
};
function readSaved(){
  try{const x=JSON.parse(localStorage.getItem(progressKey)||"null");if(x&&inRange(x.surah,x.ayah)&&Number.isInteger(x.page)&&x.page>=session.startPage&&x.page<=session.endPage)return x;}catch{}
  if(session.resumeSurah&&session.resumeAyah&&inRange(session.resumeSurah,session.resumeAyah)){
    return {surah:session.resumeSurah,ayah:session.resumeAyah,page:Number(session.resumePage)||session.startPage};
  }
  return null;
}
function pageNow(){const p=Number($("pageJump")?.value);return Number.isInteger(p)?p:session.startPage;}
function updateProgress(pos){
  const page=Math.max(session.startPage,Math.min(session.endPage,Number(pos?.page)||session.startPage));
  const total=session.endPage-session.startPage+1,done=page-session.startPage+1;
  if($("wirdProgressBar"))$("wirdProgressBar").style.width=(done/total*100)+"%";
  if($("wirdProgressLabel"))$("wirdProgressLabel").textContent="الصفحات "+done+" من "+total+" · "+(total-done)+" متبقية";
}
function sendProgress(pos){
  if(isExtra)return;
  const payload={type:"TAJWEED_WIRD_PROGRESS",token:session.token,planId:session.planId,taskId:session.taskId,date:session.date,startPage:session.startPage,endPage:session.endPage,startSurah:session.startSurah,startAyah:session.startAyah,endSurah:session.endSurah,endAyah:session.endAyah,currentSurah:Number(pos.surah),currentAyah:Number(pos.ayah),currentPage:Number(pos.page),updatedAt:Date.now()};
  try{if(window.opener&&!window.opener.closed)window.opener.postMessage(payload,HAYATI_ORIGIN);}catch{}
}
function savePosition(pos){
  if(!pos||!inRange(pos.surah,pos.ayah)||!Number.isInteger(pos.page)||pos.page<session.startPage||pos.page>session.endPage)return;
  const saved={surah:Number(pos.surah),ayah:Number(pos.ayah),page:Number(pos.page),updatedAt:Date.now()};
  try{localStorage.setItem(progressKey,JSON.stringify(saved));}catch{}
  updateProgress(saved);sendProgress(saved);
}
function visiblePosition(){
  const nodes=[...document.querySelectorAll("#readingContent .ayah")];
  const node=nodes.find(el=>{const r=el.getBoundingClientRect();return r.bottom>window.innerHeight*.30&&r.top<window.innerHeight*.82;});
  if(!node)return null;
  const surah=Number(node.dataset.surah),ayah=Number(node.dataset.ayah),page=pageNow();
  return inRange(surah,ayah)?{surah,ayah,page}:null;
}
function saveVisible(){const pos=visiblePosition();if(pos)savePosition(pos);}
function scrollToPosition(pos){
  const node=document.querySelector('#readingContent .ayah[data-surah="'+pos.surah+'"][data-ayah="'+pos.ayah+'"]');
  if(node)node.scrollIntoView({behavior:"smooth",block:"center"});
}
async function resume(){
  const pos=readSaved()||{surah:session.startSurah,ayah:session.startAyah,page:session.startPage};
  const page=Number(pos.page)>=session.startPage&&Number(pos.page)<=session.endPage?Number(pos.page):session.startPage;
  if(typeof window.TAJWEED_LOAD_PAGE!=="function"){if($("wirdStatus"))$("wirdStatus").textContent="المصحف ما زال يُحمّل؛ حاول مرة أخرى بعد لحظات.";return;}
  $("wirdResumeButton").disabled=true;
  try{
    await window.TAJWEED_LOAD_PAGE(page);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{scrollToPosition(pos);savePosition({...pos,page});$("wirdResumeButton").disabled=false;if($("wirdStatus"))$("wirdStatus").textContent="تم فتح آخر موضع وصلت إليه."; }));
  }catch{ $("wirdResumeButton").disabled=false;if($("wirdStatus"))$("wirdStatus").textContent="تعذر استكمال القراءة الآن؛ حاول مجددًا."; }
}
function applyAck(data){
  if(!data||data.token&&data.token!==session.token)return;
  const ok=data.ok===true;
  if(ok){
    if($("wirdFinishButton")){$("wirdFinishButton").disabled=true;$("wirdFinishButton").textContent="✓ تم إنهاء الورد";}
    if($("wirdResumeButton"))$("wirdResumeButton").disabled=true;
    if($("wirdStatus"))$("wirdStatus").textContent="ما شاء الله، تم تسجيل إنهاء الورد في حياتي بنجاح. يمكنك الرجوع الآن.";
  }else{
    if($("wirdFinishButton"))$("wirdFinishButton").disabled=false;
    if($("wirdStatus"))$("wirdStatus").textContent=data.message||"تعذر تسجيل الورد في حياتي. حاول مرة أخرى.";
  }
}
function finish(){
  if(isExtra||$("wirdFinishButton")?.disabled)return;
  if(!confirm("هل تؤكد أنك أنهيت الورد المحدد؟"))return;
  const payload={type:"TAJWEED_WIRD_COMPLETE",token:session.token,planId:session.planId,taskId:session.taskId,date:session.date,startPage:session.startPage,endPage:session.endPage,startSurah:session.startSurah,startAyah:session.startAyah,endSurah:session.endSurah,endAyah:session.endAyah};
  $("wirdFinishButton").disabled=true;
  $("wirdStatus").textContent="جارٍ تسجيل إنهاء الورد في حياتي…";
  try{
    if(window.opener&&!window.opener.closed)window.opener.postMessage(payload,HAYATI_ORIGIN);
    else localStorage.setItem("hayati-wird-completion-request",JSON.stringify({...payload,requestId:session.token+":"+Date.now()}));
  }catch{ $("wirdFinishButton").disabled=false;$("wirdStatus").textContent="تعذر إرسال التأكيد. افتح الورد مرة أخرى من حياتي."; }
}
$("wirdRangeLabel").textContent=(isExtra?"قراءة إضافية مستقلة":"صفحات "+session.startPage+" – "+session.endPage)+" · "+(session.endPage-session.startPage+1)+" صفحة";
if(isExtra){if($("wirdTitle"))$("wirdTitle").textContent="ورد إضافي";if($("wirdTopTitle"))$("wirdTopTitle").textContent="جلسة قراءة إضافية";if($("wirdFinishButton"))$("wirdFinishButton").hidden=true;if($("wirdResumeButton"))$("wirdResumeButton").textContent="ابدأ القراءة";if($("wirdStatus"))$("wirdStatus").textContent="هذه جلسة قراءة إضافية مستقلة؛ لا تغيّر إنجاز الورد اليومي أو خطتك في حياتي.";}
$("wirdResumeButton").addEventListener("click",resume);
$("wirdFinishButton").addEventListener("click",finish);
$("wirdExitLink").href=HAYATI_URL;
$("wirdExitLink").addEventListener("click",()=>{});
const saved=readSaved();updateProgress(saved||{page:session.startPage});
if(saved&&$("wirdResumeButton"))$("wirdResumeButton").textContent=isExtra?"استكمال القراءة من آخر موضع":"استكمال من آخر موضع";
window.addEventListener("scroll",()=>requestAnimationFrame(saveVisible),{passive:true});
const root=$("readingContent");
if(root){const observer=new MutationObserver(()=>requestAnimationFrame(saveVisible));observer.observe(root,{childList:true,subtree:true});}
window.addEventListener("message",event=>{if(event.origin===HAYATI_ORIGIN&&event.data?.type==="HAYATI_WIRD_ACK"&&event.data.token===session.token)applyAck(event.data);});
window.addEventListener("storage",event=>{if(event.key===ackKey&&event.newValue){try{applyAck(JSON.parse(event.newValue));}catch{}}});
try{const prior=JSON.parse(localStorage.getItem(ackKey)||"null");if(prior)applyAck(prior);}catch{}
})();
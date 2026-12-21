/* Wird core: pure logic shared by wird.html, index (app.js/memorization.js)
   and the Node unit tests. No DOM, no storage, no network here.
   Browser: attaches window.WirdCore. Node tests: evaluated with a module stub. */
(function (global) {
  "use strict";

  var EXPECTED_AYAHS = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
  var HAYATI_ORIGIN = "https://8kaneki8.github.io";
  var HAYATI_URL = "https://8kaneki8.github.io/tnzim-alwkt/";

  function verseOrder(surah, ayah) {
    var sum = 0;
    for (var i = 0; i < surah - 1; i++) sum += EXPECTED_AYAHS[i];
    return sum + ayah;
  }

  /* ---- Arabic normalization for speech matching (never alters displayed text) ---- */
  function normalizeWord(value) {
    return String(value == null ? "" : value)
      .normalize("NFD")
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")   /* tashkeel, dagger alif, waqf marks */
      .replace(/\u0640/g, "")                        /* tatweel */
      .replace(/[ٱأإآٲٳ]/g, "ا")               /* hamza/wasla alifs -> alif */
      .replace(/ى/g, "ي")                        /* alif maksura -> ya */
      .replace(/ة/g, "ه")                        /* ta marbuta -> ha (ASR varies) */
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/ء/g, "")                         /* standalone hamza often dropped by ASR */
      .replace(/[^\u0621-\u063A\u0641-\u064A0-9]/g, "")
      .trim();
  }

  /* Looser fold: collapse long-vowel (madd) letters and doubled letters so
     Uthmani spellings (ٱلصَّلَوٰة، مَٰلِك) meet ASR spellings (الصلاة، مالك).
     Only ever compared against the next expected word(s), never free search. */
  function maddFold(normalized) {
    return String(normalized || "")
      .replace(/[اوي]/g, "")
      .replace(/(.)\1+/g, "$1");
  }

  function wordsMatch(spokenRaw, expectedRaw) {
    var spoken = normalizeWord(spokenRaw);
    var expected = normalizeWord(expectedRaw);
    if (!spoken || !expected) return false;
    if (spoken === expected) return true;
    /* Madd folding only for Uthmani dagger-alif spellings (ٱلصَّلَوٰة، مَٰلِك),
       so قال never matches قُلْ just because a madd letter was folded away. */
    var uthmaniMadd = /\u0670/.test(String(expectedRaw || "")) || /\u0670/.test(String(spokenRaw || ""));
    var sf = maddFold(spoken), ef = maddFold(expected);
    if (uthmaniMadd && sf.length >= 2 && sf === ef) return true;
    /* Definite article sometimes merged/dropped by ASR at phrase starts. */
    var stripAl = function (w) { return w.indexOf("ال") === 0 && w.length > 3 ? w.slice(2) : w; };
    if (stripAl(spoken) === stripAl(expected)) return true;
    return uthmaniMadd && maddFold(stripAl(spoken)) === maddFold(stripAl(expected)) &&
      maddFold(stripAl(spoken)).length >= 2;
  }

  function tokenize(text) {
    return String(text || "").split(/\s+/u).map(normalizeWord).filter(Boolean);
  }

  /* Match a spoken token stream against expected words starting at startIndex.
     Handles: exact/folded match, ASR joining two words or splitting one,
     repeating the previous word (waqf + restart), skipping 1-2 words
     (skipped words are marked "review", never silently matched).
     Returns { index, matched:[idx], review:[idx], unmatched:[token] }. */
  function matchSequence(expectedWords, spokenTokens, startIndex) {
    var expected = expectedWords.slice(); /* raw: dagger-alif info must survive */
    var tokens = (spokenTokens || []).map(normalizeWord).filter(Boolean);
    var p = Math.max(0, startIndex | 0);
    var matched = [], review = [], unmatched = [];
    var i = 0;
    while (i < tokens.length && p < expected.length) {
      var token = tokens[i];
      if (wordsMatch(token, expected[p])) { matched.push(p); p++; i++; continue; }
      /* ASR joined the next two expected words into one token (يا أيها -> ياأيها) */
      if (p + 1 < expected.length && wordsMatch(token, expected[p] + expected[p + 1])) {
        matched.push(p, p + 1); p += 2; i++; continue;
      }
      /* ASR split one expected word into two tokens */
      if (i + 1 < tokens.length && wordsMatch(token + tokens[i + 1], expected[p])) {
        matched.push(p); p++; i += 2; continue;
      }
      /* Repetition of the word just matched (stop and restart) — ignore. */
      if (p > 0 && wordsMatch(token, expected[p - 1])) { i++; continue; }
      /* Skipped one or two words: mark them for review, accept the match. */
      var jumped = false;
      for (var k = 1; k <= 2 && p + k < expected.length; k++) {
        if (wordsMatch(token, expected[p + k])) {
          for (var s = 0; s < k; s++) review.push(p + s);
          matched.push(p + k); p = p + k + 1; i++; jumped = true; break;
        }
      }
      if (jumped) continue;
      unmatched.push(token);
      if (review.indexOf(p) === -1) review.push(p);
      i++;
    }
    return { index: p, matched: matched, review: review, unmatched: unmatched };
  }

  /* Pick the recognition alternative that matches the most expected words. */
  function chooseAlternative(expectedWords, alternatives, startIndex) {
    var best = null;
    (alternatives || []).forEach(function (alt) {
      var tokens = Array.isArray(alt) ? alt : tokenize(alt);
      if (!tokens.length) return;
      var result = matchSequence(expectedWords, tokens, startIndex);
      var score = result.matched.length * 2 - result.unmatched.length;
      if (!best || score > best.score) best = { score: score, tokens: tokens, result: result };
    });
    return best;
  }

  /* ---- Wird link parsing/validation ---- */
  function parseWirdParams(search) {
    var params = new URLSearchParams(search || "");
    var mode = params.get("mode") === "extra" ? "extra" : "plan";
    var wird = {
      mode: mode,
      token: params.get("token") || "",
      planId: params.get("planId") || "",
      taskId: params.get("taskId") || "",
      date: params.get("date") || "",
      startSurah: Number(params.get("startSurah") || params.get("surah")),
      startAyah: Number(params.get("startAyah") || params.get("ayah")),
      endSurah: Number(params.get("endSurah") || params.get("end_surah")),
      endAyah: Number(params.get("endAyah") || params.get("end_ayah")),
      startPage: Number(params.get("startPage")),
      endPage: Number(params.get("endPage")),
      resumeSurah: Number(params.get("resumeSurah")) || null,
      resumeAyah: Number(params.get("resumeAyah")) || null,
      resumePage: Number(params.get("resumePage")) || null,
      openAtStart: params.get("openAtStart") === "1"
    };
    var errors = [];
    if (!/^[a-zA-Z0-9-]{12,100}$/.test(wird.token)) errors.push("token");
    if (!Number.isInteger(wird.startSurah) || wird.startSurah < 1 || wird.startSurah > 114) errors.push("startSurah");
    else if (!Number.isInteger(wird.startAyah) || wird.startAyah < 1 ||
      wird.startAyah > EXPECTED_AYAHS[wird.startSurah - 1]) errors.push("startAyah");
    if (!Number.isInteger(wird.endSurah) || wird.endSurah < 1 || wird.endSurah > 114) errors.push("endSurah");
    else if (!Number.isInteger(wird.endAyah) || wird.endAyah < 1 ||
      wird.endAyah > EXPECTED_AYAHS[wird.endSurah - 1]) errors.push("endAyah");
    if (!errors.length && verseOrder(wird.endSurah, wird.endAyah) < verseOrder(wird.startSurah, wird.startAyah)) {
      errors.push("range");
    }
    if (!Number.isInteger(wird.startPage) || wird.startPage < 1 || wird.startPage > 604) errors.push("startPage");
    if (!Number.isInteger(wird.endPage) || wird.endPage < wird.startPage || wird.endPage > 604) errors.push("endPage");
    if (mode === "plan") {
      if (!wird.planId) errors.push("planId");
      if (!wird.taskId) errors.push("taskId");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(wird.date) ||
        Number.isNaN(Date.parse(wird.date + "T00:00:00Z")) ||
        new Date(wird.date + "T00:00:00Z").toISOString().slice(0, 10) !== wird.date) errors.push("date");
    }
    return { wird: errors.length ? null : wird, errors: errors, mode: mode, raw: wird };
  }

  function inRange(wird, surah, ayah) {
    var n = verseOrder(Number(surah), Number(ayah));
    return n >= verseOrder(wird.startSurah, wird.startAyah) &&
      n <= verseOrder(wird.endSurah, wird.endAyah);
  }

  /* ---- Hayati integration contract (single source of truth) ---- */
  function keysFor(wird) {
    var extra = wird.mode === "extra";
    return {
      progress: "tajweed-wird-progress:" + wird.token,
      pending: (extra ? "tajweed-extra-wird-pending:" : "tajweed-wird-pending:") + wird.token,
      ack: (extra ? "tajweed-extra-wird-ack:" : "tajweed-wird-ack:") + wird.token,
      completionRequest: extra ? "hayati-extra-wird-completion-request" : "hayati-wird-completion-request"
    };
  }

  function completionPayload(wird) {
    var payload = {
      type: wird.mode === "extra" ? "TAJWEED_EXTRA_WIRD_COMPLETE" : "TAJWEED_WIRD_COMPLETE",
      token: wird.token,
      startPage: wird.startPage, endPage: wird.endPage,
      startSurah: wird.startSurah, startAyah: wird.startAyah,
      endSurah: wird.endSurah, endAyah: wird.endAyah,
      completedAt: Date.now()
    };
    if (wird.mode !== "extra") {
      payload.planId = wird.planId;
      payload.taskId = wird.taskId;
      payload.date = wird.date;
    }
    return payload;
  }

  function progressPayload(wird, position) {
    var payload = {
      type: wird.mode === "extra" ? "TAJWEED_EXTRA_WIRD_PROGRESS" : "TAJWEED_WIRD_PROGRESS",
      token: wird.token,
      startPage: wird.startPage, endPage: wird.endPage,
      startSurah: wird.startSurah, startAyah: wird.startAyah,
      endSurah: wird.endSurah, endAyah: wird.endAyah,
      currentSurah: Number(position.surah), currentAyah: Number(position.ayah),
      updatedAt: Date.now()
    };
    if (wird.mode !== "extra") {
      payload.planId = wird.planId;
      payload.taskId = wird.taskId;
      payload.date = wird.date;
    }
    return payload;
  }

  function isAckFor(wird, data) {
    return !!data && data.type === "HAYATI_WIRD_ACK" && data.token === wird.token;
  }

  var api = {
    EXPECTED_AYAHS: EXPECTED_AYAHS,
    HAYATI_ORIGIN: HAYATI_ORIGIN,
    HAYATI_URL: HAYATI_URL,
    verseOrder: verseOrder,
    normalizeWord: normalizeWord,
    maddFold: maddFold,
    wordsMatch: wordsMatch,
    tokenize: tokenize,
    matchSequence: matchSequence,
    chooseAlternative: chooseAlternative,
    parseWirdParams: parseWirdParams,
    inRange: inRange,
    keysFor: keysFor,
    completionPayload: completionPayload,
    progressPayload: progressPayload,
    isAckFor: isAckFor
  };

  global.WirdCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

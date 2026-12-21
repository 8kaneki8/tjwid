/*
 * recitation-core.js — نواة خوارزمية التسميع الذكي لمشروع «تجويد».
 *
 * نواة نقية (pure) بلا DOM وبلا شبكة: تعمل في المتصفح كسكربت عادي
 * (global: TajweedRecitationCore) وفي Node (module.exports إن توفر،
 * أو globalThis.TajweedRecitationCore بعد import).
 *
 * الفكرة باختصار:
 *  1) تطبيع عربي شامل لصورة الكلمة دون المساس بالنص الأصلي المعروض.
 *  2) فهرس مقلوب n-gram (ثنائي/ثلاثي) فوق تسلسل كلمات القرآن كاملًا،
 *     فيُقترح موضع البداية من أي مقطع — من منتصف آية أو عبر حدود الآيات —
 *     ثم تُسجَّل المرشحات بمحاذاة تسلسلية (DP) تتسامح مع خطأ تعرّف في كلمة،
 *     وإسقاط كلمة، وإضافة كلمة، ودمج كلمتين في واحدة أو تقسيم واحدة لاثنتين.
 *  3) متتبّع جلسة يتابع كلمة كلمة، ولا يحسم موضعًا غامضًا (متشابهات)،
 *     ولا يثبّت حالات من نتائج جزئية (interim)، ولا يقفز بسبب كلمة واحدة
 *     مختلفة؛ إعادة التحديد (relocation) تحتاج تسلسلًا مختلفًا متتاليًا
 *     وموضعًا جديدًا واثقًا.
 *
 * العتبات الموثقة (انظر THRESHOLDS):
 *  - قبول كلمة أثناء التتبع: similarity >= 0.72
 *      >= 0.85 : correct ، 0.72..0.85 : review (مقبولة لكن تحتاج مراجعة)
 *  - تحديد موضع واثق (decisive) في locate يتطلب مجتمعًا:
 *      عدد كلمات >= 4 ، matched/total >= 0.75 ، matchScore >= 0.68 ،
 *      margin (فارق أفضل مرشح عن ثاني مرشح متميز) >= 0.12 ، confidence >= 0.80
 *  - عبارة قصيرة (< 4 كلمات): confidence محددة بسقف 0.65 ولا تُحسم أبدًا.
 *  - مرشح ثانٍ قريب (فارقه <= 0.08 و matchScore له >= 0.80): غموض متشابهات،
 *      confidence محددة بسقف 0.55 ولا يُحسم الموضع؛ تُعاد المرشحات كلها.
 *  - ترجيح القرب من الموضع السابق: مكافأة ترتيب قصوى 0.15 تتناقص أسيًا
 *      مع المسافة بالكلمات (score = matchScore + nearBonus).
 *  - توقف طويل: فجوة > 15000ms بين كلمتين نهائيتين (قابلة للضبط).
 *  - إعادة التحديد: >= 4 كلمات مختلفة متتالية + مرشح decisive.
 *
 * ملاحظة تصميم: تصنيف كلمة مختلفة وحيدة (إضافة أم استبدال؟) يُؤجَّل كلمة
 * واحدة عمدًا: إن جاءت بعدها الكلمة المتوقعة فهي «added»، وإن جاءت الكلمة
 * التي بعد المتوقعة فهي «substituted». finish() يفرّغ أي كلمات معلقة
 * كاستبدالات. هذا يمنع القفز الخاطئ بالموضع بسبب كلمة زائدة واحدة.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) root.TajweedRecitationCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var THRESHOLDS = Object.freeze({
    acceptSimilarity: 0.72,      // قبول كلمة في التتبع
    correctSimilarity: 0.85,     // فوقها correct، ودونها حتى القبول review
    exactSimilarity: 0.92,       // تطابق شبه تام (تكرار/تخطٍّ)
    minLocateWords: 4,           // أقل عدد كلمات لحسم موضع
    decisiveMatchRatio: 0.75,    // matched/total لحسم الموضع
    decisiveMatchScore: 0.68,    // matchScore لحسم الموضع
    decisiveMargin: 0.12,        // تميّز أفضل مرشح عن الثاني
    decisiveConfidence: 0.8,     // confidence لحسم الموضع
    ambiguousMargin: 0.08,       // فارق أصغر من هذا = غموض متشابهات
    ambiguousSecondScore: 0.8,   // matchScore الثاني الذي يجعل الغموض حقيقيًا
    shortPhraseConfidenceCap: 0.65,
    ambiguousConfidenceCap: 0.55,
    nearBonusMax: 0.15,
    longPauseMs: 15000,
    relocationWords: 4,          // كلمات مختلفة متتالية قبل إعادة التحديد
    maxMismatchBuffer: 12,       // سقف ذاكرة الكلمات المختلفة قبل الانزلاق
  });

  /* ---------------- التطبيع ---------------- */

  // علامات تُحذف كليًا: تشكيل، ألف خنجرية صغيرة (ٰ)، تطويل، علامات وقف،
  // علامات عثمانية صغيرة، صفر العرض، أرقام، ترقيم.
  var STRIP_RE = /[ً-ٰٟۖ-ۭـ‌-‏‪-‮⁦-⁩]/g;
  var PUNCT_RE = /[.,;:!?؟،؛«»"“”'‘’()\[\]{}<>|/\\@#$%^&*_+=~`﴾﴿۝۞•·\-–—…]/g;

  /**
   * normalizeWord(word) -> صورة مطبّعة للمقارنة فقط (النص الأصلي لا يتغير).
   * همزات وألفات -> ا، ى -> ي، ة -> ه، ؤ -> و، ئ -> ي، همزة منفردة تُحذف،
   * ألف عثمانية صغيرة (ٰ) تُحذف (الرحمٰن -> الرحمن، هٰذا -> هذا، ذٰلك -> ذلك).
   */
  function normalizeWord(word) {
    if (word == null) return "";
    var s = String(word);
    s = s.replace(/ﷲ/g, "الله");
    s = s.replace(STRIP_RE, "");
    s = s
      .replace(/[أإآٱٲٳ]/g, "ا")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/ء/g, "")
      .replace(/ی/g, "ي") // ي فارسية
      .replace(/ک/g, "ك") // ك فارسية
      .replace(/ھ/g, "ه");
    // إبقاء الحروف العربية فقط (بعد التحويلات أعلاه)
    s = s.replace(/[^ء-ي]/g, "");
    return s;
  }

  /**
   * tokenize(text) -> كلمات بصورتها الأصلية (دون ترقيم/علامات وقف منفردة).
   * المقارنة الداخلية تطبّع كل كلمة بـ normalizeWord.
   */
  function tokenize(text) {
    if (text == null) return [];
    if (Array.isArray(text)) {
      var out = [];
      text.forEach(function (t) { out.push.apply(out, tokenize(t)); });
      return out;
    }
    return String(text)
      .replace(PUNCT_RE, " ")
      .split(/\s+/)
      .filter(function (t) { return t && normalizeWord(t).length > 0; });
  }

  function toNorms(words) {
    return tokenize(words).map(normalizeWord).filter(Boolean);
  }

  /* ---------------- تشابه الكلمات ---------------- */

  // بدائل صوتية شائعة في أخطاء التعرّف/النطق: كلفة استبدال منخفضة.
  var PHONETIC_PAIRS = {};
  ["صس", "طت", "ضد", "ظز", "ظذ", "زذ", "ثس", "ثت", "قك", "حه", "عء",
   "غخ", "فب", "جش", "لن", "مر", "اإ"].forEach(function (p) {
    PHONETIC_PAIRS[p[0] + p[1]] = true;
    PHONETIC_PAIRS[p[1] + p[0]] = true;
  });
  var LONG_VOWELS = { "ا": 1, "و": 1, "ي": 1 };

  function subCost(a, b) {
    if (a === b) return 0;
    if (PHONETIC_PAIRS[a + b]) return 0.35;
    if (LONG_VOWELS[a] && LONG_VOWELS[b]) return 0.6;
    return 1;
  }
  function indelCost(ch) {
    if (LONG_VOWELS[ch]) return 0.45; // حرف مد زائد/ناقص شائع في التعرّف
    if (ch === "ل") return 0.6;       // لام التعريف/الإدغام
    return 1;
  }

  function editSimilarity(a, b) {
    if (a === b) return 1;
    if (!a || !b) return 0;
    var la = a.length, lb = b.length;
    var prev = [], cur = [], i, j;
    prev[0] = 0;
    for (j = 1; j <= lb; j++) prev[j] = prev[j - 1] + indelCost(b[j - 1]);
    for (i = 1; i <= la; i++) {
      cur[0] = prev[0] + indelCost(a[i - 1]);
      for (j = 1; j <= lb; j++) {
        cur[j] = Math.min(
          prev[j - 1] + subCost(a[i - 1], b[j - 1]),
          prev[j] + indelCost(a[i - 1]),
          cur[j - 1] + indelCost(b[j - 1])
        );
      }
      var tmp = prev; prev = cur; cur = tmp;
    }
    var dist = prev[lb];
    return Math.max(0, Math.min(1, 1 - dist / Math.max(la, lb)));
  }

  // صور بديلة شائعة: سقوط و/ف العطف، سقوط «ال»، طيّ الحرف المكرر (الله/اله).
  function variants(w) {
    var set = [w];
    var noConj = /^[وف]/.test(w) && w.length > 3 ? w.slice(1) : w;
    if (noConj !== w) set.push(noConj);
    [w, noConj].forEach(function (v) {
      if (v.indexOf("ال") === 0 && v.length > 3) set.push(v.slice(2));
    });
    var collapsed = w.replace(/(.)\1+/g, "$1");
    if (collapsed !== w) set.push(collapsed);
    return set;
  }

  var simCache = new Map();
  /** wordSimilarity(a, b) -> 0..1 (بعد التطبيع، مع بدائل صوتية). */
  function wordSimilarity(a, b) {
    var na = normalizeWord(a), nb = normalizeWord(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    var cacheKey = na + "" + nb;
    var cached = simCache.get(cacheKey);
    if (cached != null) return cached;
    var result = wordSimilarityUncached(na, nb);
    if (simCache.size > 50000) simCache.clear();
    simCache.set(cacheKey, result);
    return result;
  }
  function wordSimilarityUncached(na, nb) {
    var best = editSimilarity(na, nb);
    var va = variants(na), vb = variants(nb);
    for (var i = 0; i < va.length; i++) {
      for (var j = 0; j < vb.length; j++) {
        if (va[i] === na && vb[j] === nb) continue;
        var s = editSimilarity(va[i], vb[j]) * 0.97; // خصم بسيط للصورة البديلة
        if (s > best) best = s;
      }
    }
    return Math.max(0, Math.min(1, best));
  }

  /* ---------------- بناء الفهرس ---------------- */

  /** parseQuranText(text): صيغة surah|ayah|text (سطور # تعليقات). */
  function parseQuranText(text) {
    var verses = [];
    String(text || "").split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line || line[0] === "#") return;
      var parts = line.split("|");
      if (parts.length < 3) return;
      var surah = parseInt(parts[0], 10), ayah = parseInt(parts[1], 10);
      if (!surah || !ayah) return;
      verses.push({ surah: surah, ayah: ayah, text: parts.slice(2).join("|").trim() });
    });
    return verses;
  }

  /**
   * buildIndex(verses) حيث verses = [{surah, ayah, text}].
   * يبني: sequence (تسلسل كلمات عالمي)، verseMap، فهرسًا مقلوبًا
   * unigram/bigram/trigram على الصور المطبّعة.
   */
  function buildIndex(verses) {
    var sequence = [];
    var verseMap = {};   // "s:a" -> {surah,ayah,start,end,wordCount,text}
    var verseList = [];
    var unigram = new Map(), bigram = new Map(), trigram = new Map();

    function push(map, key, pos) {
      var arr = map.get(key);
      if (arr) arr.push(pos); else map.set(key, [pos]);
    }

    (verses || []).forEach(function (v) {
      var words = tokenize(v.text);
      var start = sequence.length;
      words.forEach(function (w, wi) {
        sequence.push({
          surah: v.surah, ayah: v.ayah, wordIndex: wi,
          word: w, norm: normalizeWord(w), globalIndex: sequence.length,
        });
      });
      var info = {
        surah: v.surah, ayah: v.ayah, text: v.text,
        start: start, end: sequence.length - 1, wordCount: words.length,
      };
      verseMap[v.surah + ":" + v.ayah] = info;
      verseList.push(info);
    });

    for (var i = 0; i < sequence.length; i++) {
      push(unigram, sequence[i].norm, i);
      if (i + 1 < sequence.length) {
        push(bigram, sequence[i].norm + "" + sequence[i + 1].norm, i);
      }
      if (i + 2 < sequence.length) {
        push(trigram,
          sequence[i].norm + "" + sequence[i + 1].norm + "" + sequence[i + 2].norm, i);
      }
    }

    var index = {
      verses: verseList,
      verseMap: verseMap,
      sequence: sequence,
      words: sequence,
      size: sequence.length,
      unigram: unigram, bigram: bigram, trigram: trigram,
      verseInfo: function (surah, ayah) { return verseMap[surah + ":" + ayah] || null; },
      globalIndexOf: function (surah, ayah, wordIndex) {
        var info = verseMap[surah + ":" + ayah];
        if (!info) return -1;
        var wi = Math.max(0, Math.min(wordIndex || 0, info.wordCount));
        return info.start + wi;
      },
      positionOf: function (globalIndex) {
        if (!sequence.length) return null;
        if (globalIndex >= sequence.length) {
          var last = verseList[verseList.length - 1];
          return { surah: last.surah, ayah: last.ayah, wordIndex: last.wordCount };
        }
        var w = sequence[Math.max(0, globalIndex)];
        return { surah: w.surah, ayah: w.ayah, wordIndex: w.wordIndex };
      },
      locate: function (words, opts) { return locate(index, words, opts); },
    };
    return index;
  }

  /* ---------------- تحديد الموضع ---------------- */

  function pairGain(sim) {
    return sim >= THRESHOLDS.acceptSimilarity ? 0.55 + 0.45 * sim : -0.7 + 0.5 * sim;
  }

  // محاذاة DP بين كلمات مسموعة وتسلسل مرجعي يبدأ عند start.
  function alignQuery(index, queryNorms, start) {
    var seq = index.sequence;
    var n = queryNorms.length;
    var extra = Math.max(2, Math.ceil(n * 0.35)) + 2;
    var m = Math.min(seq.length - start, n + extra);
    if (m <= 0 || n === 0) return null;
    var NEG = -Infinity;
    var dp = [], prev = [];
    for (var i = 0; i <= n; i++) {
      dp.push(new Array(m + 1).fill(NEG));
      prev.push(new Array(m + 1).fill(null));
    }
    dp[0][0] = 0;
    function relax(i2, j2, val, from) {
      if (i2 > n || j2 > m) return;
      if (val > dp[i2][j2]) { dp[i2][j2] = val; prev[i2][j2] = from; }
    }
    for (var a = 0; a <= n; a++) {
      for (var b = 0; b <= m; b++) {
        var cur = dp[a][b];
        if (cur === NEG) continue;
        if (a < n && b < m) { // مطابقة/استبدال
          var sim = wordSimilarity(queryNorms[a], seq[start + b].norm);
          relax(a + 1, b + 1, cur + pairGain(sim),
            { i: a, j: b, op: "diag", sim: sim });
        }
        if (b < m) relax(a, b + 1, cur - 0.6, { i: a, j: b, op: "skipRef" });   // إسقاط
        if (a < n) relax(a + 1, b, cur - 0.6, { i: a, j: b, op: "skipQuery" }); // إضافة
        if (a + 1 < n && b < m) { // دمج: كلمتان مسموعتان = كلمة مرجعية
          var merged = queryNorms[a] + queryNorms[a + 1];
          if (Math.abs(merged.length - seq[start + b].norm.length) <= 2) {
            var simM = wordSimilarity(merged, seq[start + b].norm);
            relax(a + 2, b + 1, cur + pairGain(simM) - 0.05,
              { i: a, j: b, op: "merge", sim: simM });
          }
        }
        if (a < n && b + 1 < m) { // تقسيم: كلمة مسموعة = كلمتان مرجعيتان
          var joined = seq[start + b].norm + seq[start + b + 1].norm;
          if (Math.abs(queryNorms[a].length - joined.length) <= 2) {
            var simS = wordSimilarity(queryNorms[a], joined);
            relax(a + 1, b + 2, cur + pairGain(simS) - 0.05,
              { i: a, j: b, op: "split", sim: simS });
          }
        }
      }
    }
    var bestJ = -1, bestVal = NEG;
    for (var j = 1; j <= m; j++) {
      if (dp[n][j] > bestVal) { bestVal = dp[n][j]; bestJ = j; }
    }
    if (bestJ < 0) return null;
    // تتبع عكسي لحساب matched ونهاية الموضع
    var matched = 0, ci = n, cj = bestJ, guard = 0;
    while ((ci > 0 || cj > 0) && guard++ < 10000) {
      var p = prev[ci][cj];
      if (!p) break;
      if ((p.op === "diag" || p.op === "split") &&
          p.sim >= THRESHOLDS.acceptSimilarity) matched += 1;
      if (p.op === "merge" && p.sim >= THRESHOLDS.acceptSimilarity) matched += 2;
      ci = p.i; cj = p.j;
    }
    return {
      start: start,
      end: start + bestJ - 1,
      matched: Math.min(matched, n),
      total: n,
      matchScore: Math.max(0, Math.min(1, bestVal / n)),
    };
  }

  /**
   * locate(index, words, opts) — أو index.locate(words, opts).
   * opts: { near:{surah,ayah,wordIndex}, limit }
   * يرجع مرشحين مرتبين:
   * [{surah,ayah,wordIndex,endSurah,endAyah,endWordIndex,globalIndex,
   *   endGlobalIndex,matched,total,matchRatio,matchScore,score,margin,
   *   confidence,decisive,label}]
   * label: "high" | "medium" | "low" | "ambiguous"
   */
  function locate(index, words, opts) {
    opts = opts || {};
    var limit = opts.limit || 5;
    var query = toNorms(words);
    var n = query.length;
    if (!index || !index.sequence.length || n === 0) return [];

    var nearGlobal = -1;
    if (opts.near) {
      nearGlobal = index.globalIndexOf(opts.near.surah, opts.near.ayah,
        opts.near.wordIndex || 0);
    }

    // بذور من الفهرس المقلوب: ثلاثي (وزن 3) ثم ثنائي (وزن 1)
    var votes = new Map();
    function seed(pos, w) {
      if (pos < 0 || pos >= index.sequence.length) return;
      votes.set(pos, (votes.get(pos) || 0) + w);
    }
    var i, hits;
    for (i = 0; i + 2 < n; i++) {
      hits = index.trigram.get(query[i] + "" + query[i + 1] + "" + query[i + 2]);
      if (hits) hits.forEach(function (p) { seed(p - i, 3); });
    }
    for (i = 0; i + 1 < n; i++) {
      hits = index.bigram.get(query[i] + "" + query[i + 1]);
      if (hits) hits.forEach(function (p) { seed(p - i, 1); });
    }
    if (votes.size === 0) {
      // لا n-gram سليم (أخطاء كثيرة/عبارة قصيرة): بذور من أندر كلمتين
      var byRarity = query.map(function (q, qi) {
        var arr = index.unigram.get(q);
        return { qi: qi, count: arr ? arr.length : Infinity, arr: arr };
      }).sort(function (x, y) { return x.count - y.count; });
      byRarity.slice(0, 2).forEach(function (r) {
        if (r.arr) r.arr.forEach(function (p) { seed(p - r.qi, 0.5); });
      });
    }
    if (nearGlobal >= 0) seed(nearGlobal, 2);

    var seedList = Array.from(votes.entries()).map(function (e) {
      return { pos: e[0], vote: e[1] };
    });
    seedList.sort(function (x, y) {
      if (y.vote !== x.vote) return y.vote - x.vote;
      if (nearGlobal >= 0) {
        return Math.abs(x.pos - nearGlobal) - Math.abs(y.pos - nearGlobal);
      }
      return x.pos - y.pos;
    });
    var cap = n <= 3 ? 3000 : n <= 5 ? 500 : 300;
    seedList = seedList.slice(0, cap);

    var scored = [];
    seedList.forEach(function (s) {
      var al = alignQuery(index, query, s.pos);
      if (!al) return;
      var nearBonus = 0;
      if (nearGlobal >= 0) {
        nearBonus = THRESHOLDS.nearBonusMax *
          Math.exp(-Math.abs(s.pos - nearGlobal) / 80);
      }
      scored.push({
        start: al.start, end: al.end, matched: al.matched, total: n,
        matchRatio: al.matched / n,
        matchScore: al.matchScore,
        score: al.matchScore + nearBonus,
      });
    });
    scored.sort(function (x, y) { return y.score - x.score; });

    // كتم المرشحات المتداخلة (إزاحة كلمة/كلمتين = الموضع نفسه تقريبًا)
    var selected = [];
    scored.forEach(function (c) {
      var overlaps = selected.some(function (s) {
        return Math.abs(s.start - c.start) <= 2;
      });
      if (!overlaps) selected.push(c);
    });

    var top = selected[0];
    var second = selected[1] || null;
    var margin = top ? (second ? top.score - second.score : top.score) : 0;
    var ambiguous = !!(top && second &&
      margin <= THRESHOLDS.ambiguousMargin &&
      second.matchScore >= THRESHOLDS.ambiguousSecondScore);

    return selected.slice(0, limit).map(function (c, rank) {
      var cMargin = rank === 0 ? margin
        : (selected[rank + 1] ? c.score - selected[rank + 1].score : c.score);
      var confidence = 0.55 * c.matchScore + 0.3 * c.matchRatio +
        0.15 * Math.min(1, Math.max(0, cMargin) / 0.3);
      if (n < THRESHOLDS.minLocateWords) {
        confidence = Math.min(confidence, THRESHOLDS.shortPhraseConfidenceCap);
      }
      if (ambiguous && rank <= 1) {
        confidence = Math.min(confidence, THRESHOLDS.ambiguousConfidenceCap);
      }
      confidence = Math.max(0, Math.min(0.99, confidence));
      var decisive = rank === 0 && !ambiguous &&
        n >= THRESHOLDS.minLocateWords &&
        c.matchRatio >= THRESHOLDS.decisiveMatchRatio &&
        c.matchScore >= THRESHOLDS.decisiveMatchScore &&
        margin >= THRESHOLDS.decisiveMargin &&
        confidence >= THRESHOLDS.decisiveConfidence;
      var startPos = index.positionOf(c.start);
      var endPos = index.positionOf(c.end);
      return {
        surah: startPos.surah, ayah: startPos.ayah, wordIndex: startPos.wordIndex,
        endSurah: endPos.surah, endAyah: endPos.ayah, endWordIndex: endPos.wordIndex,
        globalIndex: c.start, endGlobalIndex: c.end,
        matched: c.matched, total: c.total,
        matchRatio: round3(c.matchRatio),
        matchScore: round3(c.matchScore),
        score: round3(c.score),
        margin: round3(rank === 0 ? margin : cMargin),
        confidence: round3(confidence),
        decisive: decisive,
        label: ambiguous && rank <= 1 ? "ambiguous"
          : decisive ? "high"
          : confidence >= 0.65 ? "medium" : "low",
      };
    });
  }

  function round3(x) { return Math.round(x * 1000) / 1000; }

  /* ---------------- متتبع الجلسة ---------------- */

  /**
   * createTracker(index, opts)
   * opts: { near:{surah,ayah,wordIndex}, longPauseMs, minLocateWords,
   *         relocationWords, startedAt }
   */
  function createTracker(index, opts) {
    opts = opts || {};
    var longPauseMs = opts.longPauseMs != null
      ? opts.longPauseMs : THRESHOLDS.longPauseMs;
    var minLocateWords = opts.minLocateWords || THRESHOLDS.minLocateWords;
    var relocationWords = opts.relocationWords || THRESHOLDS.relocationWords;
    var seq = index.sequence;

    var pos = -1;                 // مؤشر عالمي للكلمة المتوقعة التالية
    var located = false;
    var candidates = [];
    var wordStates = {};          // "s:a:w" -> correct|current|review|omitted
    var notes = [];
    var spokenWords = [];
    var stats = { correct: 0, likely: 0, review: 0, omitted: 0, added: 0,
                  repeated: 0, substituted: 0, pauses: 0 };
    var startedAt = opts.startedAt != null ? opts.startedAt : null;
    var lastWordAt = null;
    var paused = false;
    var partialWords = [];
    var pending = [];             // كلمات قبل حسم الموضع {word,norm,at}
    var mismatch = [];            // كلمات مختلفة معلقة التصنيف {word,norm,at}
    var provisional = {};         // حالات مرحلية مرجحة (لا تثبّت ملاحظات)
    var sweptUntil = -1;
    // كل كلمة مرّها المؤشر تخرج بحالة مرئية: الفراغ الصامت يُحسم «مرجحة».
    function sweepGaps() {
      if (!located || pos < 0) return;
      for (var g = Math.max(sweptUntil + 1, pos - 200, 0); g < pos && g < seq.length; g++) {
        var k = keyOf(g);
        if (!wordStates[k] || wordStates[k] === "current") setStatus(g, "likely");
      }
      if (pos - 1 > sweptUntil) sweptUntil = pos - 1;
    }

    function keyOf(g) {
      var w = seq[g];
      return w.surah + ":" + w.ayah + ":" + w.wordIndex;
    }
    function setStatus(g, status) {
      if (g < 0 || g >= seq.length) return;
      var k = keyOf(g), old = wordStates[k];
      if (old === status) return;
      if (old && stats[old] != null) stats[old]--;
      wordStates[k] = status;
      if (stats[status] != null) stats[status]++;
    }
    function markCurrent() {
      if (pos >= 0 && pos < seq.length && !wordStates[keyOf(pos)]) {
        wordStates[keyOf(pos)] = "current";
      }
    }
    function addNote(type, g, heard, expected, confidence, at) {
      var p = g >= 0 ? index.positionOf(Math.min(g, seq.length - 1))
        : { surah: null, ayah: null, wordIndex: null };
      var note = {
        type: type, surah: p.surah, ayah: p.ayah, wordIndex: p.wordIndex,
        heard: heard != null ? heard : null,
        expected: expected != null ? expected : null,
        confidence: round3(confidence), at: at,
      };
      notes.push(note);
      return note;
    }
    function advance(steps) {
      pos += steps;
      markCurrent();
    }
    // قبول الكلمة المتوقعة عند pos بتشابه sim
    function acceptExpected(sim) {
      setStatus(pos, sim >= THRESHOLDS.correctSimilarity ? "correct" : "likely");
      advance(1);
    }

    function flushMismatchAsAdded() {
      mismatch.forEach(function (item) {
        stats.added++;
        addNote("added", pos, item.word,
          pos < seq.length ? seq[pos].word : null, 0.85, item.at);
      });
      mismatch = [];
    }
    function flushMismatchAsSubstituted() {
      var items = mismatch;
      mismatch = [];
      items.forEach(function (item) {
        if (pos >= seq.length) return;
        var expected = seq[pos];
        var simSub = wordSimilarity(item.norm, expected.norm);
        if (simSub >= 0.65) {
          // سُمعت كلمة قريبة في موضعها وسياقها: الذكاء يرجّحها، لا إنذار.
          setStatus(pos, "likely");
        } else {
          setStatus(pos, "review");
          stats.substituted++;
          addNote("substituted", pos, item.word, expected.word,
            Math.max(0.5, 1 - simSub), item.at);
        }
        advance(1);
      });
    }

    // محاولة إعادة التحديد من ذاكرة الكلمات المختلفة. ترجع true إن عولجت.
    function tryRelocate() {
      if (mismatch.length < relocationWords) return false;
      var words = mismatch.map(function (x) { return x.word; });
      var found = locate(index, words, {
        near: index.positionOf(Math.min(pos, seq.length - 1)), limit: 5,
      });
      var top = found[0];
      if (!top || !top.decisive) {
        candidates = found;
        return false;
      }
      var items = mismatch;
      mismatch = [];
      candidates = [];
      if (top.globalIndex >= pos && top.globalIndex <= pos + items.length + 3) {
        // قفز للأمام داخل السياق نفسه: ما بينهما محذوف/آية متخطاة
        markSkippedUntil(top.globalIndex, items[0].at);
        pos = top.globalIndex;
        markCurrent();
        processItems(items, false);
        return true;
      }
      if (top.globalIndex === pos) { // لا تقدم حقيقي: استبدالات
        mismatch = items;
        flushMismatchAsSubstituted();
        return true;
      }
      var from = pos;
      pos = top.globalIndex;
      located = true;
      sweptUntil = Math.max(sweptUntil, pos - 1);
      addNote("relocated", pos, words.join(" "),
        seq.slice(pos, pos + items.length).map(function (w) { return w.word; }).join(" "),
        top.confidence, items[0].at);
      notes[notes.length - 1].from = index.positionOf(
        Math.min(from, seq.length - 1));
      markCurrent();
      processItems(items, false);
      return true;
    }

    // تعليم الكلمات من pos حتى target-1 محذوفة، مع ملاحظة skipped-ayah
    // لكل آية كاملة لم تُقرأ، وملاحظة omitted لبقية آية بدئت فعلًا.
    function markSkippedUntil(target, at, contextLikely) {
      var g = pos;
      while (g < target) {
        var w = seq[g];
        var info = index.verseInfo(w.surah, w.ayah);
        var verseEnd = Math.min(info.end + 1, target);
        var wholeVerse = g === info.start && verseEnd === info.end + 1;
        if (contextLikely && !wholeVerse) {
          // كلمة/كلمات قصيرة بين مؤكدتين: إسقاط تعرّف مرجح، تُحسم بالسياق.
          for (var k2 = g; k2 < verseEnd; k2++) setStatus(k2, "likely");
          g = verseEnd;
          continue;
        }
        for (var k = g; k < verseEnd; k++) setStatus(k, "omitted");
        var expectedText = seq.slice(g, verseEnd)
          .map(function (x) { return x.word; }).join(" ");
        addNote(wholeVerse ? "skipped-ayah" : "omitted", g, null,
          expectedText, wholeVerse ? 0.95 : 0.9, at);
        g = verseEnd;
      }
    }

    // كشف قفز لبداية آية لاحقة (تخطي آية/بقية آية)
    function detectVerseJump(items, i) {
      var cur = items[i], next = items[i + 1];
      if (!next) return -1;
      var curVerse = index.verseInfo(seq[pos].surah, seq[pos].ayah);
      var vIdx = index.verses.indexOf(curVerse);
      for (var d = 1; d <= 3; d++) {
        var v = index.verses[vIdx + d];
        if (!v || v.wordCount < 2) continue;
        if (wordSimilarity(cur.norm, seq[v.start].norm) >= THRESHOLDS.exactSimilarity &&
            wordSimilarity(next.norm, seq[v.start + 1].norm) >=
              THRESHOLDS.correctSimilarity) {
          return v.start;
        }
      }
      return -1;
    }

    function processItems(items, recordSpoken) {
      var i = 0;
      while (i < items.length) {
        var item = items[i];
        if (recordSpoken) spokenWords.push(item.word);
        if (pos >= seq.length) { i++; continue; }
        var expected = seq[pos];
        var sim = wordSimilarity(item.norm, expected.norm);

        // حسم كلمات معلقة أولًا بما جاء بعدها
        if (mismatch.length) {
          if (sim >= THRESHOLDS.acceptSimilarity) {
            flushMismatchAsAdded();
            // ثم عالج الكلمة الحالية طبيعيًا أدناه
          } else if (mismatch.length <= 3 && pos + mismatch.length < seq.length &&
              wordSimilarity(item.norm, seq[pos + mismatch.length].norm) >=
                THRESHOLDS.correctSimilarity) {
            flushMismatchAsSubstituted();
            continue; // أعد معالجة الحالية عند الموضع الجديد
          } else {
            mismatch.push(item);
            if (!tryRelocate() &&
                mismatch.length > THRESHOLDS.maxMismatchBuffer) {
              mismatch.shift(); // انزلاق: الأقدم يخرج دون حسم موضع خاطئ
            }
            i++;
            continue;
          }
        }

        if (sim >= THRESHOLDS.correctSimilarity) {
          acceptExpected(sim);
          i++;
          continue;
        }

        // دمج/تقسيم قبل القبول الضعيف: «ايا»+«ك» = «إياك» لا قبول جزئي لـ«ايا»
        // دمج مسموع: كلمة واحدة = كلمتين مرجعيتين (ياأيها = يا أيها)
        if (pos + 1 < seq.length &&
            wordSimilarity(item.norm, expected.norm + seq[pos + 1].norm) >=
              THRESHOLDS.correctSimilarity) {
          setStatus(pos, "correct");
          setStatus(pos + 1, "correct");
          advance(2);
          i++;
          continue;
        }
        // تقسيم مسموع: كلمتان = كلمة مرجعية واحدة
        if (items[i + 1] &&
            wordSimilarity(item.norm + items[i + 1].norm, expected.norm) >=
              THRESHOLDS.correctSimilarity) {
          if (recordSpoken) spokenWords.push(items[i + 1].word);
          setStatus(pos, "correct");
          advance(1);
          i += 2;
          continue;
        }

        if (sim >= THRESHOLDS.acceptSimilarity) {
          acceptExpected(sim); // قبول ضعيف: حالة review
          i++;
          continue;
        }

        // تكرار مقطع سابق (>= كلمتين) ثم العودة للمتوقع
        var segLen = 0;
        for (var k = 2; k <= Math.min(8, pos); k++) {
          if (items[i + 1] &&
              wordSimilarity(item.norm, seq[pos - k].norm) >= THRESHOLDS.exactSimilarity &&
              wordSimilarity(items[i + 1].norm, seq[pos - k + 1].norm) >=
                THRESHOLDS.correctSimilarity &&
              wordSimilarity(item.norm, expected.norm) <
                THRESHOLDS.acceptSimilarity) {
            segLen = k;
            break;
          }
        }
        if (segLen) {
          var segStart = pos - segLen, consumed = 0, heardSeg = [];
          while (i < items.length && segStart + consumed < pos &&
              wordSimilarity(items[i].norm, seq[segStart + consumed].norm) >=
                THRESHOLDS.correctSimilarity) {
            if (consumed > 0 && recordSpoken) spokenWords.push(items[i].word);
            heardSeg.push(items[i].word);
            consumed++; i++;
          }
          stats.repeated += consumed;
          addNote("repeated-segment", segStart, heardSeg.join(" "),
            seq.slice(segStart, segStart + consumed)
              .map(function (w) { return w.word; }).join(" "),
            0.95, item.at);
          continue;
        }

        // تكرار الكلمة الصحيحة السابقة: لا يفسد التقدم.
        // تطابق تام بالصورة المطبعة فقط: «وإياك» ليست تكرارًا لـ«إياك»
        // بل هي الكلمة التالية بعد حذف ما بينهما.
        if (pos > 0 && item.norm === seq[pos - 1].norm) {
          stats.repeated++;
          addNote("repeated", pos - 1, item.word, seq[pos - 1].word, 0.95, item.at);
          i++;
          continue;
        }

        // قفز لبداية آية لاحقة (تخطي آية كاملة أو بقية آية)
        var jump = detectVerseJump(items, i);
        if (jump > pos) {
          markSkippedUntil(jump, item.at);
          pos = jump;
          markCurrent();
          continue;
        }

        // حذف كلمة أو أكثر: المسموع يطابق ما بعد المتوقع
        var skipped = 0;
        for (var s2 = 1; s2 <= 3 && pos + s2 < seq.length; s2++) {
          if (item.norm === seq[pos + s2].norm ||
              (s2 === 1 && wordSimilarity(item.norm, seq[pos + 1].norm) >=
                THRESHOLDS.exactSimilarity)) {
            // تأكيد بالكلمة التالية إن وُجدت (يمنع التطابق العرضي)
            if (items[i + 1] && pos + s2 + 1 < seq.length &&
                wordSimilarity(items[i + 1].norm, seq[pos + s2 + 1].norm) <
                  THRESHOLDS.acceptSimilarity &&
                wordSimilarity(items[i + 1].norm, seq[pos + s2].norm) <
                  THRESHOLDS.exactSimilarity) {
              continue;
            }
            skipped = s2;
            break;
          }
        }
        if (skipped) {
          // تخطي كلمة واحدة مؤكد بالكلمة التالية غامض بين إسقاط تعرّف
          // وحذف قارئ: الذكاء يرجّحها ولا يطلق إنذار حذف كاذب.
          // تخطي آيات/كلمات متعددة يبقى omitted.
          markSkippedUntil(pos + skipped, item.at, skipped === 1);
          pos += skipped;
          acceptExpected(wordSimilarity(item.norm, seq[pos].norm));
          i++;
          continue;
        }

        // كلمة مختلفة: تُعلَّق حتى تحسمها الكلمة التالية أو إعادة التحديد
        mismatch.push(item);
        i++;
      }
    }

    // (sweepGaps تُستدعى بعد كل معالجة نهائية)
    function tryLocatePending() {
      if (pending.length < minLocateWords) { candidates = []; return; }
      var words = pending.map(function (x) { return x.word; });
      var found = locate(index, words, { near: opts.near, limit: 5 });
      var top = found[0];
      if (top && top.decisive) {
        var items = pending;
        pending = [];
        candidates = [];
        pos = top.globalIndex;
        located = true;
        sweptUntil = pos - 1;
        markCurrent();
        processItems(items, false); // spokenWords سُجلت عند الاستلام
      } else {
        candidates = found; // غامض: لا تثبيت موضع، نحتفظ بالمرشحين
        if (pending.length > 16) pending = pending.slice(-16);
      }
    }

    function getState() {
      var merged = Object.assign({}, provisional, wordStates);
      // كلمات معلقة التصنيف: سُمع شيء في موضعها، تُعرض مرجحة لا فراغًا.
      for (var mi = 0; mi < mismatch.length && pos + mi < seq.length; mi++) {
        var mk = keyOf(pos + mi);
        if (!merged[mk] || merged[mk] === "current") merged[mk] = "likely";
      }
      return {
        located: located,
        position: located && pos >= 0 ? index.positionOf(pos) : null,
        candidates: candidates.slice(),
        wordStates: merged,
        provisionalStates: Object.assign({}, provisional),
        notes: notes.slice(),
        spokenWords: spokenWords.slice(),
        stats: Object.assign({}, stats),
        startedAt: startedAt,
        lastWordAt: lastWordAt,
        paused: paused,
        partialWords: partialWords.slice(),
        pendingWords: pending.map(function (x) { return x.word; }),
        completed: located && pos >= seq.length,
      };
    }

    return {
      setPosition: function (surah, ayah, wordIndex) {
        var g = index.globalIndexOf(surah, ayah, wordIndex || 0);
        if (g < 0) return getState();
        pos = g;
        located = true;
        candidates = [];
        pending = [];
        mismatch = [];
        provisional = {};
        sweptUntil = g - 1;
        markCurrent();
        return getState();
      },
      getState: getState,
      pause: function () { paused = true; return getState(); },
      resume: function (at) {
        paused = false;
        // زمن الإيقاف اليدوي لا يُحتسب توقفًا في التسميع
        lastWordAt = at != null ? at : Date.now();
        if (startedAt == null) startedAt = lastWordAt;
        return getState();
      },
      /**
       * feed(words, {final=true, at}) — words مصفوفة أو نص.
       * النتائج غير النهائية (final=false) تُحفظ كمعاينة فقط ولا تثبّت
       * حالات ولا ملاحظات ولا موضعًا.
       */
      feed: function (words, feedOpts) {
        feedOpts = feedOpts || {};
        var final = feedOpts.final !== false;
        var at = feedOpts.at != null ? feedOpts.at : Date.now();
        var tokens = tokenize(words);
        if (!final) {
          partialWords = tokens;
          if (tokens.length) {
            var prov = provisionalStates(index,
              located ? index.positionOf(Math.min(pos, seq.length - 1)) : null, tokens);
            if (prov) provisional = Object.assign({}, provisional, prov.states);
          }
          return getState();
        }
        partialWords = [];
        if (!tokens.length || paused) return getState();
        if (startedAt == null) startedAt = at;
        if (lastWordAt != null && at - lastWordAt > longPauseMs &&
            spokenWords.length > 0) {
          stats.pauses++;
          addNote("long-pause", located ? Math.min(pos, seq.length - 1) : -1,
            null, located && pos < seq.length ? seq[pos].word : null, 1, at);
        }
        lastWordAt = at;
        var items = tokens.map(function (w) {
          return { word: w, norm: normalizeWord(w), at: at };
        });
        if (!located) {
          items.forEach(function (it) {
            spokenWords.push(it.word);
            pending.push(it);
          });
          tryLocatePending();
        } else {
          processItems(items, true);
          sweepGaps();
          Object.keys(provisional).forEach(function (k) {
            var parts = k.split(":");
            var g = index.globalIndexOf(+parts[0], +parts[1], +parts[2]);
            if (g >= 0 && g < pos) delete provisional[k];
          });
        }
        return getState();
      },
      finish: function (at) {
        if (located && mismatch.length) flushMismatchAsSubstituted();
        sweepGaps();
        provisional = {};
        var endAt = at != null ? at : (lastWordAt != null ? lastWordAt : startedAt);
        // الآيات التي قُرئت فعلًا (لها حالة correct/review/omitted)
        var seen = {}, verses = [];
        Object.keys(wordStates).forEach(function (k) {
          if (wordStates[k] === "current") return;
          var parts = k.split(":");
          var vk = parts[0] + ":" + parts[1];
          if (!seen[vk]) {
            seen[vk] = true;
            verses.push({ surah: +parts[0], ayah: +parts[1] });
          }
        });
        verses.sort(function (x, y) {
          return index.globalIndexOf(x.surah, x.ayah, 0) -
                 index.globalIndexOf(y.surah, y.ayah, 0);
        });
        return {
          verses: verses,
          notes: notes.slice(),
          stats: Object.assign({}, stats),
          durationMs: startedAt != null && endAt != null
            ? Math.max(0, endAt - startedAt) : 0,
          endPosition: located && pos >= 0 ? index.positionOf(pos) : null,
          located: located,
          candidates: candidates.slice(),
        };
      },
    };
  }

  /* ---------------- أولوية المراجعة المتباعدة ---------------- */

  /**
   * spacedPriority(historyNotes, now)
   * يقبل ملاحظات مفردة أو جلسات {notes:[...]}. يرجع مواضع مرتبة
   * (الأكثر تكرارًا أولًا، ثم الأحدث) دون أي درجات مخترعة:
   * [{surah,ayah,wordIndex,count,lastAt,daysSince,types}]
   */
  function spacedPriority(historyNotes, now) {
    var at = now != null ? now : Date.now();
    var flat = [];
    (historyNotes || []).forEach(function (entry) {
      if (!entry) return;
      if (Array.isArray(entry.notes)) flat.push.apply(flat, entry.notes);
      else flat.push(entry);
    });
    var ERROR_TYPES = { substituted: 1, omitted: 1, added: 1, repeated: 1,
                        "repeated-segment": 1, "skipped-ayah": 1, review: 1 };
    var byPos = {};
    flat.forEach(function (note) {
      if (!note || !ERROR_TYPES[note.type]) return;
      if (note.surah == null || note.ayah == null) return;
      var wi = note.wordIndex || 0;
      var k = note.surah + ":" + note.ayah + ":" + wi;
      if (!byPos[k]) {
        byPos[k] = { surah: note.surah, ayah: note.ayah, wordIndex: wi,
                     count: 0, lastAt: null, types: {} };
      }
      var rec = byPos[k];
      rec.count++;
      rec.types[note.type] = (rec.types[note.type] || 0) + 1;
      if (note.at != null && (rec.lastAt == null || note.at > rec.lastAt)) {
        rec.lastAt = note.at;
      }
    });
    return Object.values(byPos).map(function (rec) {
      rec.daysSince = rec.lastAt != null
        ? Math.max(0, Math.floor((at - rec.lastAt) / 86400000)) : null;
      return rec;
    }).sort(function (x, y) {
      if (y.count !== x.count) return y.count - x.count;
      return (y.lastAt || 0) - (x.lastAt || 0);
    });
  }


  /* Provisional position from interim (partial) results: scan a forward
   * window from the known position for the best alignment of the latest
   * spoken words, so the UI can jump ahead immediately instead of waiting
   * for a final result. Pure: mutates nothing, commits no word states.
   * Returns {position, globalIndex, score, matched} or null. */
  function provisionalPosition(index, fromPosition, words, opts) {
    opts = opts || {};
    var seq = index && index.sequence;
    if (!seq || !seq.length) return null;
    var tokens = tokenize(words).map(normalizeWord).filter(Boolean);
    if (tokens.length < 2) return null;
    var tail = tokens.slice(-8);
    var from = 0;
    if (fromPosition) {
      from = index.globalIndexOf(fromPosition.surah, fromPosition.ayah,
        fromPosition.wordIndex || 0);
      if (from < 0) from = 0;
    }
    var windowSize = opts.window || 600;
    var best = null;
    var startMin = Math.max(0, from - tail.length);
    var startMax = Math.min(seq.length - 1, from + windowSize);
    for (var start = startMin; start <= startMax; start++) {
      var score = 0, matched = 0;
      for (var k = 0; k < tail.length && start + k < seq.length; k++) {
        var sim = wordSimilarity(tail[k], seq[start + k].norm);
        score += sim;
        if (sim >= THRESHOLDS.acceptSimilarity) matched++;
      }
      score /= tail.length;
      // Prefer nearer matches on ties to avoid oscillation.
      var adjusted = score - Math.abs(start - from) * 0.00005;
      if (!best || adjusted > best.adjusted) {
        best = { start: start, score: score, matched: matched, adjusted: adjusted };
      }
      if (score >= 0.99 && start >= from) break;
    }
    if (!best || best.score < 0.72 || best.matched < Math.ceil(tail.length * 0.6)) return null;
    var endIndex = Math.min(seq.length - 1, best.start + tail.length);
    return {
      position: index.positionOf(endIndex),
      globalIndex: endIndex,
      score: best.score,
      matched: best.matched,
      total: tail.length,
    };
  }


  /* provisionalStates: طبقة الحسم الذكية للنتائج المرحلية.
   * الذكاء يحدد الكلمات أثناء القراءة لا بعد الصمت: محاذاة آخر كلمات
   * مسموعة على نافذة أمامية من الموضع، وتلوين كل كلمة مرّت:
   *  correct  تشابه >= 0.85
   *  likely   مرجحة بالسياق (تشابه >= 0.55، أو قصيرة/محصورة بين مؤكدتين،
   *           أو مرّها المؤشر الواثق) — أخضر فاتح لا يدّعي يقينًا
   *  review   اختلاف واضح محصور بين مؤكدتين فقط
   *  omitted  كلمة طويلة غائبة بين مؤكدتين
   * لا تثبّت ملاحظات ولا إحصاءات؛ الحالات النهائية تحل محلها.
   * غموض بلا دليل كافٍ (score<0.62 أو مطابقة<النصف) يرجع null: لا تخمين. */
  function provisionalStates(index, fromPosition, words, opts) {
    opts = opts || {};
    var seq = index && index.sequence;
    if (!seq || !seq.length) return null;
    var tokens = tokenize(words).map(normalizeWord).filter(Boolean);
    if (tokens.length < 2) return null;
    var tail = tokens.slice(-12);
    var from = 0;
    if (fromPosition) {
      from = index.globalIndexOf(fromPosition.surah, fromPosition.ayah,
        fromPosition.wordIndex || 0);
      if (from < 0) from = 0;
    }
    var windowSize = opts.window || 600;
    if (!fromPosition) {
      var found = locate(index, tail, { limit: 3 });
      if (!found.length || found[0].matchScore < 0.62) return null;
      from = found[0].globalIndex;
    }
    var best = null;
    var startMin = Math.max(0, from - tail.length);
    var startMax = Math.min(seq.length - 1, from + windowSize);
    for (var start = startMin; start <= startMax; start++) {
      var score = 0, matched = 0;
      for (var k = 0; k < tail.length && start + k < seq.length; k++) {
        var sim = wordSimilarity(tail[k], seq[start + k].norm);
        score += sim;
        if (sim >= THRESHOLDS.acceptSimilarity) matched++;
      }
      score /= tail.length;
      var adjusted = score - Math.abs(start - from) * 0.00005;
      if (!best || adjusted > best.adjusted) {
        best = { start: start, score: score, matched: matched, adjusted: adjusted };
      }
      if (score >= 0.99 && start >= from) break;
    }
    if (!best || best.score < 0.62 || best.matched < Math.ceil(tail.length * 0.5)) {
      return null;
    }
    // محاذاة DP للذيل على المرجع من best.start (diag/skipRef/skipQuery)
    var n = tail.length;
    var m = Math.min(seq.length - best.start, n + Math.max(2, Math.ceil(n * 0.4)));
    var NEG = -Infinity, dp = [], prev = [], i, j;
    for (i = 0; i <= n; i++) {
      dp.push(new Array(m + 1).fill(NEG));
      prev.push(new Array(m + 1).fill(null));
    }
    dp[0][0] = 0;
    function relax(i2, j2, val, fromCell) {
      if (i2 > n || j2 > m) return;
      if (val > dp[i2][j2]) { dp[i2][j2] = val; prev[i2][j2] = fromCell; }
    }
    for (i = 0; i <= n; i++) {
      for (j = 0; j <= m; j++) {
        var cur = dp[i][j];
        if (cur === NEG) continue;
        if (i < n && j < m) {
          var s2 = wordSimilarity(tail[i], seq[best.start + j].norm);
          relax(i + 1, j + 1, cur + pairGain(s2), { i: i, j: j, op: "diag", sim: s2 });
        }
        if (j < m) relax(i, j + 1, cur - 0.6, { i: i, j: j, op: "skipRef" });
        if (i < n) relax(i + 1, j, cur - 0.6, { i: i, j: j, op: "skipQuery" });
        if (i + 1 < n && j < m) {
          var merged = tail[i] + tail[i + 1];
          if (Math.abs(merged.length - seq[best.start + j].norm.length) <= 2) {
            var sM = wordSimilarity(merged, seq[best.start + j].norm);
            relax(i + 2, j + 1, cur + pairGain(sM) - 0.05,
              { i: i, j: j, op: "merge", sim: sM });
          }
        }
        if (i < n && j + 1 < m) {
          var joined = seq[best.start + j].norm + seq[best.start + j + 1].norm;
          if (Math.abs(tail[i].length - joined.length) <= 2) {
            var sS = wordSimilarity(tail[i], joined);
            relax(i + 1, j + 2, cur + pairGain(sS) - 0.05,
              { i: i, j: j, op: "split", sim: sS });
          }
        }
      }
    }
    var bestJ = -1, bestVal = NEG;
    for (j = 1; j <= m; j++) if (dp[n][j] > bestVal) { bestVal = dp[n][j]; bestJ = j; }
    if (bestJ < 0) return null;
    var ops = [], ci = n, cj = bestJ, guard = 0;
    while ((ci > 0 || cj > 0) && guard++ < 10000) {
      var cell = prev[ci][cj];
      if (!cell) break;
      ops.push(cell);
      ci = cell.i; cj = cell.j;
    }
    ops.reverse();
    // مراسي مؤكدة لحسم المحصور بينها
    var diagSims = ops.filter(function (o) { return o.op === "diag"; })
      .map(function (o) { return o.sim; });
    var states = {};
    function keyAt(g) {
      var w = seq[g];
      return w.surah + ":" + w.ayah + ":" + w.wordIndex;
    }
    var diagIdx = -1;
    ops.forEach(function (o) {
      var g = best.start + o.j;
      if (g >= seq.length) return;
      if (o.op === "diag") {
        diagIdx++;
        var before = diagSims.slice(0, diagIdx).some(function (x) { return x >= 0.85; });
        var after = diagSims.slice(diagIdx + 1).some(function (x) { return x >= 0.85; });
        if (o.sim >= 0.85) states[keyAt(g)] = "correct";
        else if (o.sim >= 0.55) states[keyAt(g)] = "likely";
        else if (before && after) states[keyAt(g)] = "review";
        else states[keyAt(g)] = "likely";
      } else if (o.op === "merge") {
        states[keyAt(g)] = o.sim >= 0.85 ? "correct" : "likely";
      } else if (o.op === "split") {
        states[keyAt(g)] = o.sim >= 0.85 ? "correct" : "likely";
        if (g + 1 < seq.length) states[keyAt(g + 1)] = states[keyAt(g)];
      } else if (o.op === "skipRef") {
        states[keyAt(g)] = seq[g].norm.length <= 3 ? "likely" : "omitted";
      }
    });
    // فجوة مرّها المؤشر الواثق قبل بداية الذيل: مرجحة بالذكاء لا فراغ
    if (best.score >= 0.7 && best.start > from) {
      for (var g2 = Math.max(from, best.start - 60); g2 < best.start; g2++) {
        if (!states[keyAt(g2)]) states[keyAt(g2)] = "likely";
      }
    }
    var endIndex = Math.min(seq.length - 1, best.start + bestJ);
    states[keyAt(endIndex)] = "current";
    return {
      states: states,
      position: index.positionOf(endIndex),
      globalIndex: endIndex,
      score: best.score,
      matched: best.matched,
      total: tail.length,
    };
  }

  return {
    THRESHOLDS: THRESHOLDS,
    normalizeWord: normalizeWord,
    tokenize: tokenize,
    wordSimilarity: wordSimilarity,
    parseQuranText: parseQuranText,
    buildIndex: buildIndex,
    locate: locate,
    createTracker: createTracker,
    provisionalPosition: provisionalPosition,
    provisionalStates: provisionalStates,
    spacedPriority: spacedPriority,
  };
});

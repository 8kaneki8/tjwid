/* Consensus voting across three on-device ASR engines.
   Pure logic, no DOM: usable in page, worker and Node tests.
   Rule: a word position is adopted when >=2 engines agree on the
   normalized word; if all differ, the highest-weighted engine word wins
   only when it also matches the expected mushaf context (contextWords),
   otherwise the position is dropped rather than guessed. */
(function (root) {
  "use strict";
  function normalizeWord(w) {
    return String(w || "")
      .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
      .replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
      .replace(/ؤ/g, "و").replace(/ئ/g, "ي")
      .replace(/[^\u0621-\u064A]/g, "");
  }
  function tokenize(text) {
    return String(text || "").split(/\s+/).map(normalizeWord).filter(Boolean);
  }
  // Levenshtein alignment of `words` onto reference `ref` word indexes.
  function align(ref, words) {
    const n = ref.length, m = words.length;
    const dp = Array.from({ length: n + 1 }, (_, i) => [i, ...Array(m).fill(0)]);
    for (let j = 0; j <= m; j++) dp[0][j] = j;
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (ref[i - 1] === words[j - 1] ? 0 : 1));
    }
    const map = new Map(); let i = n, j = m;
    while (i > 0 && j > 0) {
      if (dp[i][j] === dp[i - 1][j - 1] + (ref[i - 1] === words[j - 1] ? 0 : 1)) {
        map.set(i - 1, words[j - 1]); i--; j--;
      } else if (dp[i][j] === dp[i - 1][j] + 1) i--;
      else j--;
    }
    return map;
  }
  /**
   * outputs: [{engine, text, weight}] (2-3 entries; failed engines omitted)
   * contextWords: normalized expected words around current position (optional)
   * Returns {text, words, agreed, disputed, dropped, agreementRate}
   */
  function consensus(outputs, contextWords) {
    const live = (outputs || []).filter(o => o && tokenize(o.text).length);
    if (!live.length) return { text: "", words: [], agreed: 0, disputed: 0, dropped: 0, agreementRate: 0 };
    if (live.length === 1) {
      const words = tokenize(live[0].text);
      return { text: words.join(" "), words, agreed: 0, disputed: 0, dropped: 0, agreementRate: 0, single: live[0].engine };
    }
    // Reference = highest-weight output; align the others onto it.
    const sorted = [...live].sort((a, b) => (b.weight || 1) - (a.weight || 1));
    const refWords = tokenize(sorted[0].text);
    const aligned = sorted.map(o => align(refWords, tokenize(o.text)));
    const context = new Set((contextWords || []).map(normalizeWord).filter(Boolean));
    const out = []; let agreed = 0, disputed = 0, dropped = 0;
    for (let i = 0; i < refWords.length; i++) {
      const votes = new Map();
      sorted.forEach((o, k) => {
        const w = aligned[k].get(i);
        if (w) votes.set(w, (votes.get(w) || 0) + (o.weight || 1));
      });
      const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
      const counts = new Map();
      sorted.forEach((o, k) => { const w = aligned[k].get(i); if (w) counts.set(w, (counts.get(w) || 0) + 1); });
      const top = ranked[0];
      if (!top) { dropped++; continue; }
      if ((counts.get(top[0]) || 0) >= 2) { out.push(top[0]); agreed++; }
      else if (context.has(top[0])) { out.push(top[0]); disputed++; }
      else if (ranked.length === 1) { out.push(top[0]); disputed++; }
      else { dropped++; disputed++; }
    }
    const total = agreed + disputed;
    return { text: out.join(" "), words: out, agreed, disputed, dropped,
      agreementRate: total ? agreed / total : 0 };
  }
  // Agreement between two transcripts: share of aligned identical words.
  function agreement(a, b) {
    const wa = tokenize(a), wb = tokenize(b);
    if (!wa.length || !wb.length) return 0;
    const map = align(wa, wb);
    let same = 0;
    map.forEach((w, i) => { if (w === wa[i]) same++; });
    return same / Math.max(wa.length, wb.length);
  }
  const api = { normalizeWord, tokenize, align, consensus, agreement };
  root.TAJWEED_CONSENSUS = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);

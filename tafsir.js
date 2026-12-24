/* تجويد — نظام التفسير القرآني
   المصدر: بيانات مفتوحة من Quranic Universal Library (QUL/Tarteel)
   عبر مستودع spa5k/tafsir_api على jsDelivr، ملف JSON لكل آية لكل كتاب.
   النصوص أصلية من كتبها، تُجلب عند الحاجة فقط وتُخزّن مؤقتًا.
   فتح النافذة لا يوقف التسميع ولا الميكروفون ولا يغيّر موضع المصحف. */
(function () {
  "use strict";

  var CDN = "https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@v1.2.3/tafsir/";
  var SOURCE_NOTE = "النص من كتابه الأصلي عبر مكتبة QUL القرآنية المفتوحة (بيانات spa5k/tafsir_api). قد يفسّر الكتاب مجموعة آيات معًا، فيظهر النص نفسه لآيات المجموعة.";

  // سجل الكتب — قابل للتوسع: أضف كتابًا بسطر واحد (slug من مصدر البيانات).
  var BOOKS = [
    { id: "summary", title: "التفسير المختصر", author: "مركز تفسير للدراسات القرآنية", slug: "ar-tafsir-al-mukhtasar", summary: true },
    { id: "ibnkathir", title: "تفسير ابن كثير", author: "تفسير القرآن العظيم — ابن كثير", slug: "ar-tafsir-ibn-kathir" },
    { id: "tabari", title: "تفسير الطبري", author: "جامع البيان — محمد بن جرير الطبري", slug: "ar-tafsir-al-tabari" },
    { id: "saadi", title: "تفسير السعدي", author: "تيسير الكريم الرحمن — عبد الرحمن السعدي", slug: "ar-tafseer-al-saddi", quranComId: 91 },
    { id: "qurtubi", title: "تفسير القرطبي", author: "الجامع لأحكام القرآن — القرطبي", slug: "ar-tafseer-al-qurtubi" },
    { id: "baghawi", title: "تفسير البغوي", author: "معالم التنزيل — البغوي", slug: "ar-tafsir-al-baghawi" },
    { id: "jalalayn", title: "تفسير الجلالين", author: "المحلّي والسيوطي", slug: "ar-tafsir-al-jalalayn" },
    { id: "muyassar", title: "التفسير الميسر", author: "مجمع الملك فهد لطباعة المصحف", slug: "ar-tafsir-muyassar", quranComId: 16 },
    { id: "ibnashur", title: "تفسير ابن عاشور", author: "التحرير والتنوير — محمد الطاهر بن عاشور", slug: "ar-tafseer-tahrir-al-tanwir" },
    { id: "shawkani", title: "تفسير الشوكاني", author: "فتح القدير — محمد بن علي الشوكاني", slug: "fath-al-qadir-al-shawkani" },
    { id: "razi", title: "تفسير الرازي", author: "مفاتيح الغيب — فخر الدين الرازي", slug: "tafsir-al-razi" }
  ];
  var GHARIB = { title: "الميسر في غريب القرآن", slug: "al-muyassar-fi-al-gharib" };
  var TAHLIL = { title: "تحليل كلمات القرآن", slug: "tahlil-kalimat-al-qur-an" };

  var memoryCache = new Map();
  var state = {
    open: false, surah: null, ayah: null, ayahText: "",
    word: null, wordIndex: null,
    mode: "summary", compare: false, compareIds: ["ibnkathir", "saadi"],
    fontSize: 17, requestId: 0, lastFocus: null, visibleTexts: []
  };
  try {
    var savedFont = Number(localStorage.getItem("tajweed-tafsir-font"));
    if (savedFont >= 13 && savedFont <= 26) state.fontSize = savedFont;
  } catch (e) { /* ignore */ }

  function surahName(id) {
    var names = window.TAJWEED_READER && window.TAJWEED_READER.surahNames;
    return (names && names[id - 1]) || ("سورة " + id);
  }
  function bookById(id) { return BOOKS.find(function (b) { return b.id === id; }) || BOOKS[0]; }

  function cleanText(raw) {
    var text = String(raw || "");
    if (/<[a-z][^>]*>/i.test(text)) {
      text = text.replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/\s*(p|div|li|h\d)\s*>/gi, "\n\n").replace(/<[^>]+>/g, "");
      text = text
        .replace(/&nbsp;/gi, " ").replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
        .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
        .replace(/&#(\d+);/g, function (_, n) { return String.fromCodePoint(Number(n)); })
        .replace(/&amp;/gi, "&");
    }
    text = text.replace(/\[\[([^\]]*)\]\]/g, "($1)");
    return text.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function fetchTafsir(slug, surah, ayah) {
    var key = slug + "/" + surah + "/" + ayah;
    if (memoryCache.has(key)) return Promise.resolve(memoryCache.get(key));
    var url = CDN + slug + "/" + surah + "/" + ayah + ".json";
    var fromCache = ("caches" in window)
      ? caches.open("tajweed-tafsir-v1").then(function (c) { return c.match(url); }).catch(function () { return null; })
      : Promise.resolve(null);
    return fromCache.then(function (cached) {
      if (cached) return cached.clone().json().catch(function () { return null; });
      return null;
    }).then(function (cachedJson) {
      if (cachedJson && typeof cachedJson.text === "string") {
        var hit = { ok: true, text: cleanText(cachedJson.text) };
        memoryCache.set(key, hit);
        return hit;
      }
      return fetch(url).then(function (res) {
        if (res.status === 404) {
          var miss = { ok: false, missing: true, text: "" };
          memoryCache.set(key, miss);
          return miss;
        }
        if (!res.ok) throw new Error("http " + res.status);
        if ("caches" in window) {
          var copy = res.clone();
          caches.open("tajweed-tafsir-v1").then(function (c) { return c.put(url, copy); }).catch(function () {});
        }
        return res.json().then(function (data) {
          var ok = data && typeof data.text === "string" && data.text.trim().length > 0;
          var result = { ok: !!ok, missing: !ok, text: ok ? cleanText(data.text) : "" };
          memoryCache.set(key, result);
          return result;
        });
      });
    });
  }

  // ---- شرح الكلمة: مطابقة مدخل الغريب ﴿كلمة﴾: شرح ----
  function normalizeWord(w) {
    return String(w || "")
      .replace(/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/g, "")
      .replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
      .replace(/[^\u0621-\u064A]/g, "")
      .trim();
  }
  function parseGharib(text) {
    var entries = [];
    var re = /﴿([^﴾]+)﴾\s*[:：]?\s*([^﴿]*)/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      var phrase = m[1].trim();
      var meaning = m[2].replace(/\s+/g, " ").trim();
      if (phrase && meaning) entries.push({ phrase: phrase, meaning: meaning });
    }
    return entries;
  }
  function findWordMeaning(entries, word) {
    var target = normalizeWord(word);
    if (!target) return null;
    var exact = null, partial = null;
    entries.forEach(function (entry) {
      var words = entry.phrase.split(/\s+/).map(normalizeWord);
      if (words.indexOf(target) !== -1) { if (!exact) exact = entry; }
      else if (!partial && words.some(function (w) { return w && (w.indexOf(target) !== -1 || target.indexOf(w) !== -1); })) partial = entry;
    });
    return exact || partial;
  }
  function findTahlilLine(text, word) {
    var target = normalizeWord(word);
    if (!target) return null;
    var lines = text.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
    for (var i = 0; i < lines.length; i++) {
      var inside = lines[i].match(/﴿([^﴾]+)﴾/g) || [];
      var joined = inside.map(function (s) { return normalizeWord(s); }).join("");
      if (joined && (joined === target || joined.indexOf(target) !== -1)) return lines[i].replace(/^•\s*/, "");
    }
    return null;
  }

  // الميسر والسعدي أنظف تقسيمًا من Quran.com، مع spa5k احتياطيًا عند الفشل.
  function fetchBook(book, surah, ayah) {
    if (!book.quranComId) return fetchTafsir(book.slug, surah, ayah);
    var key = "qurancom/" + book.quranComId + "/" + surah + ":" + ayah;
    if (memoryCache.has(key)) return Promise.resolve(memoryCache.get(key));
    var url = "https://api.quran.com/api/v4/tafsirs/" + book.quranComId + "/by_ayah/" + surah + ":" + ayah;
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("http " + res.status);
      return res.json();
    }).then(function (data) {
      var raw = data && data.tafsir && data.tafsir.text;
      if (!raw || !String(raw).trim()) throw new Error("empty");
      var result = { ok: true, text: cleanText(raw) };
      memoryCache.set(key, result);
      return result;
    }).catch(function () { return fetchTafsir(book.slug, surah, ayah); });
  }

  // ---- بناء النافذة ----
  var overlay, panel, els = {};
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function buildPanel() {
    overlay = el("div", "tafsir-overlay");
    overlay.hidden = true;
    panel = el("section", "tafsir-panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "تفسير الآية");

    var head = el("header", "tafsir-head");
    var headText = el("div", "tafsir-head-text");
    els.kicker = el("span", "tafsir-kicker", "التفسير");
    els.title = el("strong", "tafsir-title", "");
    headText.append(els.kicker, els.title);
    var tools = el("div", "tafsir-tools");
    els.fontDown = el("button", "tafsir-tool", "A−"); els.fontDown.type = "button"; els.fontDown.title = "تصغير خط التفسير";
    els.fontUp = el("button", "tafsir-tool", "A+"); els.fontUp.type = "button"; els.fontUp.title = "تكبير خط التفسير";
    els.copy = el("button", "tafsir-tool", "نسخ"); els.copy.type = "button"; els.copy.title = "نسخ التفسير الظاهر مع نسبته لمصدره";
    els.close = el("button", "tafsir-tool tafsir-close", "✕"); els.close.type = "button"; els.close.title = "العودة إلى المصحف";
    tools.append(els.fontDown, els.fontUp, els.copy, els.close);
    head.append(headText, tools);

    els.ayahBox = el("div", "tafsir-ayah-box");
    els.ayahText = el("p", "tafsir-ayah-text");
    var ayahActions = el("div", "tafsir-ayah-actions");
    els.listen = el("button", "tafsir-action", "▶ استمع للآية"); els.listen.type = "button";
    els.fullAyah = el("button", "tafsir-action", "تفسير الآية كاملة"); els.fullAyah.type = "button";
    ayahActions.append(els.listen, els.fullAyah);
    els.ayahBox.append(els.ayahText, ayahActions);

    els.wordBox = el("div", "tafsir-word-box");
    els.wordBox.hidden = true;

    var bar = el("div", "tafsir-bar");
    els.chips = el("div", "tafsir-chips");
    els.chips.setAttribute("role", "tablist");
    BOOKS.forEach(function (book) {
      var chip = el("button", "tafsir-chip", book.title.replace(/^تفسير /, ""));
      chip.type = "button";
      chip.dataset.book = book.id;
      chip.setAttribute("role", "tab");
      chip.addEventListener("click", function () { onChip(book.id); });
      els.chips.append(chip);
    });
    var compareLabel = el("label", "tafsir-compare-toggle");
    els.compareCheck = document.createElement("input");
    els.compareCheck.type = "checkbox";
    compareLabel.append(els.compareCheck, document.createTextNode(" مقارنة بين المفسرين"));
    bar.append(els.chips, compareLabel);

    els.body = el("div", "tafsir-body");
    els.foot = el("footer", "tafsir-foot", SOURCE_NOTE);

    panel.append(head, els.ayahBox, els.wordBox, bar, els.body, els.foot);
    overlay.append(panel);
    document.body.append(overlay);

    els.close.addEventListener("click", closePanel);
    overlay.addEventListener("click", function (event) { if (event.target === overlay) closePanel(); });
    document.addEventListener("keydown", function (event) {
      if (state.open && event.key === "Escape") closePanel();
    });
    els.fontDown.addEventListener("click", function () { setFont(state.fontSize - 1); });
    els.fontUp.addEventListener("click", function () { setFont(state.fontSize + 1); });
    els.copy.addEventListener("click", copyVisible);
    els.listen.addEventListener("click", function () {
      if (window.TAJWEED_READER && window.TAJWEED_READER.playAyahAt) {
        window.TAJWEED_READER.playAyahAt(state.surah, state.ayah);
      }
    });
    els.fullAyah.addEventListener("click", function () {
      state.word = null;
      state.wordIndex = null;
      render();
    });
    els.compareCheck.addEventListener("change", function () {
      state.compare = els.compareCheck.checked;
      if (state.compare && state.compareIds.length < 2) state.compareIds = ["ibnkathir", "saadi"];
      render();
    });
  }
  function setFont(size) {
    state.fontSize = Math.max(13, Math.min(26, size));
    panel.style.setProperty("--tafsir-font-size", state.fontSize + "px");
    try { localStorage.setItem("tajweed-tafsir-font", String(state.fontSize)); } catch (e) { /* ignore */ }
  }
  function onChip(id) {
    if (state.compare) {
      var idx = state.compareIds.indexOf(id);
      if (idx !== -1) {
        if (state.compareIds.length > 1) state.compareIds.splice(idx, 1);
      } else {
        state.compareIds.push(id);
        if (state.compareIds.length > 3) state.compareIds.shift();
      }
    } else {
      state.mode = id;
    }
    render();
  }
  function copyVisible() {
    var header = "سورة " + surahName(state.surah) + " — الآية " + state.ayah + "\n" + state.ayahText + "\n\n";
    var text = header + state.visibleTexts.join("\n\n");
    var done = function () {
      els.copy.textContent = "تم النسخ ✓";
      setTimeout(function () { els.copy.textContent = "نسخ"; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.append(ta); ta.select();
    try { document.execCommand("copy"); } catch (e) { /* ignore */ }
    ta.remove();
  }

  function textBlock(book, result) {
    var block = el("article", "tafsir-block");
    var head = el("div", "tafsir-block-head");
    head.append(el("strong", null, book.title), el("small", null, book.author));
    block.append(head);
    if (!result || !result.ok) {
      block.append(el("p", "tafsir-missing",
        result && result.missing
          ? "لا يتوفر نص هذا الكتاب لهذه الآية في مصدر البيانات المفتوح حاليًا، ولم نضع نصًا بديلًا من عندنا."
          : "تعذر جلب التفسير الآن؛ تحقق من الاتصال ثم أعد المحاولة."));
      return block;
    }
    var full = result.text;
    var LIMIT = 6000;
    var body = el("div", "tafsir-text");
    var renderParas = function (text) {
      body.replaceChildren();
      text.split(/\n{2,}/).forEach(function (para) {
        var p = el("p", null, para.replace(/\n/g, " "));
        body.append(p);
      });
    };
    if (full.length > LIMIT) {
      renderParas(full.slice(0, LIMIT) + "…");
      var more = el("button", "tafsir-more", "عرض نص الكتاب كاملًا لهذه الآية (" + full.length.toLocaleString("ar-EG") + " حرف)");
      more.type = "button";
      more.addEventListener("click", function () { renderParas(full); more.remove(); });
      block.append(body, more);
    } else {
      renderParas(full);
      block.append(body);
    }
    return block;
  }

  function renderWordBox(requestId) {
    if (!state.word) { els.wordBox.hidden = true; els.wordBox.replaceChildren(); return Promise.resolve(); }
    els.wordBox.hidden = false;
    els.wordBox.replaceChildren();
    var title = el("div", "tafsir-word-title");
    title.append(el("span", null, "الكلمة:"), el("strong", "tafsir-word-itself", state.word));
    els.wordBox.append(title, el("p", "tafsir-loading", "جارٍ جلب شرح الكلمة من مصدره…"));
    return Promise.all([
      fetchTafsir(GHARIB.slug, state.surah, state.ayah).catch(function () { return { ok: false }; }),
      fetchTafsir(TAHLIL.slug, state.surah, state.ayah).catch(function () { return { ok: false }; }),
      fetchTafsir(bookById("summary").slug, state.surah, state.ayah).catch(function () { return { ok: false }; })
    ]).then(function (results) {
      if (requestId !== state.requestId || !state.word) return;
      var gharib = results[0], tahlil = results[1], mukhtasar = results[2];
      els.wordBox.replaceChildren(title);
      var entry = gharib.ok ? findWordMeaning(parseGharib(gharib.text), state.word) : null;
      if (entry) {
        var p = el("p", "tafsir-word-meaning");
        p.append(el("b", null, "﴿" + entry.phrase + "﴾: "), document.createTextNode(entry.meaning));
        els.wordBox.append(p, el("small", "tafsir-source", "شرح الكلمة في سياق الآية من «" + GHARIB.title + "»."));
      } else {
        els.wordBox.append(el("p", "tafsir-missing",
          "لا يوجد شرح مخصص موثوق لهذه الكلمة في مصدر الغريب المتاح لهذه الآية؛ انظر معناها في سياق الآية من التفسير المختصر بالأسفل، أو اختر كتابًا لعرض قول المفسر في الآية."));
      }
      if (mukhtasar.ok) {
        els.wordBox.append(el("p", "tafsir-word-meaning", mukhtasar.text),
          el("small", "tafsir-source", "معنى الآية وسياق الكلمة بنص «التفسير المختصر» — مركز تفسير للدراسات القرآنية."));
      }
      var line = tahlil.ok ? findTahlilLine(tahlil.text, state.word) : null;
      if (line) {
        els.wordBox.append(el("p", "tafsir-word-tahlil", line),
          el("small", "tafsir-source", "التحليل اللغوي من «" + TAHLIL.title + "»."));
      }
    });
  }

  function render() {
    var requestId = ++state.requestId;
    els.title.textContent = "سورة " + surahName(state.surah) + " · الآية " + state.ayah;
    els.kicker.textContent = state.word ? "تفسير كلمة" : "تفسير آية";
    els.ayahText.textContent = state.ayahText;
    els.fullAyah.hidden = !state.word;
    setFont(state.fontSize);
    els.chips.querySelectorAll(".tafsir-chip").forEach(function (chip) {
      var active = state.compare
        ? state.compareIds.indexOf(chip.dataset.book) !== -1
        : chip.dataset.book === state.mode;
      chip.classList.toggle("active", active);
      chip.setAttribute("aria-selected", String(active));
    });
    els.body.replaceChildren(el("p", "tafsir-loading", "جارٍ جلب التفسير من مصدره…"));
    state.visibleTexts = [];

    renderWordBox(requestId);

    var ids = state.compare ? state.compareIds.slice() : [state.mode];
    Promise.all(ids.map(function (id) {
      var book = bookById(id);
      return fetchBook(book, state.surah, state.ayah)
        .catch(function () { return { ok: false, missing: false, text: "" }; })
        .then(function (result) { return { book: book, result: result }; });
    })).then(function (items) {
      if (requestId !== state.requestId) return;
      els.body.replaceChildren();
      var grid = el("div", "tafsir-grid" + (items.length > 1 ? " multi" : ""));
      items.forEach(function (item) {
        grid.append(textBlock(item.book, item.result));
        if (item.result.ok) {
          state.visibleTexts.push(item.book.title + " (" + item.book.author + "):\n" + item.result.text);
        }
      });
      els.body.append(grid);
      if (state.mode === "summary" && !state.compare) {
        // شرح الكلمات الغريبة ضمن التفسير المختصر إن توفر
        fetchTafsir(GHARIB.slug, state.surah, state.ayah).then(function (gharib) {
          if (requestId !== state.requestId || !gharib.ok) return;
          var entries = parseGharib(gharib.text);
          if (!entries.length) return;
          var block = el("article", "tafsir-block tafsir-gharib");
          var head = el("div", "tafsir-block-head");
          head.append(el("strong", null, "شرح الكلمات الغريبة"), el("small", null, GHARIB.title));
          block.append(head);
          entries.forEach(function (entry) {
            var p = el("p", "tafsir-text");
            p.append(el("b", null, "﴿" + entry.phrase + "﴾: "), document.createTextNode(entry.meaning));
            block.append(p);
          });
          els.body.append(block);
        }).catch(function () {});
      }
    });
  }

  function openPanel(surah, ayah, ayahText, word, wordIndex) {
    if (!overlay) buildPanel();
    state.surah = surah; state.ayah = ayah; state.ayahText = ayahText;
    state.word = word || null;
    state.wordIndex = wordIndex == null ? null : wordIndex;
    if (!state.open) {
      state.lastFocus = document.activeElement;
      overlay.hidden = false;
      state.open = true;
      requestAnimationFrame(function () { overlay.classList.add("show"); els.close.focus(); });
    }
    render();
  }
  function closePanel() {
    if (!state.open) return;
    state.open = false;
    state.requestId++;
    overlay.classList.remove("show");
    setTimeout(function () { overlay.hidden = true; }, 180);
    if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus();
  }

  function ayahTextOf(span) {
    var clone = span.cloneNode(true);
    clone.querySelectorAll(".ayah-marker").forEach(function (m) { m.remove(); });
    return clone.textContent.replace(/\s+/g, " ").trim();
  }

  // الضغط على كلمة = تفسير الكلمة، وعلى علامة الآية ۞ = تفسير الآية.
  // نلتقط قبل معالج الاستماع حتى لا يبدأ الصوت، ولا نوقف أي تسميع جارٍ.
  document.addEventListener("click", function (event) {
    var root = document.getElementById("readingContent");
    if (!root || !root.contains(event.target)) return;
    var wordNode = event.target.closest ? event.target.closest(".mushaf-word") : null;
    var marker = event.target.closest ? event.target.closest(".ayah-marker") : null;
    if (!wordNode && !marker) return;
    var ayahSpan = event.target.closest(".ayah");
    if (!ayahSpan) return;
    event.preventDefault();
    event.stopPropagation();
    var surah = Number(ayahSpan.dataset.surah);
    var ayah = Number(ayahSpan.dataset.ayah);
    if (!surah || !ayah) return;
    if (wordNode) {
      openPanel(surah, ayah, ayahTextOf(ayahSpan),
        wordNode.textContent.replace(/\s+/g, " ").trim(),
        Number(wordNode.dataset.wordIndex));
    } else {
      openPanel(surah, ayah, ayahTextOf(ayahSpan), null, null);
    }
  }, true);

  window.TAJWEED_TAFSIR = {
    books: BOOKS,
    open: openPanel,
    close: closePanel,
    _internals: { normalizeWord: normalizeWord, parseGharib: parseGharib, findWordMeaning: findWordMeaning, findTahlilLine: findTahlilLine, cleanText: cleanText }
  };
})();

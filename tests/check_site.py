from html.parser import HTMLParser
from pathlib import Path
import re

class IdCollector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []

    def handle_starttag(self, tag, attrs):
        self.ids.extend(value for key, value in attrs if key == "id" and value)

html = Path("index.html").read_text(encoding="utf-8")
app = Path("app.js").read_text(encoding="utf-8")
worker = Path("service-worker.js").read_text(encoding="utf-8")
parser = IdCollector()
parser.feed(html)

duplicates = sorted({item for item in parser.ids if parser.ids.count(item) > 1})
assert not duplicates, f"Duplicate HTML ids: {duplicates}"
missing = sorted({part.split('"', 1)[0] for part in app.split('$("')[1:] if '"' in part} - set(parser.ids))
assert not missing, f"JavaScript references missing DOM ids: {missing}"

required_controls = [
    "todayPages", "visitedPages", "dailyGoal", "dailyProgress",
    "dailyGoalText", "bookmarksSelect", "repeatSelect"
]
assert all(f'id="{item}"' in html for item in required_controls)
assert 'const ASR_API_URL = String(window.TAJWEED_ASR_API_URL || "")' in app, "ASR stays unconfigured unless an endpoint is injected."
assert "recordPageVisit(target)" in app
assert "preserveRepeat: true" in app
assert "api.quran.com/api/v4/" in app
assert "tajweed-quran-data-v1" in worker
print("Site integrity checks passed.")

wird = Path("wird.html").read_text(encoding="utf-8")
session_js = Path("wird-session.js").read_text(encoding="utf-8")
recitation_js = Path("wird-recitation.js").read_text(encoding="utf-8")
styles = Path("styles.css").read_text(encoding="utf-8")
# Extra + daily completion contract with Hayati (both channels, ACK, pending, retry).
for needle in [
    "TAJWEED_EXTRA_WIRD_COMPLETE", "TAJWEED_WIRD_COMPLETE",
    "hayati-extra-wird-completion-request", "hayati-wird-completion-request",
    "tajweed-extra-wird-ack:", "tajweed-wird-ack:", "HAYATI_WIRD_ACK",
    "tajweed-wird-pending:", "ACK_TIMEOUT_MS = 15000",
]:
    assert needle in session_js, f"wird-session.js missing {needle}"
assert 'id="wirdRetryButton"' in wird
assert "practice-panel{display:none" not in wird, "Practice/mic unit must be visible on the wird page."
assert 'id="asrAvailability"' in wird
# Web Speech fallback runs on main practice + wird pages, Arabic, never records.
assert "webkitSpeechRecognition" in recitation_js and 'lang = "ar-SA"' in recitation_js
assert "MediaRecorder" not in recitation_js
assert "wird-recitation.js" in wird and "wird-recitation.js" in html
assert "لم يُربط بعد" not in app, "Dead-end ASR message must not return."
# Unified tokens + cache version bump.
for token in ["--primary:", "--secondary:", "--background:", "--elevated:",
              "--text-primary:", "--text-secondary:", "--border:", "--success:",
              "--warning:", "--error:", "--focus:", "--disabled:"]:
    assert token in styles, f"styles.css missing {token}"
assert "tajweed-shell-v13" in worker and "wird-recitation.js" in worker
# طبقة الحسم الذكية: حالة مرجحة + تلوين مرحلي أثناء القراءة
core_js = Path("recitation-core.js").read_text(encoding="utf-8")
smart_js = Path("smart-recitation.js").read_text(encoding="utf-8")
styles_css = Path("styles.css").read_text(encoding="utf-8")
assert "provisionalStates" in core_js and '"likely"' in core_js
assert "provisionalStates" in smart_js and "مرجحة بالذكاء" in smart_js
assert ".word-likely" in styles_css
print("Wird contract checks passed.")

# Smart recitation: core + UI loaded on both pages, cached, name stays «تجويد».
smart_js = Path("smart-recitation.js").read_text(encoding="utf-8")
core_js = Path("recitation-core.js").read_text(encoding="utf-8")
for needle in ["recitation-core.js", "smart-recitation.js", "consensus-core.js"]:
    assert needle in html and needle in wird and needle in worker, needle
assert "TajweedRecitationCore" in core_js and "createTracker" in core_js
assert "getUserMedia" in smart_js and "AnalyserNode" in smart_js or "createAnalyser" in smart_js
assert "صحيح تجويد" not in html and "صحيح تجويد" not in smart_js
for state_class in ["word-correct", "word-current", "word-review", "word-omitted", "word-added", "word-repeated"]:
    assert state_class in styles, state_class
assert "\\n.recitation-word" not in styles, "literal backslash-n must not break word-state CSS"
print("Smart recitation checks passed.")

# Tafsir system: loaded on both pages, cached, books registry, honest missing state.
tafsir_js = Path("tafsir.js").read_text(encoding="utf-8")
assert "tafsir.js" in html and "tafsir.js" in wird and "tafsir.js" in worker
for slug in ["ar-tafsir-al-tabari","ar-tafsir-ibn-kathir","ar-tafseer-al-qurtubi",
             "ar-tafsir-al-baghawi","ar-tafseer-al-saddi","ar-tafsir-al-jalalayn",
             "ar-tafsir-muyassar","ar-tafseer-tahrir-al-tanwir",
             "fath-al-qadir-al-shawkani","tafsir-al-razi",
             "ar-tafsir-al-mukhtasar","al-muyassar-fi-al-gharib","tahlil-kalimat-al-qur-an"]:
    assert slug in tafsir_js, slug
assert "spa5k/tafsir_api" in tafsir_js and "tajweed-tafsir-v1" in worker
assert "لا يتوفر نص هذا الكتاب" in tafsir_js
assert ".tafsir-panel" in styles and ".tafsir-chip" in styles
print("Tafsir checks passed.")

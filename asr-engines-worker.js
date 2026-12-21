/* Three on-device ASR engines in a Web Worker (transformers.js + ONNX).
   Audio never leaves the device; only model weights download once from
   HuggingFace and are cached by transformers.js in Cache Storage.
   Speed strategy (measured rationale in README/report): Moonshine runs on
   every short chunk for provisional tracking; Whisper Base confirms final
   segments; Whisper Tiny runs only when the first two disagree, so the
   consensus costs ~1 engine of latency in the common case, not 3. */
import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js";
env.allowLocalModels = false;
env.useBrowserCache = true;

export const ENGINES = [
  { id: "moonshine", label: "Moonshine عربي", model: "onnx-community/moonshine-tiny-ar-ONNX",
    weight: 1.0, approxMB: 32, role: "fast" },
  { id: "whisper-base", label: "Whisper Base", model: "onnx-community/whisper-base",
    weight: 1.2, approxMB: 77, role: "confirm" },
  { id: "whisper-tiny", label: "Whisper Tiny", model: "onnx-community/whisper-tiny",
    weight: 0.8, approxMB: 41, role: "tiebreak" }
];

const pipes = new Map();
let device = "wasm";

async function loadEngine(engine, onProgress) {
  if (pipes.has(engine.id)) return pipes.get(engine.id);
  const opts = {
    device,
    // q8 on WASM; fp32 encoder + q4 decoder on WebGPU (q8 encoder degrades
    // Whisper badly on GPU; Moonshine tolerates q4f16/q8).
    dtype: device === "webgpu"
      ? { encoder_model: "fp32", decoder_model_merged: "q4" }
      : "q8",
    progress_callback: p => {
      if (p && p.status === "progress" && p.total) {
        onProgress(engine.id, Math.round((p.loaded / p.total) * 100), p.file || "");
      }
    }
  };
  const pipe = await pipeline("automatic-speech-recognition", engine.model, opts);
  pipes.set(engine.id, pipe);
  return pipe;
}

async function transcribe(engine, audio) {
  const pipe = await loadEngine(engine, () => {});
  const t0 = performance.now();
  const out = await pipe(audio, engine.id.startsWith("whisper")
    ? { language: "arabic", task: "transcribe", chunk_length_s: 30 }
    : {});
  return { engine: engine.id, weight: engine.weight,
    text: (out && out.text ? out.text : "").trim(), ms: Math.round(performance.now() - t0) };
}

self.onmessage = async event => {
  const msg = event.data || {};
  try {
    if (msg.type === "init") {
      device = msg.device === "webgpu" ? "webgpu" : "wasm";
      const results = [];
      for (const engine of ENGINES) {
        try {
          await loadEngine(engine, (id, pct, file) =>
            self.postMessage({ type: "progress", engine: id, pct, file }));
          results.push({ engine: engine.id, ok: true });
          self.postMessage({ type: "engine-ready", engine: engine.id, device });
        } catch (err) {
          results.push({ engine: engine.id, ok: false, error: String(err && err.message || err) });
          self.postMessage({ type: "engine-failed", engine: engine.id, error: String(err && err.message || err) });
        }
      }
      self.postMessage({ type: "ready", device, results });
    } else if (msg.type === "chunk") {
      // Provisional: Moonshine only (fastest), latest chunk wins upstream.
      const audio = new Float32Array(msg.audio);
      const r = await transcribe(ENGINES[0], audio).catch(err =>
        ({ engine: "moonshine", text: "", error: String(err && err.message || err) }));
      self.postMessage({ type: "chunk-result", seq: msg.seq, result: r });
    } else if (msg.type === "tiebreak") {
      const audio = new Float32Array(msg.audio);
      const r = await transcribe(ENGINES[2], audio).catch(err =>
        ({ engine: "whisper-tiny", weight: ENGINES[2].weight, text: "", error: String(err && err.message || err) }));
      self.postMessage({ type: "tiebreak-result", seq: msg.seq, result: r });
    } else if (msg.type === "final") {
      const audio = new Float32Array(msg.audio);
      const outputs = [];
      // Moonshine + Whisper Base in sequence on same device queue; Tiny only
      // on disagreement (<0.6 word agreement) as tiebreaker.
      for (const engine of [ENGINES[0], ENGINES[1]]) {
        try { outputs.push(await transcribe(engine, audio)); }
        catch (err) { outputs.push({ engine: engine.id, weight: engine.weight, text: "", error: String(err && err.message || err) }); }
      }
      const live = outputs.filter(o => o.text);
      let needTiebreak = live.length === 2;
      if (needTiebreak && msg.agreement != null) needTiebreak = msg.agreement < 0.6;
      // Worker cannot import consensus-core (classic script); main thread
      // computes agreement and may request tiebreak explicitly.
      if (msg.tiebreak) {
        try { outputs.push(await transcribe(ENGINES[2], audio)); }
        catch (err) { outputs.push({ engine: "whisper-tiny", weight: ENGINES[2].weight, text: "", error: String(err && err.message || err) }); }
      }
      self.postMessage({ type: "final-result", seq: msg.seq, outputs });
    }
  } catch (err) {
    self.postMessage({ type: "error", error: String(err && err.message || err) });
  }
};

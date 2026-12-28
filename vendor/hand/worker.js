/* Hand tracking on its own thread, so games never wait for it. It times the processor and the graphics chip and keeps the faster one. */
let V, FS, lm, num = 1, model, kind = 'CPU', cost = {}, n = 0, sum = 0, saw = {CPU: 0, GPU: 0}, tried = false, busy = false, last = 0;
const make = d => V.HandLandmarker.createFromOptions(FS, {baseOptions: {modelAssetPath: model, delegate: d}, runningMode: 'VIDEO', numHands: num, minHandDetectionConfidence: .5, minTrackingConfidence: .5});
async function swap(d) { busy = true; try { const m = await make(d), old = lm; lm = m; kind = d; n = sum = 0; try { old.close(); } catch (e) {} } catch (e) {} busy = false; }
onmessage = async ev => {
  const m = ev.data;
  try {
    if (m.init) { num = m.num; model = m.base + '/hand_landmarker.task'; V = await import(m.base + '/vision.js'); FS = await V.FilesetResolver.forVisionTasks(m.base + '/wasm'); lm = await make(kind); postMessage({ready: true}); return; }
    if (m.num) { num = m.num; if (lm) await lm.setOptions({numHands: num}); return; }
    if (!m.bmp) return;
    if (busy || !lm) { m.bmp.close(); postMessage({skip: true}); return; }
    const t0 = performance.now(), t = last = Math.max(last + 1, m.t), r = lm.detectForVideo(m.bmp, t); m.bmp.close();
    const ms = performance.now() - t0, L = r.landmarks; if (L.length) saw[kind]++;
    postMessage({L, ms, kind});
    if (++n > 6) sum += ms;                                   // the first few are slow warm-ups
    if (n === 24) {
      cost[kind] = sum / 18;
      if (!tried && cost.CPU > 26) { tried = true; swap('GPU'); }
      else if (kind === 'GPU' && (cost.GPU > cost.CPU * .9 || (saw.CPU > 8 && !saw.GPU))) swap('CPU');
    }
  } catch (e) { if (m.bmp) try { m.bmp.close(); } catch (x) {} postMessage({err: String(e && e.message || e), init: !!m.init}); }
};

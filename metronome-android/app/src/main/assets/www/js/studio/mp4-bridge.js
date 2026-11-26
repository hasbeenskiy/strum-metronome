/**
 * Promise wrappers around MetroNative MP4 encode bridge.
 */

function waitForPhase(phase, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const prev = window.__metroMp4Status;
    window.__metroMp4Status = (json) => {
      let o = json;
      try {
        if (typeof json === "string") o = JSON.parse(json);
      } catch { /* */ }
      if (typeof prev === "function") {
        try { prev(json); } catch { /* */ }
      }
      if (!o || o.ok === false) {
        window.__metroMp4Status = prev;
        reject(new Error(o?.error || "mp4 error"));
        return;
      }
      if (o.phase === phase || (phase === "frame" && o.phase === "frame")) {
        window.__metroMp4Status = prev;
        resolve(o);
      } else if (Date.now() - t0 > timeoutMs) {
        window.__metroMp4Status = prev;
        reject(new Error("timeout"));
      }
    };
    setTimeout(() => {
      if (window.__metroMp4Status !== prev) {
        // still waiting — timeout check in handler; force reject
      }
    }, timeoutMs);
  });
}

function callAndWait(invoke, phase, timeoutMs) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const prev = window.__metroMp4Status;
    let done = false;
    window.__metroMp4Status = (json) => {
      let o = json;
      try {
        if (typeof json === "string") o = JSON.parse(json);
      } catch { /* */ }
      if (done) return;
      if (!o || o.ok === false) {
        done = true;
        window.__metroMp4Status = prev;
        reject(new Error(o?.error || "mp4 error"));
        return;
      }
      if (o.phase === phase) {
        done = true;
        window.__metroMp4Status = prev;
        resolve(o);
      } else if (Date.now() - t0 > timeoutMs) {
        done = true;
        window.__metroMp4Status = prev;
        reject(new Error("timeout"));
      }
    };
    try {
      invoke();
    } catch (e) {
      done = true;
      window.__metroMp4Status = prev;
      reject(e);
    }
    setTimeout(() => {
      if (!done) {
        done = true;
        window.__metroMp4Status = prev;
        reject(new Error("timeout"));
      }
    }, timeoutMs);
  });
}

export function hasNativeMp4() {
  const b = typeof window !== "undefined" ? window.MetroNative : null;
  return !!(b && typeof b.beginMp4 === "function" && typeof b.appendMp4Frame === "function");
}

export async function encodeMp4WithFrames({
  width,
  height,
  baseName,
  pcmBase64,
  frames, // async generator or array of dataURL jpeg
  onProgress,
  title,
  text,
  saveGallery = true,
  signal,
}) {
  const bridge = window.MetroNative;
  if (!bridge || typeof bridge.beginMp4 !== "function") {
    throw new Error("native mp4 unavailable");
  }

  await callAndWait(() => bridge.beginMp4(width | 0, height | 0, baseName || "export"), "begin", 15000);

  if (pcmBase64 && typeof bridge.setMp4Pcm === "function") {
    await callAndWait(() => bridge.setMp4Pcm(pcmBase64), "pcm", 30000);
  }

  let i = 0;
  const total = frames.length;
  for (const frame of frames) {
    if (signal?.aborted) {
      bridge.cancelMp4?.();
      throw new Error("cancelled");
    }
    const dataUrl = typeof frame === "string" ? frame : frame;
    await callAndWait(() => bridge.appendMp4Frame(dataUrl), "frame", 30000);
    i++;
    if (onProgress) onProgress(i / total, i, total);
    // yield to UI
    await new Promise((r) => setTimeout(r, 0));
  }

  return callAndWait(
    () => bridge.finishMp4(title || "Бой-Метроном", text || "", !!saveGallery),
    "done",
    120000
  );
}

export async function encodeMp4Pair({
  width,
  height,
  baseName,
  pcmBase64,
  frames,
  onProgress,
  title,
  text,
  saveGallery = true,
  signal,
}) {
  const bridge = window.MetroNative;
  if (!bridge || typeof bridge.beginMp4Pair !== "function") {
    throw new Error("native mp4 pair unavailable");
  }
  await callAndWait(() => bridge.beginMp4Pair(width | 0, height | 0, baseName || "export"), "begin", 15000);
  if (pcmBase64 && typeof bridge.setMp4Pcm === "function") {
    await callAndWait(() => bridge.setMp4Pcm(pcmBase64), "pcm", 30000);
  }
  let i = 0;
  const total = frames.length;
  for (const frame of frames) {
    if (signal?.aborted) {
      bridge.cancelMp4?.();
      throw new Error("cancelled");
    }
    await callAndWait(() => bridge.appendMp4Pair(frame.colorUrl, frame.maskUrl), "frame", 30000);
    i++;
    if (onProgress) onProgress(i / total, i, total);
    await new Promise((r) => setTimeout(r, 0));
  }
  return callAndWait(
    () => bridge.finishMp4Pair(title || "Бой-Метроном", text || "", !!saveGallery),
    "done",
    180000
  );
}

export { waitForPhase };

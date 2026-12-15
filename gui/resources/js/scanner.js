// QR code scanner for pairing (phone app): the camera in a <video>, frames
// decoded by jsQR (js/vendor/jsQR.js, loaded on first use; free software, so
// the app needs no Google library). The camera needs a secure context: the
// app's page (http://localhost) is one, a page served over the LAN is not.

export const canScan = () => !!globalThis.navigator?.mediaDevices?.getUserMedia;

let jsQRReady = null;
function loadJsQR() {
  jsQRReady ??= new Promise((resolve, reject) => {
    if (globalThis.jsQR) { resolve(globalThis.jsQR); return; }
    const s = document.createElement("script");
    s.src = "/js/vendor/jsQR.js";
    s.onload = () => resolve(globalThis.jsQR);
    s.onerror = () => { jsQRReady = null; reject(new Error("jsQR not loaded")); };
    document.head.append(s);
  });
  return jsQRReady;
}

const MAX_SIDE = 640; // frames are scaled down to this before decoding

// Starts the camera in `video` and calls onText(text) for every QR code read
// (until stop() is called). Rejects if the camera can't be opened.
// → { stop() }
export async function startScan(video, onText) {
  const jsQR = await loadJsQR();
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "environment" }, audio: false,
  });
  video.srcObject = stream;
  video.setAttribute("playsinline", "");
  video.muted = true;
  await video.play();
  video.classList.add("live"); // shown from now on (styles.css: hidden before, e.g. during the permission prompt)
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d", { willReadFrequently: true });
  let stopped = false, raf = 0;
  const frame = () => {
    if (stopped) return;
    const w = video.videoWidth, h = video.videoHeight;
    if (w && h) {
      const k = Math.min(1, MAX_SIDE / Math.max(w, h));
      canvas.width = Math.round(w * k);
      canvas.height = Math.round(h * k);
      g.drawImage(video, 0, 0, canvas.width, canvas.height);
      const img = g.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
      if (code?.data) onText(code.data);
    }
    if (!stopped) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return {
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      for (const t of stream.getTracks()) t.stop();
      video.srcObject = null;
      video.classList.remove("live");
    },
  };
}

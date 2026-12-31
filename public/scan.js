// Barcode-Scanner: nutzt den BarcodeDetector des Browsers, sonst die mitgelieferte zxing-Variante
// (iPhone/Safari hat keinen eigenen). Liefert die gelesene Nummer oder null bei Abbruch.

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

export function validBarcode(code) {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop();
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

let detectorPromise = null;
function getDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      if ('BarcodeDetector' in window) {
        try {
          const supported = await window.BarcodeDetector.getSupportedFormats();
          if (supported.includes('ean_13')) return new window.BarcodeDetector({ formats: FORMATS.filter(f => supported.includes(f)) });
        } catch { /* weiter mit der mitgelieferten Variante */ }
      }
      const lib = await import('/vendor/barcode-detector.js');
      lib.prepareZXingModule({
        overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? `/vendor/${path}` : prefix + path) }
      });
      return new lib.BarcodeDetector({ formats: FORMATS });
    })();
    detectorPromise.catch(() => { detectorPromise = null; });
  }
  return detectorPromise;
}

export function scan() {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'scan';
    dlg.innerHTML = `
      <div class="scan-view"><video playsinline muted autoplay></video><div class="scan-frame" aria-hidden="true"></div></div>
      <p class="scan-msg" role="status">Kamera startet …</p>
      <form class="scan-manual">
        <input name="code" inputmode="numeric" autocomplete="off" placeholder="oder Nummer eintippen" aria-label="Barcode-Nummer">
        <button class="btn small">OK</button>
      </form>
      <div class="scan-actions">
        <button type="button" class="btn ghost" data-torch hidden>Licht</button>
        <button type="button" class="btn" data-cancel>Abbrechen</button>
      </div>`;
    document.body.appendChild(dlg);
    const video = dlg.querySelector('video'), msg = dlg.querySelector('.scan-msg');
    let stream = null, timer = null, done = false;

    const finish = code => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (stream) stream.getTracks().forEach(t => t.stop());
      if (dlg.open) dlg.close();
      dlg.remove();
      resolve(code);
    };

    dlg.addEventListener('cancel', e => { e.preventDefault(); finish(null); });
    dlg.querySelector('[data-cancel]').onclick = () => finish(null);
    dlg.querySelector('.scan-manual').onsubmit = e => {
      e.preventDefault();
      const code = e.target.elements.code.value.replace(/\D/g, '');
      if (/^\d{8,14}$/.test(code)) finish(code); else msg.textContent = 'Die Nummer hat 8 bis 14 Ziffern.';
    };
    dlg.showModal();

    (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        msg.textContent = 'Dieser Browser gibt die Kamera nicht frei. Tipp die Nummer unter dem Strichcode ein.';
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
        });
      } catch (e) {
        msg.textContent = e && e.name === 'NotAllowedError'
          ? 'Kein Zugriff auf die Kamera. Erlaube ihn in den Einstellungen oder tipp die Nummer ein.'
          : 'Keine Kamera gefunden. Tipp die Nummer unter dem Strichcode ein.';
        return;
      }
      if (done) { stream.getTracks().forEach(t => t.stop()); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});

      // Taschenlampe, wenn das Gerät sie anbietet
      const track = stream.getVideoTracks()[0];
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps.torch) {
        const btn = dlg.querySelector('[data-torch]');
        let on = false;
        btn.hidden = false;
        btn.onclick = () => { on = !on; track.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}); btn.classList.toggle('primary', on); };
      }

      let detector;
      try { detector = await getDetector(); } catch {
        msg.textContent = 'Der Scanner konnte nicht geladen werden. Tipp die Nummer ein.';
        return;
      }
      msg.textContent = 'Strichcode in den Rahmen halten';
      const tick = async () => {
        if (done) return;
        try {
          if (video.readyState >= 2 && video.videoWidth) {
            const found = await detector.detect(video);
            const hit = found.map(f => f.rawValue).find(validBarcode);
            if (hit) {
              if (navigator.vibrate) navigator.vibrate(40);
              return finish(hit);
            }
          }
        } catch { /* einzelnes Bild nicht lesbar: weiter */ }
        timer = setTimeout(tick, 140);
      };
      tick();
    })();
  });
}

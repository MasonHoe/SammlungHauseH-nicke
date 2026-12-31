Fremdbibliotheken für den Barcode-Scanner (unverändert übernommen, damit die App ohne CDN auskommt):

- `barcode-detector.js`, `zxing-exported.js` – npm-Paket `barcode-detector` 3.2.6 (MIT, Sec-ant)
- `zxing_reader.wasm` – npm-Paket `zxing-wasm` 3.1.9 (MIT), enthält zxing-cpp (Apache-2.0)

Genutzt nur dort, wo der Browser keinen eigenen `BarcodeDetector` mitbringt (z. B. iPhone/Safari).

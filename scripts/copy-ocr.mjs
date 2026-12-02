// Legt die Dateien für die Texterkennung (Tesseract, läuft auf dem Handy) nach public/ocr.
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, process.argv[2] ?? 'public/ocr');
fs.mkdirSync(out, { recursive: true });
const files = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/deu/4.0.0/deu.traineddata.gz', 'deu.traineddata.gz'],
];
for (const [src, dst] of files) fs.copyFileSync(path.join(root, src), path.join(out, dst));
console.log('OCR-Dateien:', fs.readdirSync(out).map((f) => `${f} ${(fs.statSync(path.join(out, f)).size / 1e6).toFixed(1)} MB`).join(', '));

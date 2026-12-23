// Self-hosts the label reader (ONNX Runtime and two PaddleOCR models), so label scanning never contacts a CDN and works offline.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const nm = new URL('../node_modules/', import.meta.url), version = (p) => JSON.parse(readFileSync(new URL(`${p}/package.json`, nm))).version;
const root = new URL('../public/ocr/', import.meta.url), out = new URL(`${version('onnxruntime-web')}-${version('@gutenye/ocr-models')}/`, root);
rmSync(root, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const cp = (from, to) => cpSync(new URL(from, nm), new URL(to, out));
cp('onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', 'engine.js'); // .js, because some servers do not know .mjs
cp('onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', 'engine.wasm');
cp('@gutenye/ocr-models/assets/ch_PP-OCRv4_det_infer.onnx', 'detect.onnx');
cp('@gutenye/ocr-models/assets/ch_PP-OCRv4_rec_infer.onnx', 'read.onnx');
cp('@gutenye/ocr-models/assets/ppocr_keys_v1.txt', 'chars.txt');
writeFileSync(new URL('NOTICE.txt', out), 'detect.onnx, read.onnx and chars.txt: PP-OCRv4 models from PaddleOCR, Copyright PaddlePaddle Authors, Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0).\nengine.*: ONNX Runtime, Copyright Microsoft Corporation, MIT License.\n');

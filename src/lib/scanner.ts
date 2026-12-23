import { normalizeBarcode } from './barcode';
import type { ReadWord } from './labelReader';
import type { ReaderReply, ReaderRequest } from './labelReader.worker';
import type { OcrLine } from './ocrParse';
import { createJudge, readSoft } from './softBarcode';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

type Reader = typeof import('zxing-wasm/reader');
let reader: Promise<Reader> | undefined;
const loadReader = () => (reader ??= import('zxing-wasm/reader').then((m) => { m.prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? wasmUrl : prefix + p) } }); return m; }).catch((e) => { reader = undefined; throw e; }));

export interface BarcodeHit { text: string; format: string }
export async function readBarcode(input: ImageData | Blob, minLineCount = 2): Promise<BarcodeHit | undefined> {
  const m = await loadReader();
  const [hit] = await m.readBarcodes(input, { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, maxNumberOfSymbols: 1, minLineCount });
  return hit?.isValid && normalizeBarcode(hit.text, hit.format).ok ? { text: hit.text, format: hit.format } : undefined;
}

/**
 * Successive video frames are read in different ways, because no single way copes with every barcode:
 * the wide view at full resolution, then the centre enlarged (small or slightly soft bars), then the centre with a looser rule.
 */
const PASSES = [
  { width: 1, height: 0.6, scale: 1, lines: 2, strict: true },
  { width: 0.8, height: 0.5, scale: 2, lines: 2, strict: false },
  { width: 0.8, height: 0.5, scale: 1, lines: 1, strict: false },
];
/** Views for the blurred-barcode reader: width and tilt. Packs are rarely held straight, and every view is a new chance. */
const VIEWS: [number, number][] = [[800, 0], [900, 14], [900, -14], [700, 0], [1000, 22], [1000, -22], [980, 0], [760, 8], [760, -8], [840, 18], [840, -18]];
type Source = { image: CanvasImageSource; x: number; y: number; w: number; h: number };
/** Reads blurred barcodes from the bars and from the digits printed under them, until both agree. */
function createBlurReader() {
  const judge = createJudge(); let i = 0, good: number | undefined, worker: Worker | undefined, waiting: ((n: string[] | undefined) => void) | undefined, found: string | undefined, failed = false;
  const numbers = (d: ImageData) => new Promise<string[] | undefined>((ok) => {
    if (!worker) { worker = new Worker(new URL('./labelReader.worker.ts', import.meta.url), { type: 'module' }); worker.onmessage = (e: MessageEvent<ReaderReply>) => waiting?.('numbers' in e.data ? e.data.numbers : undefined); worker.onerror = () => waiting?.(undefined); }
    waiting = (n) => { waiting = undefined; ok(n); };
    worker.postMessage({ base: ocrBase(), numbers: true, pixels: { data: d.data, width: d.width, height: d.height } } satisfies ReaderRequest, [d.data.buffer]);
  });
  const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; return g; };
  const look = async (d: ImageData) => { const n = await numbers(d); if (n) found ??= judge.digits(n); else failed = true; };
  return {
    /** One look at the bars. The digits are read alongside, in a worker. */
    step(s: Source): Promise<void> | undefined {
      const [width, turn] = VIEWS[i % VIEWS.length], tilt = ((good !== undefined && i % 2 ? good : turn) * Math.PI) / 180, k = Math.min(width, s.w * 1.6) / s.w; i++;
      const g = canvas(s.w * k, s.h * k), { width: W, height: H } = g.canvas;
      g.translate(W / 2, H / 2); g.rotate(tilt); g.drawImage(s.image, s.x, s.y, s.w, s.h, -W / 2, -H / 2, W, H);
      const d = g.getImageData(0, 0, W, H).data, luma = new Uint8Array(W * H);
      for (let j = 0; j < luma.length; j++) luma[j] = (d[j * 4] * 77 + d[j * 4 + 1] * 150 + d[j * 4 + 2] * 29) >> 8;
      const r = readSoft({ data: luma, width: W, height: H });
      if (!r || r.score < 0.7) return undefined;
      if (r.score > 0.77) { found ??= judge.bars(r.text); if (r.margin > 0.05) good = ((tilt - r.at.tilt) * 180) / Math.PI; }
      if (waiting || failed || found) return undefined;
      // The barcode alone, straightened and enlarged, with room for the digits below.
      const z = 700 / (r.at.width * 1.5), c = canvas(700, 560);
      c.fillStyle = '#fff'; c.fillRect(0, 0, 700, 560); c.translate(350, 230); c.scale(z, z); c.rotate(-r.at.tilt); c.translate(W / 2 - r.at.x, H / 2 - r.at.y); c.rotate(tilt); c.drawImage(s.image, s.x, s.y, s.w, s.h, -W / 2, -H / 2, W, H);
      return look(c.getImageData(0, 0, 700, 560));
    },
    /** A number from the normal reader that is too weak to trust by itself. */
    hint(code: string) { if (code.length === 13) found ??= judge.bars(code); },
    result: (): BarcodeHit | undefined => (found ? { text: found, format: 'EAN13' } : undefined),
    stop() { worker?.terminate(); worker = undefined; waiting?.(undefined); },
  };
}
/** A photo: the normal reader first, then the one for blurred barcodes. */
export async function readBarcodePhoto(file: Blob): Promise<BarcodeHit | undefined> {
  const hit = await readBarcode(file);
  if (hit) return hit;
  const image = await createImageBitmap(file), blur = createBlurReader(), s = { image, x: 0, y: 0, w: image.width, h: image.height };
  try { for (let i = 0; i < VIEWS.length * 2; i++) { await blur.step(s); if (blur.result()) break; } return blur.result(); } finally { blur.stop(); image.close(); }
}
export function createVideoScanner() {
  const blur = createBlurReader(), began = performance.now();
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true })!;
  let turn = 0, last: { code: string; at: number } | undefined;
  const read = async (v: HTMLVideoElement): Promise<BarcodeHit | undefined> => {
    const p = PASSES[turn++ % PASSES.length], w = v.videoWidth * p.width, h = v.videoHeight * p.height, k = Math.min(p.scale, 2600 / w);
    canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
    g.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
    const hit = await readBarcode(g.getImageData(0, 0, canvas.width, canvas.height), p.lines);
    if (blur.result()) return blur.result();
    if (!hit) {
      // Still nothing after a moment: the picture is probably too soft, which is usual for laptop cameras.
      if (turn % 2 || performance.now() - began < 1200) return undefined;
      void blur.step({ image: v, x: v.videoWidth * 0.08, y: v.videoHeight * 0.1, w: v.videoWidth * 0.84, h: v.videoHeight * 0.8 });
      return blur.result();
    }
    // A clean 12 or 13 digit read is accepted at once. The looser passes, and short codes, occasionally misread, so they need a second matching read.
    if (p.strict && hit.text.length >= 12) return hit;
    if (p.lines < 2) { blur.hint(hit.text); return blur.result(); } // a single line is easily misread
    const now = performance.now(), again = last?.code === hit.text && now - last.at < 2000;
    last = { code: hit.text, at: now };
    return again ? hit : undefined;
  };
  return { read, stop: () => blur.stop() };
}

export function cameraError(e: unknown): string {
  const n = (e as { name?: string })?.name;
  if (n === 'NotAllowedError') return 'Camera access is blocked. Allow it in your browser or iPhone settings, or use one of the options below.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No camera was found on this device.';
  if (n === 'NotReadableError') return 'The camera is being used by another app.';
  return 'The camera is not available here. It needs a secure (https) connection.';
}
export async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
}
// Not in TypeScript's DOM types yet; support varies, so every use is optional.
type CameraExtras = { focusMode?: string[]; zoom?: { min: number; max: number }; torch?: boolean };
const setCamera = (t: MediaStreamTrack, c: { focusMode?: string; zoom?: number; torch?: boolean }) => t.applyConstraints({ advanced: [c as MediaTrackConstraintSet] });
/** Keeps refocusing, and zooms 2x so the pack can be held at a distance the lens can focus on. Returns whether there is a light. */
export async function tuneForBarcodes(stream: MediaStream): Promise<boolean> {
  const t = stream.getVideoTracks()[0], c = (t?.getCapabilities?.() ?? {}) as CameraExtras;
  if (c.focusMode?.includes('continuous')) await setCamera(t, { focusMode: 'continuous' }).catch(() => {});
  if (c.zoom && c.zoom.max >= 2 && matchMedia('(pointer: coarse)').matches) await setCamera(t, { zoom: Math.max(2, c.zoom.min) }).catch(() => {});
  return !!c.torch;
}
export const setTorch = (stream: MediaStream, torch: boolean) => setCamera(stream.getVideoTracks()[0], { torch });

/** Decodes any photo, with EXIF rotation applied. Very large ones are reduced to save memory. */
export async function prepareForOcr(file: Blob, turns = 0): Promise<ImageData> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, 2600 / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k), c = document.createElement('canvas');
    [c.width, c.height] = turns % 2 ? [h, w] : [w, h];
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.translate(c.width / 2, c.height / 2); g.rotate((turns * Math.PI) / 2); g.drawImage(img, -w / 2, -h / 2, w, h);
    return g.getImageData(0, 0, c.width, c.height);
  } finally { URL.revokeObjectURL(url); }
}

const ocrBase = () => new URL(`ocr/${__OCR_VERSION__}/`, document.baseURI).href;
function runReader(image?: ImageData, onProgress?: (p: number) => void): Promise<ReadWord[][]> {
  const worker = new Worker(new URL('./labelReader.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<ReadWord[][]>((ok, no) => {
    worker.onmessage = (e: MessageEvent<ReaderReply>) => { const m = e.data; if ('progress' in m) onProgress?.(m.progress); else if ('rows' in m) ok(m.rows); else if ('error' in m) no(new Error(m.error)); };
    worker.onerror = (e) => no(new Error(e.message || 'The label reader could not start'));
    worker.postMessage({ base: ocrBase(), pixels: image && { data: image.data, width: image.width, height: image.height } } satisfies ReaderRequest, image ? [image.data.buffer] : []);
  }).finally(() => worker.terminate()); // frees its memory, which matters on phones
}
/** Runs entirely in this browser; the photo is never uploaded. */
export async function recognise(image: ImageData, onProgress?: (p: number) => void): Promise<{ lines: OcrLine[]; confidence: number }> {
  const lines = (await runReader(image, onProgress)).map((r) => ({ words: r.map((w) => ({ text: w.text, confidence: w.confidence, x: w.x })) })), all = lines.flatMap((l) => l.words);
  return { lines, confidence: all.length ? all.reduce((a, w) => a + w.confidence, 0) / all.length : 0 };
}
const OCR_FILES = ['engine.js', 'engine.wasm', 'detect.onnx', 'read.onnx', 'chars.txt'];
/** True when every part of the label reader is already kept for offline use. */
export async function ocrStoredOffline(): Promise<boolean> {
  try { const urls = (await (await caches.open('ocr-engine')).keys()).map((r) => r.url); return OCR_FILES.every((f) => urls.includes(ocrBase() + f)); } catch { return false; }
}
/** Loads the reader once so the service worker keeps a copy for offline use, and removes copies of older versions. */
export async function prepareOcrOffline() {
  await runReader();
  try { const c = await caches.open('ocr-engine'); for (const r of await c.keys()) if (!r.url.startsWith(ocrBase())) await c.delete(r); } catch { /* no cache here */ }
}

/** Runs the label reader off the main thread. Everything is loaded from this site and nothing is sent anywhere. */
import * as ort from 'onnxruntime-web/wasm';
import { readLabel, readNumbers, type Models, type Pixels, type ReadWord, type Tensor } from './labelReader';

export type ReaderRequest = { base: string; pixels?: Pixels; /** Only look for long numbers. */ numbers?: boolean };
export type ReaderReply = { progress: number } | { rows: ReadWord[][] } | { numbers: string[] } | { error: string };
const reply = (m: ReaderReply) => postMessage(m);

async function load(base: string): Promise<Models> {
  ort.env.wasm.wasmPaths = { mjs: `${base}engine.js`, wasm: `${base}engine.wasm` }; ort.env.wasm.numThreads = 1; // more threads need headers that GitHub Pages cannot send
  const get = async (f: string) => { const r = await fetch(base + f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; };
  const session = async (f: string) => {
    const s = await ort.InferenceSession.create(new Uint8Array(await (await get(f)).arrayBuffer()), { executionProviders: ['wasm'] });
    return async (t: Tensor): Promise<Tensor> => { const o = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t.data, t.dims) }))[s.outputNames[0]]; return { data: o.data as Float32Array, dims: o.dims }; };
  };
  const chars = (await (await get('chars.txt')).text()).replace(/\r?\n$/, '').split(/\r?\n/);
  const detect = await session('detect.onnx'), read = await session('read.onnx');
  return { detect, read, chars: ['', ...chars, ' '] };
}
let models: Promise<Models> | undefined;
onmessage = async ({ data: { base, pixels, numbers } }: MessageEvent<ReaderRequest>) => {
  try {
    const m = await (models ??= load(base));
    if (numbers) reply({ numbers: pixels ? await readNumbers(pixels, m) : [] });
    else reply({ rows: pixels ? await readLabel(pixels, m, (progress) => reply({ progress })) : [] });
  } catch (x) { models = undefined; reply({ error: String(x) }); }
};

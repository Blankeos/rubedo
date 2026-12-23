// Times the solver inside the WebAssembly module, the way the page runs it.
import { readFile } from "node:fs/promises";
const bytes = await readFile(new URL("../web/rubedo.wasm", import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes, {});
const e = instance.exports;
if (e.__wasm_call_ctors) e.__wasm_call_ctors();
const alloc = (n, align) => { const p = e.blood_alloc(n, align) >>> 0; if (!p) throw Error("out of memory"); return p; };
const nMoves = e.rb_moves_len() >>> 0, nFar = e.rb_far_len() >>> 0, nState = e.rb_state_len() >>> 0, nFrame = e.rb_frame_len() >>> 0;
const pMoves = alloc(nMoves * 2, 16), pFar = alloc(nFar, 16), pSt = alloc(nState * 4, 16), pFr = alloc(nFrame * 4, 16);
const pCube = alloc(40, 16), pOut = alloc(64, 16);
let t = performance.now();
e.rb_tables(pMoves, nMoves, pFar, nFar);
console.log("tables", (performance.now() - t).toFixed(0), "ms");
e.rb_start(pSt, nState, 1);
let total = 0, worst = 0, slow = 0, time = 0;
const runs = 200;
for (let seed = 1; seed <= runs; seed++) {
  e.rb_shuffle(pSt, nState, seed);
  for (let i = 0; i < 600; i++) e.rb_tick(pSt, nState, 1 / 60, 1.6, pFr, nFrame);
  e.rb_cube(pSt, nState, pCube, 40);
  t = performance.now();
  const n = e.rb_solve(pMoves, nMoves, pFar, nFar, pCube, 40, 22, 400000, pOut, 64) >>> 0;
  const ms = performance.now() - t;
  if (n > 30) throw Error("no answer for seed " + seed);
  if (!e.rb_answer(pSt, nState, pOut, n, 0)) throw Error("answer refused for seed " + seed);
  for (let i = 0; i < 1500; i++) e.rb_tick(pSt, nState, 1 / 60, 1.6, pFr, nFrame);
  const fr = new Float32Array(e.memory.buffer, pFr, nFrame);
  if (fr[44] !== 1) throw Error("not solved for seed " + seed);
  total += n; worst = Math.max(worst, n); slow = Math.max(slow, ms); time += ms;
}
console.log(`${runs} scrambles: mean ${(total / runs).toFixed(2)} moves, longest ${worst}; mean ${(time / runs).toFixed(1)} ms, slowest ${slow.toFixed(0)} ms`);
t = performance.now();
for (let i = 0; i < 6000; i++) e.rb_tick(pSt, nState, 1 / 60, 1.6, pFr, nFrame);
console.log("tick", ((performance.now() - t) / 6000 * 1000).toFixed(1), "µs");
console.log("memory", (e.memory.buffer.byteLength / 1048576).toFixed(1), "MB");

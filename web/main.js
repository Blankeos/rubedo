// The page: loads the Blood module, passes it what the player does, and shows what it says.
import { createRenderer, F, QUALITY } from "./gl.js";
import { createSound } from "./sound.js";

const $ = (id) => document.getElementById(id);
const canvas = $("view");
const FACES = "URFDLB";
const moveName = (mv) => FACES[(mv / 3) | 0] + ["", "2", "′"][mv % 3];
const SPEEDS = [0.5, 1, 2, 4];
const MODE = { FREE: 0, SCRAMBLING: 1, RACING: 2, SOLVING: 3 };
const EV = { TURN: 0, LAND: 1, SOLVED: 2, LUB: 3, DUB: 4, SCRAMBLED: 5, SNAP: 6 };

const store = {
  get(key, fallback) { try { const v = localStorage.getItem("rubedo." + key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem("rubedo." + key, JSON.stringify(value)); } catch { /* private window: nothing is kept */ } },
};

function fail(message) {
  $("fail").textContent = message;
  $("fail").hidden = false;
}

async function load() {
  const url = new URL("rubedo.wasm", import.meta.url);
  let result;
  try { result = await WebAssembly.instantiateStreaming(fetch(url), {}); }
  catch { result = await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(), {}); }
  const e = result.instance.exports;
  if (e.__wasm_call_ctors) e.__wasm_call_ctors();
  return e;
}

async function main() {
  let e, renderer;
  try {
    renderer = createRenderer(canvas);
    e = await load();
  } catch (err) {
    fail("Rubedo can't run here: " + err.message);
    throw err;
  }
  const sound = createSound();

  // ---- Memory the module works in. All of it is ours to hand over. ----
  const alloc = (bytes) => { const p = e.blood_alloc(bytes, 16) >>> 0; if (!p) throw new Error("out of memory"); return p; };
  const nSt = e.rb_state_len() >>> 0, nFr = e.rb_frame_len() >>> 0, nMoves = e.rb_moves_len() >>> 0, nFar = e.rb_far_len() >>> 0;
  const pSt = alloc(nSt * 4), pFr = alloc(nFr * 4), pCube = alloc(40), pOut = alloc(64), pMoves = alloc(nMoves * 2), pFar = alloc(nFar);
  let buffer = null, fr = null;
  const frame = () => { if (buffer !== e.memory.buffer) { buffer = e.memory.buffer; fr = new Float32Array(buffer, pFr, nFr); } return fr; };
  e.rb_start(pSt, nSt, (Math.random() * 0xffffffff) >>> 0);
  // A step back on a wide screen, to leave room for the words; a step in on a tall one, where the cube is small.
  e.rb_zoom(pSt, nSt, innerWidth < innerHeight ? 0.82 : 1.13);

  // The solver's tables take a moment, so they are filled just after the first picture.
  let tablesReady = false, wanted = null;
  setTimeout(() => { e.rb_tables(pMoves, nMoves, pFar, nFar); tablesReady = true; }, 60);

  // ---- Settings ----
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const settings = {
    patterns: store.get("patterns", false),
    calm: store.get("calm", reduce.matches),
    quality: store.get("quality", "auto"),
    muted: store.get("muted", false),
    speed: store.get("speed", 1),
  };
  let level = settings.quality === "auto" ? "high" : settings.quality;
  renderer.setQuality(QUALITY[level]);
  e.rb_calm(pSt, nSt, settings.calm ? 1 : 0);
  e.rb_speed(pSt, nSt, settings.speed);
  sound.setMuted(settings.muted);
  $("patterns").checked = settings.patterns;
  $("calm").checked = settings.calm;
  $("quality").value = settings.quality;
  $("sound").setAttribute("aria-pressed", String(!settings.muted));
  $("speed").textContent = settings.speed + "×";

  // ---- Words that come and go ----
  let toastTimer = 0;
  const toast = (html, seconds = 3) => {
    $("toast").innerHTML = html;
    $("toast").classList.add("on");
    clearTimeout(toastTimer);
    if (seconds) toastTimer = setTimeout(() => $("toast").classList.remove("on"), seconds * 1000);
  };
  const untip = () => $("tip").classList.add("gone");
  const clock = (s) => { const m = Math.floor(s / 60); return m + ":" + (s - m * 60).toFixed(2).padStart(5, "0"); };

  // ---- Scrambles have a short code, so one can be passed on ----
  let seed = 0;
  const codeOf = (n) => n.toString(36);
  const seedOf = (code) => { const n = parseInt(code, 36); return Number.isFinite(n) && n >= 0 && n <= 0xffffffff && /^[0-9a-z]{1,7}$/.test(code) ? n : null; };
  const shuffle = (withSeed) => {
    seed = withSeed ?? ((Math.random() * 0xffffffff) >>> 0);
    e.rb_shuffle(pSt, nSt, seed);
    $("seed").value = codeOf(seed);
    history.replaceState(null, "", "#" + codeOf(seed));
    $("toast").classList.remove("on");
    untip();
  };

  // ---- The solver ----
  const solve = (hint) => {
    const f = frame();
    if (f[F.MODE] === MODE.SCRAMBLING) return;
    if (!tablesReady || f[F.BUSY]) { wanted = { hint, until: performance.now() + 1500 }; return; }
    wanted = null;
    if (f[F.SOLVED]) { toast("Already solved. Shuffle it first."); return; }
    e.rb_cube(pSt, nSt, pCube, 40);
    const n = e.rb_solve(pMoves, nMoves, pFar, nFar, pCube, 40, 21, 600000, pOut, 64) >>> 0;
    if (n === 0 || n > 32 || !e.rb_answer(pSt, nSt, pOut, n, hint ? 1 : 0)) { toast("Couldn't solve that. Try again."); return; }
    untip();
    if (!hint) $("toast").classList.remove("on");
  };

  // ---- Best times, kept on this device ----
  const showBest = () => {
    const best = store.get("best", []);
    $("best").innerHTML = best.length
      ? best.map((b) => `<li><span>${clock(b.t)}</span><span>${b.moves} moves</span></li>`).join("")
      : `<li class="none">None yet. Shuffle, then solve it yourself.</li>`;
  };
  const keepBest = (t, moves) => {
    const best = store.get("best", []);
    best.push({ t, moves, seed: codeOf(seed), at: Date.now() });
    best.sort((a, b) => a.t - b.t);
    store.set("best", best.slice(0, 5));
    showBest();
    return best[0].t === t;
  };
  showBest();

  // ---- Buttons ----
  const gesture = (fn) => (ev) => { sound.start(); fn(ev); };
  $("shuffle").onclick = gesture(() => shuffle());
  $("solve").onclick = gesture(() => solve(false));
  $("hint").onclick = gesture(() => solve(true));
  $("undo").onclick = gesture(() => e.rb_undo(pSt, nSt));
  $("play").onclick = gesture(() => e.rb_play(pSt, nSt, frame()[F.SOL_PLAY] ? 0 : 1));
  $("back").onclick = gesture(() => e.rb_step(pSt, nSt, 1));
  $("forward").onclick = gesture(() => e.rb_step(pSt, nSt, 0));
  $("speed").onclick = () => {
    settings.speed = SPEEDS[(SPEEDS.indexOf(settings.speed) + 1) % SPEEDS.length];
    e.rb_speed(pSt, nSt, settings.speed);
    $("speed").textContent = settings.speed + "×";
    store.set("speed", settings.speed);
  };
  $("sound").onclick = () => {
    settings.muted = !settings.muted;
    sound.start();
    sound.setMuted(settings.muted);
    $("sound").setAttribute("aria-pressed", String(!settings.muted));
    store.set("muted", settings.muted);
  };
  const panel = (open) => { $("panel").hidden = !open; $("more").setAttribute("aria-expanded", String(open)); };
  $("more").onclick = () => panel($("panel").hidden);
  $("patterns").onchange = (ev) => { settings.patterns = ev.target.checked; store.set("patterns", settings.patterns); };
  $("calm").onchange = (ev) => { settings.calm = ev.target.checked; e.rb_calm(pSt, nSt, settings.calm ? 1 : 0); store.set("calm", settings.calm); };
  $("quality").onchange = (ev) => {
    settings.quality = ev.target.value;
    store.set("quality", settings.quality);
    level = settings.quality === "auto" ? "high" : settings.quality;
    renderer.setQuality(QUALITY[level]);
    slow = 0; counted = 0;
  };
  const playSeed = () => { const n = seedOf($("seed").value.trim().toLowerCase()); if (n === null) { toast("That code isn't a scramble."); return; } sound.start(); shuffle(n); panel(false); };
  $("seedGo").onclick = playSeed;
  $("seed").onkeydown = (ev) => { if (ev.key === "Enter") playSeed(); };
  $("seedCopy").onclick = async () => {
    const link = location.origin + location.pathname + "#" + ($("seed").value.trim().toLowerCase() || codeOf(seed));
    try { await navigator.clipboard.writeText(link); toast("Link copied."); } catch { toast(link, 6); }
  };

  // ---- Fingers and the mouse ----
  const fingers = new Map();
  let pinch = 0;
  const point = (ev) => {
    const r = canvas.getBoundingClientRect();
    return [(2 * (ev.clientX - r.left) / r.width - 1) * (r.width / r.height), 1 - 2 * (ev.clientY - r.top) / r.height];
  };
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  canvas.addEventListener("pointerdown", (ev) => {
    sound.start();
    panel(false);
    canvas.setPointerCapture(ev.pointerId);
    fingers.set(ev.pointerId, point(ev));
    if (fingers.size === 1) { e.rb_down(pSt, nSt, ...point(ev)); canvas.classList.add("held"); }
    else if (fingers.size === 2) { e.rb_up(pSt, nSt, 0); pinch = spread(); }
    untip();
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!fingers.has(ev.pointerId)) return;
    const before = fingers.get(ev.pointerId), now = point(ev);
    fingers.set(ev.pointerId, now);
    if (fingers.size === 1) e.rb_drag(pSt, nSt, ...now);
    else if (fingers.size === 2) {
      const s = spread();
      if (pinch > 0.01 && s > 0.01) e.rb_zoom(pSt, nSt, pinch / s);
      pinch = s;
      e.rb_orbit(pSt, nSt, (now[0] - before[0]) * 0.75, (now[1] - before[1]) * -0.75);
    }
  });
  const lift = (keep) => (ev) => {
    if (!fingers.delete(ev.pointerId)) return;
    if (fingers.size === 0) { e.rb_up(pSt, nSt, keep ? 1 : 0); canvas.classList.remove("held"); }
  };
  canvas.addEventListener("pointerup", lift(true));
  canvas.addEventListener("pointercancel", lift(false));
  canvas.addEventListener("wheel", (ev) => { ev.preventDefault(); e.rb_zoom(pSt, nSt, Math.exp(ev.deltaY * 0.0012)); }, { passive: false });
  canvas.addEventListener("contextmenu", (ev) => ev.preventDefault());

  // ---- Keys ----
  addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { panel(false); return; }
    if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.target.matches("input, select")) return;
    const k = ev.key.toLowerCase();
    const face = FACES.toLowerCase().indexOf(k);
    const solving = frame()[F.MODE] === MODE.SOLVING;
    sound.start();
    if (face >= 0 && k.length === 1) { e.rb_move(pSt, nSt, face * 3 + (ev.shiftKey ? 2 : 0)); untip(); }
    else if (k === " ") { ev.preventDefault(); if (ev.repeat) return; solving ? $("play").click() : shuffle(); }
    else if (k === "enter") { if (!ev.repeat && !ev.target.matches("button")) solve(false); }
    else if (k === "z" || k === "backspace") e.rb_undo(pSt, nSt);
    else if (k === "h") solve(true);
    else if (k === "m") $("sound").click();
    else if (k === "," && solving) e.rb_step(pSt, nSt, 1);
    else if (k === "." && solving) e.rb_step(pSt, nSt, 0);
    else if (k === "arrowleft") e.rb_orbit(pSt, nSt, -0.18, 0);
    else if (k === "arrowright") e.rb_orbit(pSt, nSt, 0.18, 0);
    else if (k === "arrowup") e.rb_orbit(pSt, nSt, 0, 0.14);
    else if (k === "arrowdown") e.rb_orbit(pSt, nSt, 0, -0.14);
    else return;
    if (k.startsWith("arrow")) ev.preventDefault();
  });

  // ---- What the frame says, shown in words ----
  const shown = { mode: -1, len: -1, pos: -1, play: -1, time: "", moves: -1, hint: -2, hist: -1, clock: null, showing: null };
  const hud = (f) => {
    const mode = f[F.MODE], len = f[F.SOL_LEN], pos = f[F.SOL_POS], play = f[F.SOL_PLAY];
    if (len !== shown.len) {
      shown.len = len; shown.pos = -1;
      $("moves").innerHTML = Array.from({ length: len }, (_, i) => `<li>${moveName(f[F.SOL + i])}</li>`).join("");
    }
    // The solution and its controls are there only while it plays.
    const showing = len > 0 && mode === MODE.SOLVING;
    if (showing !== shown.showing) {
      shown.showing = showing;
      $("answer").hidden = !showing;
      $("tip").hidden = showing;
    }
    if (pos !== shown.pos && len > 0) {
      shown.pos = pos;
      [...$("moves").children].forEach((li, i) => { li.className = i < pos ? "done" : i === pos ? "now" : ""; });
      const now = $("moves").children[Math.min(pos, len - 1)];
      if (now) now.scrollIntoView({ inline: "center", block: "nearest", behavior: settings.calm ? "auto" : "smooth" });
      $("back").disabled = pos === 0;
      $("forward").disabled = pos >= len;
    }
    if (play !== shown.play) {
      shown.play = play;
      $("play").classList.toggle("paused", !play);
      $("play").setAttribute("aria-label", play ? "Pause" : "Play");
    }
    if (mode !== shown.mode || f[F.HIST] !== shown.hist) {
      shown.mode = mode; shown.hist = f[F.HIST];
      const quiet = mode === MODE.SCRAMBLING;
      $("solve").disabled = quiet;
      $("hint").disabled = quiet || mode === MODE.SOLVING;
      $("undo").disabled = quiet || mode === MODE.SOLVING || f[F.HIST] === 0;
      $("solve").textContent = mode === MODE.SOLVING ? "Solving" : "Solve";
    }
    // The clock shows once a scramble is waiting, runs from the first turn, and stays after.
    const clockState = f[F.TIMER_ON] ? "running" : f[F.ARMED] ? "waiting" : f[F.ELAPSED] > 0 && mode !== MODE.SCRAMBLING ? "stopped" : null;
    if (clockState !== shown.clock) {
      shown.clock = clockState;
      $("clock").hidden = clockState === null;
      $("clock").classList.toggle("waiting", clockState === "waiting");
    }
    if (clockState) {
      const t = clock(f[F.ELAPSED]);
      if (t !== shown.time) { shown.time = t; $("time").textContent = t; }
      if (f[F.MOVES] !== shown.moves) { shown.moves = f[F.MOVES]; $("count").textContent = f[F.MOVES] === 1 ? "1 move" : f[F.MOVES] + " moves"; }
    }
    if (f[F.HINT_MOVE] !== shown.hint) {
      shown.hint = f[F.HINT_MOVE];
      if (shown.hint >= 0) toast(`Turn <b>${moveName(shown.hint)}</b>`, 0);
      else if ($("toast").textContent.startsWith("Turn ")) $("toast").classList.remove("on");
    }
  };

  // Every sound goes through here, so a recording can note it down and play it back later.
  const heard = [];
  let filmed = 0;
  const say = (name, ...args) => { sound[name](...args); if (filming) heard.push([filmed, name, args]); };
  const hear = (f) => {
    const fast = f[F.MODE] === MODE.SCRAMBLING;
    const pulse = Math.min(1, Math.max(0, (f[F.RATE] - 0.9) / 1.2));
    if (f[F.EV + EV.TURN]) say("turn", fast);
    if (f[F.EV + EV.SNAP]) say("snap", fast);
    for (let i = 0; i < Math.min(3, f[F.EV + EV.LAND]); i++) say("drip");
    if (f[F.EV + EV.LUB]) say("lub", pulse);
    if (f[F.EV + EV.DUB]) say("dub", pulse);
    if (f[F.EV + EV.SCRAMBLED]) say("scrambled");
    const solved = f[F.EV + EV.SOLVED];
    if (solved) {
      say("solved");
      if (solved === 1) {
        const first = keepBest(f[F.ELAPSED], f[F.MOVES]);
        toast(`Solved in <b>${clock(f[F.ELAPSED])}</b>, ${f[F.MOVES]} moves${first ? ". Your best." : ""}`, 7);
      } else {
        toast(shown.len > 0 ? `Solved in <b>${shown.len}</b> moves` : "Solved", 5);
      }
    }
  };

  // ---- Each frame ----
  let last = 0, slow = 0, counted = 0, filming = false;
  const step = (dt) => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.resize(w, h, window.devicePixelRatio || 1);
    e.rb_tick(pSt, nSt, dt, w / h, pFr, nFr);
    const f = frame();
    hear(f);
    hud(f);
    renderer.draw(f, settings);
    if (wanted && tablesReady && !f[F.BUSY]) solve(wanted.hint);
    else if (wanted && performance.now() > wanted.until) wanted = null;
  };
  const loop = (now) => {
    if (filming) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    step(dt);
    // On Auto, give up detail when frames run long.
    if (settings.quality === "auto" && now > 1500 && level !== "low") {
      counted++; if (dt > 0.024) slow++;
      if (counted >= 90) {
        if (slow > 45) { level = level === "high" ? "medium" : "low"; renderer.setQuality(QUALITY[level]); }
        counted = 0; slow = 0;
      }
    }
    requestAnimationFrame(loop);
  };
  document.addEventListener("visibilitychange", () => { last = 0; });
  requestAnimationFrame(loop);

  // A scramble named in the address plays as soon as the page is up.
  const named = seedOf(location.hash.slice(1).toLowerCase());
  if (named !== null) setTimeout(() => shuffle(named), 500);

  // For recording and tests: step the game by hand, a fixed slice of time at a go.
  window.rubedo = {
    film(on = true) { filming = on; if (!on) { last = 0; requestAnimationFrame(loop); } },
    advance(frames = 1, dt = 1 / 60) { for (let i = 0; i < frames; i++) { step(dt); filmed += dt; } return Array.from(frame().subarray(F.MODE, F.EV)); },
    // The sound of everything filmed so far, as 16-bit samples at 48 kHz in two channels.
    async soundtrack() {
      const rate = 48000, offline = new OfflineAudioContext(2, Math.ceil((filmed + 5) * rate), rate), track = createSound(offline);
      track.start();
      for (const [t, name, args] of heard) { track.at(t); track[name](...args); }
      const made = await offline.startRendering();
      const l = made.getChannelData(0), r = made.getChannelData(1), pcm = new Int16Array(l.length * 2);
      for (let i = 0; i < l.length; i++) { pcm[i * 2] = Math.max(-1, Math.min(1, l[i])) * 32767; pcm[i * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767; }
      let text = ""; const bytes = new Uint8Array(pcm.buffer);
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return btoa(text);
    },
    shuffle, solve, frame: () => Array.from(frame()), quality: () => level, size: () => renderer.size,
    turn: (mv) => e.rb_move(pSt, nSt, mv),
    orbit: (dx, dy) => e.rb_orbit(pSt, nSt, dx, dy),
  };
}

main();

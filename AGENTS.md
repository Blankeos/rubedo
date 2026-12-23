# Rubedo

A cube puzzle in the browser that bleeds: shuffle it, solve it by hand, or watch it solve itself. The game is written in Blood (pre-alpha; version pinned in `package.blood`) and compiled to WebAssembly. The page draws what the module says with WebGL 2.

## Commands

- `just test`: the Blood tests. `blood check`: types only.
- `just dev`: builds the module and serves the game at http://localhost:8137.
- `just build`: the whole game in `dist/`. `just deploy` puts that on Cloudflare, which makes it public.
- `just bench`: times the solver inside the module.

The build needs `wasm-ld`: on `PATH`, in `$BLOOD_WASM_LD`, or the one that comes with rustup.

## Files

Blood, the game:

- `cube.blood`: the cube as corners and edges, and the 18 moves.
- `coords.blood`, `tables.blood`, `solver.blood`: the two-stage solver and its lookup tables.
- `space.blood`: where stickers sit in 3D, and how a turn moves them.
- `world.blood`: everything that moves. Turns, the camera, dragging, drops, the heartbeat, the timer.
- `exports.blood`: the functions the page calls. `rng.blood`: seeded chance.

JavaScript, the page (`web/`):

- `main.js`: loads the module, passes on input, shows the words.
- `gl.js` and `shaders.js`: drawing. `sound.js`: sound, made from oscillators.

## How the two halves talk

A Blood module keeps nothing between calls, so the page owns two arrays and passes them in:

- the **state**, which only Blood reads and writes;
- the **frame**, which `tick` fills and the page draws from.

The frame's layout is the `F_` constants in `world.blood` and the `F` table in `web/gl.js`. Change both together.

## Rules

- A turn clockwise, seen from outside, is a turn of -90 degrees about the way the face looks. `space_tests.blood` holds the drawing to the model.
- The six colours must stay easy to tell apart. Never rely on colour alone: the marks in settings must keep working.
- With calm motion on: no drops, no beat, no flash, no tide. The cube still turns.
- Stylized, never gore.
- Sound starts only after the player has touched the page.
- Nothing in the page decides what the cube does. If it needs a rule, the rule goes in Blood.

## Blood traps met here

- No values live between calls into a module: keep state in arrays the caller owns.
- A sentinel next to real values bites: `face + 3 != last` treated "no face" (6) as the face opposite to D. Use a value far away.
- `u64` subtraction traps below zero. Check before subtracting depths.
- There is no `as`: write `x.to_f32()`, `x.to_u64()`. A float goes to an index through `to_i64().to_u64()`.
- Exported functions take slices as a pointer and a length, in that order.

# Rubedo

A cube puzzle that bleeds. Shuffle it, solve it by hand, or let it solve itself in about twenty turns while its heart speeds up.

The game is written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly. The page draws it with WebGL 2.

![The cube, solved and waiting](docs/idle.jpg)

![The solver playing its answer](docs/solving.jpg)

![Solved: the flood](docs/solved.jpg)

<p>
  <img src="docs/marks-hint.jpg" alt="Marks on the colours, and a hint" width="66%">
  <img src="docs/phone.jpg" alt="On a phone" width="25%">
</p>

## Play

- Drag a face to turn it. Drag beside the cube to look around. Pinch or scroll to zoom.
- `U R F D L B` turn a face, with Shift to turn it back.
- Space shuffles, or pauses the answer. Enter solves. `Z` undoes, `H` hints, `M` mutes.
- While the answer plays you can pause it, step through it both ways and change its speed.
- The timer starts with your first turn after a shuffle. Your five best times stay in the browser. A hint or the solver means the time doesn't count.
- Every shuffle has a short code. Settings can copy a link that deals the same shuffle to someone else.
- Settings also has marks on the colours for eyes that mix them up, calm motion, and detail.

## Run it

You need [Blood](https://github.com/anomalyco/blood) 0.0.20, [just](https://just.systems), Python 3 and `wasm-ld` (the one that comes with rustup is found by itself).

```sh
just dev     # build, then serve at http://localhost:8137
just test    # the Blood tests
just build   # the whole game in dist/
just bench   # time the solver (needs Node)
```

`just deploy` puts `dist/` on Cloudflare as static files. That makes the game public.

## What is Blood and what isn't

Blood holds the game: the cube, the shuffle, the solver, every turn and its easing, the camera, what a drag means, the drops and ripples, the heartbeat, the timer. It keeps no state of its own between calls; the page lends it two arrays of numbers, one to remember with and one to describe the next picture.

JavaScript does what Blood can't reach in a browser yet: drawing with WebGL (the shaders are GLSL), the buttons and words, passing on input, making the sound, and remembering your settings.

## The solver

Two stages, after Kociemba. The first brings the cube into the family of positions that need only half turns of the four sides; the second finishes it. Lookup tables are built when the page opens, in about a fifth of a second. An answer is usually 20 or 21 turns and takes a few milliseconds to find.

## Size

About 128 KB in all, 46 KB once compressed. The module is 60 KB of that.

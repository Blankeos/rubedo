default:
    just --list

[doc('Build the module and serve the game at http://localhost:8137')]
dev: wasm
    python3 -m http.server 8137 --bind 127.0.0.1 --directory web

[doc('Run the Blood tests')]
test:
    blood test --timeout 120

[doc('Compile the Blood package to web/rubedo.wasm')]
wasm:
    scripts/build.sh

[doc('Build the module and copy the whole game into dist/')]
build: wasm
    rm -rf dist && mkdir dist && cp web/* dist/
    du -ch dist/* | tail -1

[doc('Time the solver inside the module')]
bench: wasm
    node scripts/bench.mjs

[doc('Put dist/ on Cloudflare as static files. This makes the game public.')]
deploy: build
    bunx wrangler deploy

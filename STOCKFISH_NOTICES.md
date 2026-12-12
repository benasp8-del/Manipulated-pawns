# Stockfish notices

This project includes the unmodified Stockfish.js 19.0.2 lite single-threaded WebAssembly engine in `vendor/stockfish/`.

- Upstream project: https://github.com/nmrugg/stockfish.js/tree/v19.0.2
- Original Stockfish project: https://github.com/official-stockfish/Stockfish
- Engine license: GNU General Public License v3.0; see `vendor/stockfish/COPYING.txt`.
- Browser package usage and release notes: https://github.com/nmrugg/stockfish.js/blob/v19.0.2/README.md
- Corresponding source and build scripts: [Stockfish.js v19.0.2 source archive](vendor/stockfish/stockfish-js-v19.0.2-source.tar.gz).
- Lite evaluation network embedded in this build: [nn-61e7af4bb97d.nnue](vendor/stockfish/nn-61e7af4bb97d.nnue), from the [Stockfish NNUE distribution](https://tests.stockfishchess.org/api/nn/nn-61e7af4bb97d.nnue). Its SHA-256 is `61e7af4bb97d51eeeb25d322916f86513b5cd3a827ce189c98c6e31946f99e5b`.
- To build the lite single-threaded target, extract the archive, place the network in `src/`, set up the Emscripten toolchain indicated by `build.js` and run `node build.js --all --only-lite-single` from the extracted source directory. The supplied JavaScript and WASM match the upstream release downloads byte for byte.
- The example artwork in the source archive credits Cburnett. See the [BSD 3-Clause notice](CBURNETT_NOTICES.md).
- The lite single-threaded engine is used to avoid SharedArrayBuffer/cross-origin-isolation requirements and to run on both Windows browsers and Chromebook Chrome.

The engine is started locally in a Web Worker. It is not downloaded from a service at runtime; only the project's local `.js` and `.wasm` files are loaded.

# cpTimer

A local-first speedcubing timer with WCA scrambles, solve history, statistics, smart-cube input, and video replay and export.

## Run locally

Requires Node.js 22 or later and npm.

    npm ci
    npm start

Open the URL printed by Vite. Solves, settings, and recordings are stored in your browser. For a production build, run **npm run build** and serve **packages/app/dist** at the root of an HTTPS origin. **npm run check** runs the TypeScript checks and tests.

## Solve reconstruction

Reconstruct a recorded 3×3 solve from its solve dialog. Inference runs locally in the browser using WebGPU; each reconstruction attempt downloads the two pinned stock checkpoints directly from their original public GitHub URLs and verifies each exact byte length and SHA-256 before use. cpTimer does not bundle, proxy, or rehost model weights, and solve footage stays in the browser. Reconstruction needs an internet connection for the model downloads and a browser with WebGPU. You can also run the [standalone reconstructor](https://github.com/sixtyfour1016/cube-solve-reconstruction) separately and import its JSON.

## License

cpTimer's original source is licensed under [AGPL-3.0-only](LICENSE). Third-party code and assets retain their own terms; see [Third-party notices](THIRD_PARTY_NOTICES.md). The app's info button opens the generated notice page.

cpTimer is an independent project. Its csTimer backup importer supports the csTimer format, and the interface was inspired by csTimer.

# cpTimer

A local-first speedcubing timer with WCA scrambles, solve history, statistics, smart-cube input, and video replay and export.

## Run locally

Requires Node.js 22 or later and npm.

    npm ci
    npm start

Open the URL printed by Vite. Solves, settings, and recordings are stored in your browser. For a production build, run **npm run build** and serve **packages/app/dist** at the root of an HTTPS origin. **npm run check** runs the TypeScript checks and tests.

## Solve reconstruction

Record a solve in cpTimer or run the [standalone reconstructor](https://github.com/sixtyfour1016/cube-solve-reconstruction) separately and import its JSON into the recorded solve. cpTimer checks the scramble and replays the moves before attaching the reconstruction. Automatic video inference is not part of the static build. The static build does not include model weights or the phone-camera signalling service.

## License

cpTimer's original source is licensed under [AGPL-3.0-only](LICENSE). Third-party code and assets retain their own terms; see [Third-party notices](THIRD_PARTY_NOTICES.md). The app's info button opens the generated notice page.

cpTimer is an independent project. Its csTimer backup importer supports the csTimer format, and the interface was inspired by csTimer.

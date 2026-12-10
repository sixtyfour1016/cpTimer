# Third-party notices

Original cpTimer source uses AGPL-3.0-only. The licenses of separately sourced software and assets are unchanged.

The exact installed versions are recorded in [package-lock.json](package-lock.json). The production build generates **third-party-notices.html** and copies the license texts and notices into **licenses/**. The info button opens the notice page. Copyright notices and component credits are preserved. The component texts included in this source distribution are in [release-licenses](release-licenses/).

- [cubing.js v0.66.1](https://github.com/cubing/cubing.js/tree/v0.66.1): MPL-2.0 option for upstream original code; vendored components retain their individual licenses. The exact upstream plus [the patch script](scripts/replace-cubing-4x4-helper.mjs) and [adapter](scripts/compat/4x4-combinatorics.cjs) reproduce the modified 4×4 worker. The author's separately MIT-licensed 4×4 solver is retained. Unused Redi Cube, Kilominx and Master Tetraminx solver modules are excluded from the browser bundle.
- [Mediabunny v1.66.5](https://github.com/Vanilagy/mediabunny/tree/v1.66.5): MPL-2.0. Video export does not send footage to a server.
- [Three.js](https://github.com/mrdoob/three.js), React, QRCode and Workbox are among the MIT dependencies. Dexie carries Apache-2.0 and its NOTICE. Packaged fonts retain their original OFL-1.1 terms.
- cpTimer was inspired by [csTimer](https://github.com/cs0x7f/cstimer) and reads its backup format. The release does not include csTimer's copied palette presets or the csTimer-derived 4×4 combinatorics helper previously present in the installed cubing.js package.

The standalone reconstructor and independently obtained models have separate licenses. This source distribution includes no model weights, third-party solve footage, or benchmark corpus.

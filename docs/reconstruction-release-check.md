# Browser reconstruction release check

Run this test on the exact static artifact before publishing staging or production:

```sh
npm ci
npm run build
CPTIMER_RECON_FIXTURE=/path/to/fixture.json \
CPTIMER_RECON_MODELS=/path/to/checkpoints \
npm run test:reconstruction-release
```

Install Playwright Chromium on the GPU test runner. Set
`CPTIMER_PLAYWRIGHT_MODULE` or `CPTIMER_CHROMIUM` to use an existing
installation. Missing test inputs, a missing WebGPU adapter, unexpected
network requests, mismatched state transitions, or missing replay data
are failures, not skips.

Fixture JSON fields: `clip` (path relative to the JSON), `sha256`,
`scramble`, `markers` (cpTimer video markers in ms), `cuberPov`
(calibrated orientation quaternion), `inspection_moves`, and
`move_sequence` (arrays of standard cubing moves). Use an independently
reconstructed filmed solve. Keep fixture footage and checkpoints out
of the deployed directory.

Cloudflare's current deploy freeze is not this check. Restore automatic
publishing only once its release workflow requires this check on the
artifact it ships. Unit tests or a solved end state alone do not count.

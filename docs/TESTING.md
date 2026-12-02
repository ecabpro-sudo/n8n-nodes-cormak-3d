# Testing report

December 3, 2026 · Node.js 24.18.0 · n8n 2.50.6 · n8n node CLI 1.4.1

| Check | Result |
| --- | --- |
| Clean dependency install | `npm ci` succeeded with the lockfile |
| Formatting, TypeScript, n8n lint | Passed, including strict checks for community nodes |
| Official n8n package scanner | Version 1.5.0 passed the local source and compiled-package checks. Registry provenance and attested source require a release. |
| Automated node tests | 21 passed with mocked API responses. Covered credential scope and errors, text and photo payloads, rate limits, replay, polling deadlines, cancellation, binary input, binary GLB, and signed URL refresh. |
| npm tarball | Compiled package installed successfully in isolated self-hosted n8n |
| Template imports | All five unmodified JSON files imported into a local n8n instance and opened in the editor |
| Template execution | All five passed in n8n with external services stubbed. Covered valid and rejected product inputs, approved Telegram chat, failed asset generation, disabled WooCommerce metadata writes, and a batch with success, failure, and timeout. |
| Live public Cormak API | Verified the model catalog and all three quality quotes. Account requests without a key and with a synthetic invalid key returned 401. The installed node executed List Models and Quote Generation inside n8n and mapped the invalid key to a sanitized error. |
| Successful live authentication and paid generation | Pending a valid Cormak test key with AI consent and credits. No paid jobs were submitted. |
| Live downstream integrations | Pending test resources and credentials for Google Sheets, Airtable, WooCommerce, S3, Drive, and Telegram. |

The [operations screenshot](assets/n8n-operations.png) and the five template canvas screenshots show the imported package in n8n. Credential warnings on the canvases reflect their clean import state.

## Reproduce

```sh
npm ci
npm run typecheck
npm run lint
npm run format:check
npm test
npm pack --dry-run
npx --yes @n8n/scan-community-package@1.5.0 .
node scripts/verify-workflows.mjs /absolute/path/to/n8n
npm run smoke:live
```

The workflow script imports variants into a new temporary n8n profile. It stubs external calls and runs the real branches, expressions, wait loop, and report logic. Point it at a local n8n CLI installation that can start its JavaScript task runner.

To test a real Cormak account, make `CORMAK_TEST_API_KEY` available to the smoke process through a secure environment. Running `npm run smoke:live` with the key checks the account for free. The following flags explicitly start one Basic job each, check replay with the same UUID, poll, and download the GLB. The maximum before discounts is 25 AI credits per mode.

```sh
npm run smoke:live -- --generate-text
npm run smoke:live -- --generate-image=/absolute/path/to/test-image.png
```

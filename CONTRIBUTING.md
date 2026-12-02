# Contributing

Use Node.js 24 and npm. Run `npm ci`, then `npm run dev` to load the node into a local n8n development instance. Check changes with `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test`.

Use `node scripts/build-workflows.mjs && npm run format` after editing the template generator. Import the resulting JSON into a fresh n8n workflow and confirm the setup notes, expressions, and branches. Use dummy accounts and public or synthetic fixtures. Keep signed links and credentials out of exports, screenshots, and issues.

The MIT license covers this client and its examples. Usage of the hosted API is subject to Cormak's service terms. See [Cormak terms](https://cormak.app/terms).

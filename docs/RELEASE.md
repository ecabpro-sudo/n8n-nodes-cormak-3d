# npm and n8n submission

This repository is prepared for a standalone public GitHub repository and publication from GitHub Actions. The proposed destination is `ecabpro-sudo/n8n-nodes-cormak-3d`, under the same account as the Cormak VS Code integration. Confirm ownership and make the destination in `package.json` match the actual public repository before publishing. The package name returned 404 from the public npm registry on December 3, 2026. Check again at release time.

## npm publication

1. Put this project at the root of the chosen public repository. Set its website to the Cormak 3D generator page. Suggested description: “Generate GLB 3D models from text or product images in n8n.” Suggested topics: `n8n-community-node`, `text-to-3d`, `image-to-3d`, `glb`, and `workflow-automation`.
2. On Node.js 24, run `npm ci`, `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm test`. Run `npm pack --dry-run` and install the local tarball in a fresh self-hosted n8n. Configure a test key and run one Basic job per input mode before going public.
3. Check the npm publisher account and package name. Under the release environment `npm-release`, prefer trusted publishing linked to the exact public repo and `publish.yml`. If this is the first release and the package has no settings page yet, use a narrowly scoped, short-lived granular `NPM_TOKEN` secret for the protected workflow, then configure OIDC and remove the token. Keep the resulting attestation enabled. [n8n publishing guide](https://docs.n8n.io/connect/create-nodes/deploy-your-node/submit-community-nodes.md) · [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) · [npm provenance](https://docs.npmjs.com/generating-provenance-statements/)
4. Once release is authorized, create the Git tag matching `package.json`, such as `v1.0.0`. Run **Publish to npm** from the Actions tab and select that tag as the release input. The workflow verifies the tag, repository, lint, tests, and tarball content, then publishes with provenance.
5. Check the released npm version, the public source link, and the provenance badge. Test installing from the registry on a fresh instance.

## Verified Community Node checklist

- [x] Package derives from the official programmatic scaffold and uses TypeScript, strict n8n lint, and the official package keyword.
- [x] English node labels, operation descriptions and help, secure credentials, README, light and dark icons, and n8n codex search terms.
- [x] One service, zero npm runtime dependencies, and no filesystem or environment-variable access in the node runtime. n8n provides the binary, credential, and HTTP services.
- [x] Local package builds and loads in n8n. Confirmed public catalog and quote operations in n8n and mocked coverage for the full node.
- [x] `@n8n/scan-community-package@1.5.0` passes the local checks on the TypeScript source and published JavaScript file set.
- [ ] Run a successful authenticated credit check, Text to 3D, and Image to 3D using an approved test key. Download and verify both produced GLBs.
- [ ] Release from public GitHub Actions with npm provenance. Run `npx --yes @n8n/scan-community-package@1.5.0 n8n-nodes-cormak-3d@1.0.0` against the published version to include attestation and source checks.
- [ ] Submit the package at **Community nodes** in the Creator Portal. Wait for review before referring to it as verified or available on n8n Cloud. [n8n verification guidelines](https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines.md) · [UX guidelines](https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines.md) · [Creator Portal](https://creators.n8n.io/nodes)

## Creator Hub workflow checklist

- [x] Five original use cases, with descriptive nodes, example inputs, setup instructions, and test-resource placeholders.
- [x] Each canvas has a yellow overview covering setup and behavior, plus short neutral section notes.
- [x] All five JSON files import locally and omit credential bindings, private resources, and workflow activation.
- [x] Export-independent canvas screenshots for the submission images are in [docs/assets](assets).
- [ ] Test each fresh import with the documented credentials and live trigger and destination resources. Include a failure or timeout and check downstream delivery.
- [ ] Once the package is available, confirm Creator Hub accepts the dependency and users can install it. Submit each JSON and its canvas image with an approved creator account. Review the generated description and clearly identify the paid Cormak plan and the per-generation credit charge. [Creator Hub](https://creators.n8n.io/) · [Creator guide](https://n8n.notion.site/n8n-Creator-hub-7bd2cbe0fce0449198ecb23ff4a2f76f?pvs=4) · [Sticky notes guidance](https://n8n.notion.site/Add-sticky-notes-to-templates-2aa5b6e0c94f8058b0aefddd02655887)

## Discovery and distribution research

The direct Meshy community package serves users with a Meshy account. Easyrender's published readme describes a product-photo preview and a separate user-initiated 3D build. MuAPI's repository has a wider media catalog and published Tripo and Meshy workflow examples. Cormak's package focuses on hosted Text to 3D and Image to 3D, observable credits, and a GLB binary output ready to pass into existing n8n storage and delivery nodes. [Meshy package](https://www.npmjs.com/package/n8n-nodes-meshy) · [Easyrender package](https://www.npmjs.com/package/n8n-nodes-easyrender?activeTab=readme) · [MuAPI workflow source](https://github.com/SamurAIGPT/n8n-nodes-muapi/blob/main/workflows/_generate_workflows.py)

Use the same product and operation names across npm, GitHub, and the Creator Portal. Prioritize the product-photo and WooCommerce templates for merchants, and the Airtable and Telegram examples for creators. After review, link to the published package, verified node and approved workflow URLs from the Cormak feature page and API guide. The workflow notes and README attribute Cormak without adding advertising to node results.

The MIT license allows adoption, redistribution, and workflow extensions. Cormak's API access, account plans, and credit use are governed by its service terms. [Cormak terms](https://cormak.app/terms)

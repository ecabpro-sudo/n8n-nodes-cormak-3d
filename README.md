# Cormak AI 3D Generator for n8n

Turn a product photo or written brief into a GLB model and send it to your store, project folder, asset library, or Telegram chat. **Cormak AI 3D Generator** connects n8n to the Cormak 3D Model Generation API and runs Meshy 7.1 from your workflow.

![The Cormak AI 3D Generator operation menu in n8n](docs/assets/n8n-operations.png)

## Install and connect Cormak

The package was tested with self-hosted n8n 2.50.6 on Node.js 24. To install the local release, add the supplied npm tarball to your community nodes directory and restart n8n.

```sh
mkdir -p ~/.n8n/nodes
cd ~/.n8n/nodes
npm install /absolute/path/to/n8n-nodes-cormak-3d-1.0.0.tgz
```

After public release, self-hosted users can install `n8n-nodes-cormak-3d` from **Settings → Community nodes** when community packages are enabled. n8n Cloud installation depends on n8n verification. [n8n community node installation](https://docs.n8n.io/integrations/community-nodes/installation/)

1. Create or open a [Cormak account](https://cormak.app). The REST API requires Pro, Business, or Elite.
2. Accept the AI processing terms in Cormak Settings and create a key in the [API dashboard](https://app.cormak.app/api). Start with a low daily job limit.
3. Add **Cormak AI 3D Generator** to a workflow and select **Create new credential**. Enter the key in the **Cormak API** credential and save. Use **Get Credit Balance** to confirm the connection and available AI credits.
4. Try **Text to 3D** with “A white ceramic mug with a round handle and a matte glaze.” Choose **Basic**, then connect **Wait for Generation** and **Download Model**. A successful download adds the GLB in the binary field `data`.

## Operations

| Operation | Result |
| --- | --- |
| Text to 3D | Start a model from a 10 to 600 character prompt |
| Image to 3D | Start a model from one to four PNG, JPEG, or WebP files. An optional texture note can guide the result. |
| Get Generation | Read status, progress, credits, timestamps, and private asset URLs when available |
| Wait for Generation | Poll until terminal status or timeout. The output preserves the generation ID so the workflow can resume later. |
| Download Model | Fetch a fresh signed link and return a validated GLB in an n8n binary field |
| List Models | Get the public 3D model catalog, including supported inputs, output format, and quality presets |
| Quote Generation | Get the current maximum AI credits for the chosen quality |
| Get Credit Balance | Read AI credits, plan, consent state, and per-key job limits |

For **Image to 3D**, pass binary field names such as `data` or `front, side`. To use an image URL, put an n8n **HTTP Request** before the Cormak node, choose response format **File**, and set the output field to `data`. For uploads, use the binary fields from a Form Trigger, Webhook, or cloud storage download. Use HTTPS image origins you control.

Meshy 7.1 returns GLB. Basic uses a 2K texture and quotes 25 AI credits, Medium uses 4K with PBR and quotes 35, and High uses 8K with PBR and quotes 50. Quotes are maximums before applicable account discounts. Set **Maximum AI Credits** to cap the quote and use **Quote Generation** to check current prices before raising it. [Public Cormak API reference](https://cormak.app/api/docs)

## Handle long-running jobs

Start operations return a `generation_id` immediately. Store it alongside your product or asset record. Use **Wait for Generation** for a bounded poll, or use n8n's built-in **Wait** and **Get Generation** for a workflow that should pause and resume through the n8n database. Route `status === 'completed' && !$json.timed_out` to **Download Model**. A timeout leaves the hosted job running, and a later execution can look it up by its original ID.

For retries across executions, store a UUID per asset revision and set it as **Request ID** before the first call. Retries of the same input and ID can recover an existing job. Change the ID when you intentionally want a new generation. Use a separate limited Cormak credential for each automation.

## Workflow templates

| Import a workflow | What it does |
| --- | --- |
| [Product photos to GLB](workflows/01-google-sheets-product-to-3d.json) | Reads a new Google Sheets row, generates a model, saves it to S3, and delivers it through Telegram |
| [Telegram Text to 3D bot](workflows/02-telegram-text-to-3d-bot.json) | Turns prompts from an approved private chat into a GLB |
| [Airtable game assets](workflows/03-airtable-game-assets.json) | Turns new project records into game assets in a Google Drive project folder |
| [WooCommerce 3D catalog](workflows/04-woocommerce-3d-catalog.json) | Builds a GLB for new products and can write the CDN URL to configured viewer metadata |
| [Batch 3D generation](workflows/05-google-sheets-batch-3d.json) | Processes Sheets rows with a credit budget, capped job concurrency, S3 output, and a per-row report |

Each JSON opens as a draft without credentials. Follow the [template setup guide](docs/WORKFLOWS.md) before activation.

[API integration](docs/API.md) · [Test report](docs/TESTING.md) · [Release and submission](docs/RELEASE.md) · [Contributing](CONTRIBUTING.md)

Powered by Cormak. [Cormak AI 3D Generator](https://cormak.app/features/ai-3d-generator)

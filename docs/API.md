# Cormak REST API integration

Base URL `https://api.cormak.app/v1`. The Cormak API credential sends `Authorization: Bearer <api key>` for account and job operations. Cormak keys start with `ck_live_` and require Pro, Business, or Elite. [Public REST API documentation](https://cormak.app/api/docs)

| Node operation | Method and path | Contract |
| --- | --- | --- |
| List Models | `GET /models` | Public. Reads `models_3d` and returns it as `models`. |
| Quote Generation | `POST /quote` | Public. Sends `kind: "3d"` and `quality`. |
| Get Credit Balance | `GET /account` | Reads `ai_credits`, `plan`, `ai_consent_required`, and daily usage from `key`. |
| Text to 3D | `POST /3d` | Sends `model: "meshy-7.1"`, `input_mode: "prompt"`, `prompt`, `quality`, `expected_max_credits`, and `request_id`. |
| Image to 3D | `POST /3d` | Sends the same options with `input_mode: "photo"`, an array of `images`, and an optional texture `prompt`. Each image is `{ mime_type, data }`. |
| Get Generation, Wait for Generation | `GET /jobs/{id}` | Uses the job ID Cormak returned at start. |
| Download Model | `GET /jobs/{id}`, then `GET output.url` | Gets a fresh private link, then downloads and checks the GLB. The asset call carries no Cormak credential. |

The node accepts PNG, JPEG, and WebP based on the file bytes. Each reference is limited to 2,250,000 bytes (3,000,000 base64 characters). Up to four images can use a combined 10,000,000 base64 characters. If your images are hosted or uploaded, have an upstream n8n node output the files as binary. The fixed model is Meshy 7.1. The API exposes texture presets as quality and the result format as GLB.

## Job lifecycle and outputs

- A new request returns 202. An idempotent replay returns 200 when the request ID and generation inputs match. The node returns the server's task ID as `generation_id`, as well as `request_id`.
- `api_status` preserves the server value. The node maps `running` to `processing` and `complete` to `completed`. `failed` and `unknown` remain distinct terminal outcomes. Cormak groups queueing and active generation under `running`.
- `credits_quoted` holds the maximum. `credits` reports the charge when the job completes. The response also returns timestamps, progress when available, and a public error code with a refund flag when returned by the server.
- A completed generation may return a signed `download_url`, `thumbnail_url`, `expires_in`, and `formats: ["glb"]`. The private URLs expire after an hour. Call **Get Generation** to refresh a link, or **Download Model** to persist the GLB. A replay can report completion before the workflow has fetched these URLs.
- The download accepts a service-issued signed URL, disallows redirects, verifies the GLB v2 header and declared length, and uses the n8n binary helper. It caps the buffered HTTP response at 100 MB. Downstream nodes receive GLB binary with its safe filename and MIME type `model/gltf-binary`.

## Rate limits and recovery

Cormak's limits are 120 requests and 20 start calls per minute per key, plus the key's configurable 24-hour job limit. Public model and quote requests are subject to IP-based limits. A dedicated key makes it easier to track usage and tune limits. [Public REST API documentation](https://cormak.app/api/docs)

The node retries connection failures, transient server errors, and rate limits with exponential backoff, jitter, and the server's `Retry-After`. Start retries reuse the same request UUID. Daily-limit exhaustion, a rejected price cap, and insufficient credits require action before another attempt. After an ambiguous start error, retry the same inputs with the request ID in the error or look up the previous receipt in Cormak.

Status requests have a 20-second attempt limit. **Wait for Generation** defaults to one status poll every 15 seconds for up to 15 minutes. Limits are configurable from 10 to 300 seconds between polls and 10 to 1,800 seconds per job. Backoff can lengthen the interval. A timeout returns `timed_out: true`, the generation ID, and the most recent result when available. Stop Workflow interrupts the local poll or request. The published API has no cancellation operation, so a queued or active Cormak job can still complete.

To pause an n8n execution between polls, use **Wait** (at least 65 seconds for database offloading), then **Get Generation**. Keep a deadline in the workflow and stop at a terminal status or when the deadline passes. Cormak supports job webhooks as an alternative for external consumers. Verify event signatures following the API reference and fetch current details using the generation ID. [n8n Wait node](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.wait/)

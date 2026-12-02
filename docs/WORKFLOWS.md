# Workflow setup

Import a JSON file into a fresh n8n workflow. Assign your own Cormak API credential to every Cormak step and connect the listed services. Use test resources and send destinations first. The templates are inactive on import. Each Basic 3D start caps the quoted price at 25 AI credits. Review the API key's 24-hour job limit before enabling a trigger.

## 1. Product photo to GLB from Google Sheets

[Download the product workflow](../workflows/01-google-sheets-product-to-3d.json)

1. Select your spreadsheet and sheet on **New Product Row**. Add columns `product_name`, `image_url`, and `request_id`. Example row: `White mug`, `https://assets.example.com/mug.png`, `9cc1947c-4513-46e6-8cb3-63e510ca4397`. Replace the example URL with a reachable image you own.
2. In **Check Image Host and Request ID**, replace `https://assets.example.com/` with your approved HTTPS image origin. The fetch uses File response mode and disables redirects. If your CDN redirects, use its final asset URL.
3. Set **Store Product GLB in S3** to your bucket and apply S3 credentials to the write and read steps. Set the chat ID for each Telegram node.
4. Add a new row. The workflow writes `products/<generation_id>.glb` and sends the saved file. If Telegram rejects the upload, the fallback message includes the S3 object reference. Use a fresh UUID for each intentional revision.

## 2. Text to 3D bot on Telegram

[Download the Telegram workflow](../workflows/02-telegram-text-to-3d-bot.json)

1. Set your bot credential on each Telegram node. Replace the approved private chat ID on both the trigger and **Allow Only the Approved Chat**. Each accepted message can spend credits.
2. If you deploy multiple bots against the same Cormak account, change the constant UUID prefix in **Start Telegram Text to 3D** for each bot and keep it stable. The last component encodes the Telegram update ID so a redelivery reuses the same request.
3. Send “A small sci-fi supply crate with low-poly panels and orange latches.” Expect a GLB document. If the bot cannot send the file, it sends a private Cormak download link to the same approved chat. Treat the link as private until it expires. To recover a timed-out job, use the ID in the reply.

## 3. Generate game assets from Airtable

[Download the game workflow](../workflows/03-airtable-game-assets.json)

1. Select an Airtable base and table. Add `Created` (Created Time), `Prompt` (long text), and `Request ID` (text). Connect an Airtable token with read access.
2. Select your Google Drive account, drive, and project folder. Set the developer's chat on each Telegram node.
3. Add a record with a unique UUID and a description such as “A chipped stone archway with moss around the base.” Expect a file named `asset-<generation_id>.glb` and a Drive link in the developer's chat. Drive permissions control who can open it.

## 4. WooCommerce 3D product catalog

[Download the WooCommerce workflow](../workflows/04-woocommerce-3d-catalog.json)

1. Connect the WooCommerce trigger and product reader. Replace the approved media origin in **Check Approved Product Image**. Use a different fixed request UUID prefix for each store connected to the same Cormak account.
2. Set the S3 bucket and Telegram destinations. Add a product with a primary supported image. Expect a GLB under `catalog/<generation_id>.glb` and a manager notification.
3. If your storefront has a GLB viewer, set its exact metadata key and replace `https://models.example.com` with the base URL of a CDN that serves the S3 files. Update the boolean expression in **Enable Viewer Metadata Update** and configure the WooCommerce update credential. Test viewer rendering and URL permissions on a test product. WooCommerce needs a compatible extension or theme to display GLB.

## 5. Batch Text to 3D from Google Sheets

[Download the batch workflow](../workflows/05-google-sheets-batch-3d.json)

1. Select the sheet and add `asset_name`, `prompt`, and `request_id` columns. Supply one unique UUID per row. Example prompt: “Low-poly oak chair with a round seat.”
2. Configure the S3 bucket and Telegram report destination. The workflow starts up to five rows per trigger, at most 125 quoted credits at Basic quality. An oversized trigger run stops before spending. Replay the saved trigger input in smaller groups with the same row UUIDs.
3. **Process Up to Two Rows at a Time** starts up to two independent jobs, and **Wait for Cormak Generation** polls both concurrently. To tune concurrency, adjust the Loop Over Items batch size and **Concurrent Polls** together from 1 to 5. At the default settings, the workflow waits at least 20 seconds before the next group. Use the key's daily limit to bound cost across overlapping executions.
4. Assets are stored under `batch/<generation_id>.glb`. The final report includes each row's uploaded, failed, or timed-out status and confirmed credits, with an aggregate summary sent to Telegram. For timed-out rows, check the original generation ID before resubmitting.

## Testing an import

Use a separate test account or scoped credentials, one synthetic product, a private destination, and a single Basic request. Confirm the new job ID, final status, stored GLB, and notification. Use the same request ID with unchanged inputs to test replay. Save the generation ID before stopping the workflow so you can resume downstream steps.

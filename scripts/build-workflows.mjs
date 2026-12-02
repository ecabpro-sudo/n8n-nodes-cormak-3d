import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const credentials = '[Set up a Cormak API key](https://app.cormak.app/api)';
const docs = '[API docs](https://cormak.app/api/docs)';
const nodeType = 'n8n-nodes-cormak-3d.cormak3D';
const expr = (source) => '={{ ' + source + ' }}';
const field = (name, key) => expr("$('" + name + "').item.json." + key);
const rlc = (value, mode = 'id') => ({ __rl: true, value, mode });
const uuidCheck = '/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i';
const validPrompt = (input) =>
	'typeof ' +
	input +
	" === 'string' && " +
	input +
	'.trim().length >= 10 && ' +
	input +
	'.trim().length <= 600';
const poll = { pollTimes: { item: [{ mode: 'everyMinute' }] } };

function workflow(slug, name, how, setup) {
	const nodes = [];
	const connections = {};
	const add = (name, type, typeVersion, column, row, parameters, extra = {}) => {
		const hash = createHash('sha256')
			.update(slug + '/' + name)
			.digest('hex');
		const id =
			hash.slice(0, 8) +
			'-' +
			hash.slice(8, 12) +
			'-4' +
			hash.slice(13, 16) +
			'-8' +
			hash.slice(17, 20) +
			'-' +
			hash.slice(20, 32);
		nodes.push({
			id,
			name,
			type: type === nodeType ? type : 'n8n-nodes-base.' + type,
			typeVersion,
			position: [column * 270, row * 210],
			parameters,
			...extra,
		});
		return name;
	};
	const link = (from, to, output = 0) => {
		const main = (connections[from] ??= { main: [] }).main;
		while (main.length <= output) main.push([]);
		main[output].push({ node: to, type: 'main', index: 0 });
	};
	const chain = (...sequence) =>
		sequence.slice(1).forEach((target, index) => link(sequence[index], target));
	const note = (name, column, row, content, width = 530, color = 7, height = 164) =>
		add(name, 'stickyNote', 1, column, row, { content, width, height, color });
	note(
		'Setup and API access',
		-3.15,
		-1.48,
		'### How it works\n' +
			how +
			' Cormak generates a GLB asynchronously. If a job times out, save the generation ID and use Get Generation to check it later.\n\n' +
			'### Setup\nInstall **Cormak AI 3D Generator** and ' +
			credentials +
			'. Assign it to each Cormak step. Your Cormak account needs Pro, Business, or Elite and available AI credits. ' +
			setup.join(' ') +
			' Try one synthetic input before activating the workflow. Basic has a maximum quote of 25 AI credits per model. ' +
			docs +
			' · Powered by Cormak.',
		750,
		1,
		382,
	);
	const section = (name, first, last, body) =>
		note(name, first - 0.28, -0.86, '## ' + name + '\n' + body, (last - first) * 270 + 220, 7, 143);
	return { slug, name, nodes, connections, add, link, chain, note, section };
}

function sheets(w, name) {
	return w.add(name, 'googleSheetsTrigger', 1, 0, 0, {
		...poll,
		authentication: 'triggerOAuth2',
		documentId: rlc('REPLACE_WITH_SPREADSHEET_ID'),
		sheetName: rlc('0'),
		event: 'rowAdded',
		options: {},
	});
}

function condition(w, name, column, row, check) {
	return w.add(name, 'if', 2.3, column, row, {
		conditions: {
			options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 3 },
			conditions: [
				{
					leftValue: expr(check),
					rightValue: '',
					operator: { type: 'boolean', operation: 'true', singleValue: true },
				},
			],
			combinator: 'and',
		},
		options: {},
	});
}

function photo(w, name, column, url) {
	return w.add(name, 'httpRequest', 4.4, column, 0, {
		url,
		options: {
			timeout: 20000,
			redirect: { redirect: { followRedirects: false } },
			response: { response: { responseFormat: 'file', outputPropertyName: 'data' } },
		},
	});
}

function telegram(w, name, column, row, chatId, text, extra = {}) {
	return w.add(
		name,
		'telegram',
		1.2,
		column,
		row,
		{
			resource: 'message',
			chatId,
			...(text
				? { operation: 'sendMessage', text, additionalFields: { appendAttribution: false } }
				: {
						operation: 'sendDocument',
						binaryData: true,
						binaryPropertyName: 'data',
						additionalFields: {},
					}),
		},
		extra,
	);
}

function start(w, name, column, photoMode, requestId, prompt, extra = {}) {
	return w.add(
		name,
		nodeType,
		1,
		column,
		0,
		{
			operation: photoMode ? 'imageTo3d' : 'textTo3d',
			quality: 'basic',
			...(photoMode ? { binaryProperties: 'data' } : { prompt }),
			options: { requestId, maxCredits: 25 },
		},
		extra,
	);
}

function wait(w, column, extra = {}, concurrent = 1) {
	return w.add(
		'Wait for Cormak Generation',
		nodeType,
		1,
		column,
		0,
		{
			operation: 'waitForGeneration',
			generationId: expr("$json.generation_id ?? ''"),
			pollInterval: 15,
			maxWait: 900,
			pollConcurrency: concurrent,
		},
		extra,
	);
}

function download(w, column, extra = {}) {
	return w.add(
		'Download GLB',
		nodeType,
		1,
		column,
		0,
		{
			operation: 'downloadModel',
			generationId: expr(
				"$json.status === 'completed' && !$json.timed_out ? $json.generation_id : ''",
			),
			outputProperty: 'data',
		},
		extra,
	);
}

function upload(w, name, column, key, extra = {}) {
	return w.add(
		name,
		'awsS3',
		2,
		column,
		0,
		{
			resource: 'file',
			operation: 'upload',
			bucketName: 'REPLACE_WITH_S3_BUCKET',
			fileName: key,
			binaryData: true,
			binaryPropertyName: 'data',
			additionalFields: {},
		},
		extra,
	);
}

const statusMessage = expr(
	"'Cormak generation ' + ($json.generation_id ?? 'unavailable') + ': ' + " +
		"($json.timed_out ? 'timed out; check the same ID later' : ($json.status ?? 'error')) + '. ' + ($json.error?.message ?? (typeof $json.error === 'string' ? $json.error : ''))",
);
const continueItem = { onError: 'continueRegularOutput' };

const product = workflow(
	'01-google-sheets-product-to-3d',
	'Turn new Google Sheets products into GLB models',
	'When a new product row arrives, the workflow validates its image URL and request ID. It turns the image into a 3D model, stores the GLB in S3, and delivers it to a Telegram chat.',
	[
		'Connect Sheets, S3, and Telegram. Select your sheet and replace the bucket and chat ID. Set the approved image host.',
	],
);
product.note(
	'Sample product row',
	0,
	1,
	'## Product sheet columns\n`product_name`: White mug\n`image_url`: https://assets.example.com/mug.png\n`request_id`: 9cc1947c-4513-46e6-8cb3-63e510ca4397\nUse a new UUID for each product or image revision.',
);
const productTrigger = sheets(product, 'New Product Row');
const productGate = condition(
	product,
	'Check Image Host and Request ID',
	1,
	0,
	"$json.image_url?.startsWith('https://assets.example.com/') === true && " +
		uuidCheck +
		".test($json.request_id ?? '')",
);
const productFetch = photo(product, 'Fetch Product Image as Binary', 2, expr('$json.image_url'));
const productStart = start(
	product,
	'Start Product Image to 3D',
	3,
	true,
	field(productTrigger, 'request_id'),
);
const productWait = wait(product, 4);
const productReady = condition(
	product,
	'Check GLB Readiness',
	5,
	0,
	"$json.status === 'completed' && !$json.timed_out",
);
const productDownload = download(product, 6);
const productKey = expr("'products/' + $('Download GLB').item.json.generation_id + '.glb'");
const productUpload = upload(product, 'Store Product GLB in S3', 7, productKey);
const reread = product.add('Read Stored GLB', 'awsS3', 2, 8, 0, {
	resource: 'file',
	operation: 'download',
	bucketName: expr("$('Store Product GLB in S3').params.bucketName"),
	fileKey: productKey,
	binaryPropertyName: 'data',
});
const productDeliver = telegram(
	product,
	'Send Stored GLB to Telegram',
	9,
	0,
	'REPLACE_WITH_CHAT_ID',
	null,
	{ onError: 'continueErrorOutput' },
);
product.chain(
	productTrigger,
	productGate,
	productFetch,
	productStart,
	productWait,
	productReady,
	productDownload,
	productUpload,
	reread,
	productDeliver,
);
product.link(
	productGate,
	telegram(
		product,
		'Report Invalid Product Row',
		2,
		2,
		'REPLACE_WITH_CHAT_ID',
		'Product skipped. Check the request ID and approved image URL.',
	),
	1,
);
product.link(
	productReady,
	telegram(
		product,
		'Report Product Generation Status',
		6,
		2,
		'REPLACE_WITH_CHAT_ID',
		statusMessage,
	),
	1,
);
product.link(
	productDeliver,
	telegram(
		product,
		'Send S3 Object Key',
		10,
		1,
		'REPLACE_WITH_CHAT_ID',
		expr(
			"'Product GLB stored at s3://' + $('Store Product GLB in S3').params.bucketName + '/products/' + $('Download GLB').item.json.generation_id + '.glb'",
		),
	),
	1,
);

const bot = workflow(
	'02-telegram-text-to-3d-bot',
	'Generate GLB models from Telegram prompts',
	'A Telegram message triggers a 3D generation if it is a valid prompt from the approved private chat. The same chat receives the generated GLB or a private link if Telegram rejects the file.',
	[
		'Connect Telegram. Replace the allowed chat ID in the trigger and gate before activation. Use a private test chat.',
	],
);
bot.note(
	'Sample bot prompt',
	0,
	1,
	'## Send this to your bot\n“A small sci-fi supply crate with low-poly panels and orange latches”\nEach accepted message can spend up to 25 AI credits. The reply contains the GLB or a private link that expires.',
);
const botTrigger = bot.add('Receive Telegram Prompt', 'telegramTrigger', 1.5, 0, 0, {
	updates: ['message'],
	additionalFields: { chatIds: 'REPLACE_WITH_APPROVED_PRIVATE_CHAT_ID' },
});
const botGate = condition(
	bot,
	'Allow Only the Approved Chat',
	1,
	0,
	"String($json.message?.chat?.id ?? '') === 'REPLACE_WITH_APPROVED_PRIVATE_CHAT_ID' && $json.message?.chat?.type === 'private' && Number.isSafeInteger($json.update_id) && $json.update_id >= 0 && $json.update_id <= 281474976710655",
);
const botPrompt = condition(
	bot,
	'Validate Prompt Length',
	2,
	0,
	validPrompt('$json.message?.text'),
);
const botStart = start(
	bot,
	'Start Telegram Text to 3D',
	3,
	false,
	expr("'86411d22-e49c-4ce7-8b12-' + $json.update_id.toString(16).padStart(12, '0')"),
	expr('$json.message.text'),
);
const botWait = wait(bot, 4);
const botReady = condition(
	bot,
	'Check Telegram GLB Readiness',
	5,
	0,
	"$json.status === 'completed' && !$json.timed_out",
);
const botDownload = download(bot, 6);
const botChat = field(botTrigger, 'message.chat.id');
const botSend = telegram(bot, 'Send GLB to the Approved Chat', 7, 0, botChat, null, {
	onError: 'continueErrorOutput',
});
bot.chain(botTrigger, botGate, botPrompt, botStart, botWait, botReady, botDownload, botSend);
bot.link(
	botPrompt,
	telegram(
		bot,
		'Ask for a Longer Prompt',
		3,
		2,
		botChat,
		'Send a text description between 10 and 600 characters.',
	),
	1,
);
bot.link(botReady, telegram(bot, 'Report Bot Generation Status', 6, 2, botChat, statusMessage), 1);
bot.link(
	botSend,
	telegram(
		bot,
		'Send Private GLB Link',
		8,
		1,
		botChat,
		expr(
			"'Your private Cormak GLB link (expires within one hour): ' + $('Download GLB').item.json.download_url",
		),
	),
	1,
);

const game = workflow(
	'03-airtable-game-assets',
	'Generate game assets from new Airtable records',
	'When an Airtable record describes a new game prop, this workflow generates a model and writes it to a Google Drive project folder. The developer gets a link to the asset in Telegram.',
	[
		'Connect Airtable, Drive, and Telegram. Select the asset table, project folder, and developer chat. Enable polling after setup.',
	],
);
game.note(
	'Sample Airtable record',
	0,
	1,
	'## Asset table\n`Created` (Created Time), `Prompt` (long text), and `Request ID` (text).\nTry “A chipped stone archway with moss around the base.” Use a stable UUID per asset revision.',
);
const gameTrigger = game.add('New Game Asset Record', 'airtableTrigger', 1, 0, 0, {
	...poll,
	authentication: 'airtableTokenApi',
	baseId: rlc('appREPLACEWITHBASE'),
	tableId: rlc('tblREPLACEWITHTABLE'),
	triggerField: 'Created',
	downloadAttachments: false,
	additionalFields: {},
});
const gameGate = condition(
	game,
	'Validate Asset Record',
	1,
	0,
	validPrompt('$json.fields?.Prompt') +
		' && ' +
		uuidCheck +
		".test($json.fields?.['Request ID'] ?? '')",
);
const gameStart = start(
	game,
	'Start Game Asset Text to 3D',
	2,
	false,
	expr("$json.fields['Request ID']"),
	expr('$json.fields.Prompt'),
);
const gameWait = wait(game, 3);
const gameReady = condition(
	game,
	'Check Game Model Readiness',
	4,
	0,
	"$json.status === 'completed' && !$json.timed_out",
);
const gameDownload = download(game, 5);
const gameSave = game.add('Save GLB to the Game Project', 'googleDrive', 3, 6, 0, {
	resource: 'file',
	operation: 'upload',
	inputDataFieldName: 'data',
	name: expr("'asset-' + $json.generation_id + '.glb'"),
	driveId: rlc('My Drive', 'list'),
	folderId: rlc('REPLACE_WITH_GAME_FOLDER_ID'),
	options: {},
});
game.chain(
	gameTrigger,
	gameGate,
	gameStart,
	gameWait,
	gameReady,
	gameDownload,
	gameSave,
	telegram(
		game,
		'Notify the Game Developer',
		7,
		0,
		'REPLACE_WITH_CHAT_ID',
		expr(
			"'New game asset saved to the project folder: https://drive.google.com/open?id=' + $json.id",
		),
	),
);
game.link(
	gameGate,
	telegram(
		game,
		'Report Invalid Asset Record',
		2,
		2,
		'REPLACE_WITH_CHAT_ID',
		'Asset skipped. Check its prompt and request UUID in Airtable.',
	),
	1,
);
game.link(
	gameReady,
	telegram(game, 'Report Game Generation Status', 5, 2, 'REPLACE_WITH_CHAT_ID', statusMessage),
	1,
);

const woo = workflow(
	'04-woocommerce-3d-catalog',
	'Build a WooCommerce 3D product catalog',
	'When WooCommerce creates a product, the workflow reads its first image and makes a GLB for the product catalog. It stores the file in S3 and optionally sets storefront viewer metadata before notifying the store manager.',
	[
		'Connect WooCommerce, S3, and Telegram. Replace the approved image host and store namespace. Product metadata updates are disabled by default.',
	],
);
woo.note(
	'Enable viewer metadata',
	8,
	1,
	'## Optional storefront update\nSet a viewer-supported metadata key and an HTTPS asset base URL served by your CDN. Then enable the metadata branch. WooCommerce uses extension-specific metadata to display GLB. Use a test product first.',
	650,
);
woo.note(
	'Sample WooCommerce product',
	0,
	1,
	'## Test data\nCreate a product such as “Ceramic mug” with a primary PNG, JPEG, or WebP image. Replace the approved image host with your WooCommerce media origin. Give each store its own request UUID prefix to prevent collisions.',
);
const wooTrigger = woo.add('New WooCommerce Product', 'wooCommerceTrigger', 1, 0, 0, {
	event: 'product.created',
});
const wooGet = woo.add('Read WooCommerce Product', 'wooCommerce', 1, 1, 0, {
	resource: 'product',
	operation: 'get',
	productId: expr('String($json.id)'),
});
const wooGate = condition(
	woo,
	'Check Approved Product Image',
	2,
	0,
	"$json.images?.[0]?.src?.startsWith('https://assets.example.com/') === true && Number.isSafeInteger($json.id) && $json.id > 0 && $json.id <= 281474976710655",
);
const wooFetch = photo(woo, 'Fetch WooCommerce Image as Binary', 3, expr('$json.images[0].src'));
const wooStart = start(
	woo,
	'Start WooCommerce Image to 3D',
	4,
	true,
	expr(
		"'39007238-ad47-4b11-8e69-' + $('Read WooCommerce Product').item.json.id.toString(16).padStart(12, '0')",
	),
);
const wooWait = wait(woo, 5);
const wooReady = condition(
	woo,
	'Check Catalog Model Readiness',
	6,
	0,
	"$json.status === 'completed' && !$json.timed_out",
);
const wooDownload = download(woo, 7);
const wooUpload = upload(
	woo,
	'Store Catalog GLB in S3',
	8,
	expr("'catalog/' + $json.generation_id + '.glb'"),
);
const wooUpdateGate = condition(woo, 'Enable Viewer Metadata Update', 9, 0, 'false');
const wooUpdate = woo.add('Write GLB URL to Viewer Metadata', 'wooCommerce', 1, 10, 0, {
	resource: 'product',
	operation: 'update',
	productId: expr("String($('Read WooCommerce Product').item.json.id)"),
	updateFields: {},
	imagesUi: {},
	dimensionsUi: {},
	metadataUi: {
		metadataValues: [
			{
				key: 'REPLACE_WITH_VIEWER_META_KEY',
				value: expr(
					"'https://models.example.com/catalog/' + $('Download GLB').item.json.generation_id + '.glb'",
				),
			},
		],
	},
});
const wooNotify = telegram(
	woo,
	'Notify the Store Manager',
	11,
	0,
	'REPLACE_WITH_CHAT_ID',
	expr(
		"'WooCommerce GLB saved for product ' + $('Read WooCommerce Product').item.json.id + ': catalog/' + $('Download GLB').item.json.generation_id + '.glb'",
	),
);
woo.chain(
	wooTrigger,
	wooGet,
	wooGate,
	wooFetch,
	wooStart,
	wooWait,
	wooReady,
	wooDownload,
	wooUpload,
	wooUpdateGate,
	wooUpdate,
	wooNotify,
);
woo.link(wooUpdateGate, wooNotify, 1);
woo.link(
	wooGate,
	telegram(
		woo,
		'Report Missing or Unapproved Image',
		3,
		2,
		'REPLACE_WITH_CHAT_ID',
		'Catalog model skipped. Add a primary image on the approved media host.',
	),
	1,
);
woo.link(
	wooReady,
	telegram(woo, 'Report Catalog Generation Status', 7, 2, 'REPLACE_WITH_CHAT_ID', statusMessage),
	1,
);

const batch = workflow(
	'05-google-sheets-batch-3d',
	'Batch generate 3D models from Google Sheets',
	'New rows in Google Sheets describe assets. The workflow checks the batch budget, starts a small group of jobs together, and saves every completed GLB in S3. The report identifies the individual failures and timeouts.',
	[
		'Connect Sheets, S3, and Telegram. Caps default to five rows per trigger and 25 credits per row. Adjust batch size and concurrent polls together.',
	],
);
batch.note(
	'Sample batch rows',
	0,
	1,
	'## Required sheet columns\n`asset_name`, `prompt`, `request_id`\nTry “Low-poly oak chair with a round seat” and a new UUID. Attach a different UUID to each row. The completion report contains failed and timed-out rows.',
);
const batchTrigger = sheets(batch, 'New Batch Rows');
const budget = batch.add('Enforce Batch Credit Budget', 'code', 2, 1, 0, {
	mode: 'runOnceForAllItems',
	jsCode: `const maxRows = 5;
const items = $input.all();
if (items.length > maxRows) {
  throw new Error('Batch exceeds the configured row limit; no jobs were started. Re-run in smaller groups.');
}
const requestIds = items.map(({ json }) => String(json.request_id ?? '').toLowerCase());
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
if (requestIds.some((id) => !uuid.test(id)) || new Set(requestIds).size !== requestIds.length) {
  throw new Error('Give each row its own request UUID before starting this batch.');
}
return items;`,
});
const loop = batch.add('Process Up to Two Rows at a Time', 'splitInBatches', 3, 2, 0, {
	batchSize: 2,
	options: {},
});
const batchStart = start(
	batch,
	'Start Batch Text to 3D',
	3,
	false,
	expr('$json.request_id'),
	expr('$json.prompt'),
	continueItem,
);
const batchWait = wait(batch, 4, continueItem, 2);
const batchDownload = download(batch, 5, continueItem);
const batchUpload = upload(
	batch,
	'Save Successful Batch GLBs',
	6,
	expr("'batch/' + ($json.generation_id ?? 'never-uploaded') + '.glb'"),
	continueItem,
);
const row = batch.add('Record Each Row Result', 'code', 2, 7, 0, {
	mode: 'runOnceForEachItem',
	jsCode: `const source = $('New Batch Rows').itemMatching($itemIndex).json;
const start = $('Start Batch Text to 3D').itemMatching($itemIndex).json;
const wait = $('Wait for Cormak Generation').itemMatching($itemIndex).json;
const download = $('Download GLB').itemMatching($itemIndex).json;
const uploaded = start.status !== 'error' && !wait.timed_out &&
  wait.status === 'completed' && download.status === 'completed' && !$json.error;
return { json: {
  asset_name: source.asset_name ?? '(unnamed)',
  request_id: source.request_id,
  generation_id: start.generation_id ?? null,
  status: uploaded ? 'uploaded' : wait.timed_out ? 'timed_out' : 'failed',
  object_key: uploaded ? 'batch/' + download.generation_id + '.glb' : null,
  credits: wait.credits ?? null,
  error: uploaded ? null : start.error ?? wait.error?.message ?? wait.error ?? download.error ??
    ($json.error ? 'Storage upload failed' : wait.status ?? 'Check the execution'),
} };`,
});
const pace = batch.add('Space Out Batch Starts', 'wait', 1.1, 8, 0, {
	resume: 'timeInterval',
	amount: 20,
	unit: 'seconds',
});
const report = batch.add('Build Batch Completion Report', 'code', 2, 3, 2, {
	mode: 'runOnceForAllItems',
	jsCode: `const rows = $input.all().map((item) => item.json);
const uploaded = rows.filter((row) => row.status === 'uploaded').length;
const timedOut = rows.filter((row) => row.status === 'timed_out').length;
return [{ json: {
  total: rows.length, uploaded, timed_out: timedOut, failed: rows.length - uploaded - timedOut,
  confirmed_credits: rows.reduce((total, row) => total + (row.credits ?? 0), 0), rows,
} }];`,
});
batch.chain(batchTrigger, budget, loop);
batch.link(loop, batchStart, 1);
batch.chain(batchStart, batchWait, batchDownload, batchUpload, row, pace, loop);
batch.chain(
	loop,
	report,
	telegram(
		batch,
		'Send Batch Summary to Telegram',
		4,
		2,
		'REPLACE_WITH_CHAT_ID',
		expr(
			"'Cormak batch: ' + $json.uploaded + ' uploaded, ' + $json.failed + ' failed, ' + $json.timed_out + ' timed out. Confirmed credits: ' + $json.confirmed_credits + '. See the execution for row details.'",
		),
	),
);

product.section(
	'Validate the incoming product',
	0,
	2,
	'Use a trusted image origin and reuse the product revision UUID on delivery retries.',
);
product.section(
	'Generate the product model',
	3,
	6,
	'Poll the job with a deadline and download its GLB when ready.',
);
product.section(
	'Store and deliver the GLB',
	7,
	9,
	'Read the stored file for Telegram. Send its S3 location if the bot cannot upload the file.',
);

bot.section(
	'Accept prompts from one chat',
	0,
	2,
	'Check the private chat ID and prompt length before spending any credits.',
);
bot.section(
	'Generate a GLB from the prompt',
	3,
	6,
	'The update ID prevents duplicate jobs when Telegram redelivers an event.',
);
bot.section(
	'Deliver the result',
	7,
	8,
	'Send the GLB or its temporary private link to the same chat.',
);

game.section(
	'Check the Airtable asset record',
	0,
	1,
	'Require a usable description and a stable UUID for this asset revision.',
);
game.section(
	'Generate the game asset',
	2,
	5,
	'Wait for Cormak to produce the GLB before saving the file.',
);
game.section(
	'Save and notify',
	6,
	7,
	'Use Drive permissions to control access to the stored model.',
);

woo.section(
	'Read the new product image',
	0,
	3,
	'Only images from the configured HTTPS media origin can reach the fetch step.',
);
woo.section(
	'Generate and store a catalog model',
	4,
	8,
	'Keep the binary GLB in S3 under its generation ID.',
);
woo.section(
	'Update the storefront and notify',
	9,
	11,
	'Enable metadata only after configuring the viewer and CDN.',
);

batch.section(
	'Validate the batch budget',
	0,
	2,
	'Require unique request UUIDs and cap new rows before launching any paid jobs.',
);
batch.section(
	'Start, check, and store each group',
	3,
	6,
	'Limit concurrent jobs, then save successful GLBs in S3.',
);
batch.section(
	'Record failures and pace requests',
	7,
	8,
	'Capture one result per row and leave time between groups.',
);

for (const w of [product, bot, game, woo]) {
	const report = w.nodes.find((node) => /^Report .*Generation Status$/.test(node.name));
	for (const node of w.nodes) {
		if (node.type !== nodeType) continue;
		node.onError = 'continueErrorOutput';
		w.link(node.name, report.name, 1);
	}
}

for (const { slug, name, nodes, connections } of [product, bot, game, woo, batch]) {
	const path = new URL('../workflows/' + slug + '.json', import.meta.url);
	await writeFile(
		path,
		JSON.stringify(
			{ name, nodes, connections, active: false, settings: { executionOrder: 'v1' }, pinData: {} },
			null,
			2,
		) + '\n',
	);
}

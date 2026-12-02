import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cli = process.argv[2];
if (!cli) throw new Error('Pass the absolute path to your local n8n CLI entry point.');
const profile = await mkdtemp(join(tmpdir(), 'cormak-workflow-qa-'));
const env = {
	...process.env,
	N8N_USER_FOLDER: profile,
	N8N_RUNNERS_BROKER_PORT: '56813',
	N8N_DIAGNOSTICS_ENABLED: 'false',
	N8N_TEMPLATES_ENABLED: 'false',
	N8N_VERSION_NOTIFICATIONS_ENABLED: 'false',
};
const path = new URL('../workflows/', import.meta.url);
const id = '9cc1947c-4513-46e6-8cb3-63e510ca4397';
const requestIds = [id, id.replace(/7$/, '8'), id.replace(/7$/, '9')];
const product = { images: [{ src: 'https://assets.example.com/mug.png' }], id: 42 };
const fixtures = [
	[
		{ image_url: product.images[0].src, request_id: id },
		{ image_url: 'https://example.org/mug.png', request_id: requestIds[1] },
	],
	[
		{ update_id: 1, message: { text: 'A white ceramic mug', chat: { id: 42, type: 'private' } } },
		{ update_id: 2, message: { text: 'Tiny', chat: { id: 42, type: 'private' } } },
		{ update_id: 3, message: { text: 'A white ceramic mug', chat: { id: 43, type: 'private' } } },
	],
	[
		{ fields: { Prompt: 'A mossy stone arch', 'Request ID': id } },
		{ fields: { Prompt: 'A cracked stone arch', 'Request ID': requestIds[1] } },
	],
	[product],
	[
		{ asset_name: 'Mug', prompt: 'A white ceramic mug', request_id: id },
		{ asset_name: 'Invalid', prompt: 'tiny', request_id: requestIds[1] },
		{ asset_name: 'Later', prompt: 'A low-poly oak chair', request_id: requestIds[2] },
	],
];

function run(...args) {
	const command = spawnSync(process.execPath, [cli, ...args], {
		env,
		encoding: 'utf8',
		maxBuffer: 12 * 1024 * 1024,
		timeout: 60_000,
	});
	if (command.status !== 0)
		throw new Error((command.stdout + command.stderr).slice(-5000), { cause: command.error });
	return command.stdout;
}

function stub(node, jsCode) {
	node.type = 'n8n-nodes-base.code';
	node.typeVersion = 2;
	node.parameters = { mode: 'runOnceForAllItems', jsCode };
	delete node.onError;
}

const map = (expression) =>
	'return $input.all().map(({ json }, item) => ({ json: ' +
	expression +
	', pairedItem: { item } }));';

const files = (await readdir(path)).filter((file) => file.endsWith('.json')).sort();
assert.equal(files.length, fixtures.length);
const imports = [];
for (const [index, file] of files.entries()) {
	const workflow = JSON.parse(await readFile(new URL(file, path), 'utf8'));
	workflow.id = 'CormakWorkflow' + index;
	const first = workflow.nodes.find((node) => /Trigger$/.test(node.type));
	assert.ok(first, file);
	stub(first, 'return ' + JSON.stringify(fixtures[index]) + '.map(json => ({ json }));');
	const manual = {
		id: 'trigger-fixture',
		name: 'QA Manual Trigger',
		type: 'n8n-nodes-base.manualTrigger',
		typeVersion: 1,
		position: [-140, 0],
		parameters: {},
	};
	workflow.nodes.unshift(manual);
	workflow.connections[manual.name] = { main: [[{ node: first.name, type: 'main', index: 0 }]] };

	for (const node of workflow.nodes) {
		if (node === first) continue;
		const { operation } = node.parameters;
		if (node.type === 'n8n-nodes-base.if') {
			const condition = node.parameters.conditions.conditions[0];
			condition.leftValue = condition.leftValue.replace(
				'REPLACE_WITH_APPROVED_PRIVATE_CHAT_ID',
				'42',
			);
		} else if (node.type === 'n8n-nodes-base.wait') {
			node.parameters.amount = 0;
		} else if (node.type === 'n8n-nodes-cormak-3d.cormak3D') {
			// External results stand in for the separately tested node methods.
			const stages = {
				textTo3d:
					"json.prompt === 'tiny' ? { status: 'error', error: 'Invalid prompt' } : { status: 'processing', generation_id: json.request_id ?? json.fields?.['Request ID'] ?? 'bot-id' }",
				imageTo3d: "{ status: 'processing', generation_id: 'product-id' }",
				waitForGeneration:
					"json.generation_id === '" +
					requestIds[2] +
					"' ? { ...json, timed_out: true } : " +
					"json.generation_id === '" +
					requestIds[1] +
					"' ? { ...json, status: 'failed', error: { message: 'Generation failed' } } : " +
					"json.status === 'error' ? json : { ...json, status: 'completed', credits: 25 }",
				downloadModel:
					"json.status === 'completed' && !json.timed_out ? json : { status: 'error', error: 'Model is unavailable' }",
			};
			stub(node, map(stages[operation]));
			workflow.connections[node.name].main.length = 1;
		} else if (node.type === 'n8n-nodes-base.telegram') {
			stub(node, map('{ sent: true }'));
			if (workflow.connections[node.name]) workflow.connections[node.name].main.length = 1;
		} else if (node.type === 'n8n-nodes-base.awsS3') {
			stub(node, map("json.status === 'error' ? { error: 'No file' } : { success: true }"));
		} else if (node.type === 'n8n-nodes-base.googleDrive') {
			stub(node, map("{ id: 'fake-drive-id' }"));
		} else if (
			node.type === 'n8n-nodes-base.httpRequest' ||
			node.type === 'n8n-nodes-base.wooCommerce'
		) {
			stub(node, map('json'));
		}
	}
	imports.push(workflow);
}
const importFile = join(profile, 'mock-workflows.json');
await writeFile(importFile, JSON.stringify(imports));
run('import:workflow', '--input=' + importFile);

const expected = [
	{ 'Send Stored GLB to Telegram': 1, 'Report Invalid Product Row': 1 },
	{ 'Send GLB to the Approved Chat': 1, 'Ask for a Longer Prompt': 1 },
	{ 'Notify the Game Developer': 1, 'Report Game Generation Status': 1 },
	{ 'Notify the Store Manager': 1, 'Write GLB URL to Viewer Metadata': 0 },
	{ 'Send Batch Summary to Telegram': 1 },
];
for (const [index, workflow] of imports.entries()) {
	const output = run('execute', '--id=' + workflow.id, '--rawOutput');
	const result = JSON.parse(output.slice(output.indexOf('\n{\n') + 1).trim());
	assert.equal(result.status, 'success', JSON.stringify(result.data.resultData.error));
	const data = result.data.resultData.runData;
	const items = (node) => (data[node] ?? []).flatMap((run) => run.data?.main?.[0] ?? []);
	for (const [node, count] of Object.entries(expected[index])) {
		assert.equal(items(node).length, count, node);
	}
	if (index === 4) {
		const report = items('Build Batch Completion Report')[0].json;
		assert.deepEqual(
			report.rows.map((row) => [row.asset_name, row.status]),
			[
				['Mug', 'uploaded'],
				['Invalid', 'failed'],
				['Later', 'timed_out'],
			],
		);
		assert.equal(report.confirmed_credits, 25);
	}
	console.log('PASS ' + workflow.name);
}

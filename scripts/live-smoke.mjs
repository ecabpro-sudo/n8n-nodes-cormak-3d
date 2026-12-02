import assert from 'node:assert/strict';
import { open } from 'node:fs/promises';

import apiModule from '../dist/nodes/Cormak3D/api.js';
import contract from '../dist/nodes/Cormak3D/contract.js';

const { CormakApi } = apiModule;
const { API_BASE, CormakError, MAX_IMAGE_BYTES, imageType, validateKey } = contract;
const key = process.env.CORMAK_TEST_API_KEY?.trim();
const flags = process.argv.slice(2);
const text = flags.includes('--generate-text');
const image = flags
	.find((flag) => flag.startsWith('--generate-image='))
	?.slice('--generate-image='.length);

async function transport(options, credential) {
	const response = await fetch(options.url, {
		method: options.method,
		headers: {
			...options.headers,
			...(credential ? { Authorization: 'Bearer ' + credential } : {}),
		},
		body: options.body ? JSON.stringify(options.body) : undefined,
		redirect: 'error',
		signal: options.abortSignal,
	});
	return {
		statusCode: response.status,
		headers: Object.fromEntries(response.headers),
		body:
			options.encoding === 'arraybuffer'
				? await binaryBody(response, options.maxResponseBodyBytes)
				: await response.json(),
	};
}

async function binaryBody(response, limit) {
	const chunks = [];
	let size = 0;
	for await (const chunk of response.body) {
		size += chunk.length;
		if (size > limit) throw new Error('Model exceeds the smoke test size limit.');
		chunks.push(chunk);
	}
	return Buffer.concat(chunks, size);
}

async function smoke() {
	if ((text || image !== undefined) && !key)
		throw new Error('Set CORMAK_TEST_API_KEY for a paid test.');
	const api = new CormakApi(transport, (options) => transport(options, key));
	const { models } = await api.models();
	const model = models.find((entry) => entry.id === 'meshy-7.1');
	assert.deepEqual(model.input_modes, ['prompt', 'photo']);
	assert.equal(model.output_format, 'glb');
	for (const quality of ['basic', 'medium', 'high']) {
		const quote = await api.quote(quality);
		assert.equal(
			quote.credits_quoted,
			model.prices.find((entry) => entry.quality === quality).credits,
		);
		console.log(quality + ' quote: ' + quote.credits_quoted + ' AI credits');
	}
	const accountRequest = {
		url: API_BASE + '/account',
		method: 'GET',
		abortSignal: AbortSignal.timeout(20_000),
	};
	const unauthenticated = await transport(accountRequest);
	assert.equal(unauthenticated.statusCode, 401);
	const unauthorized = await transport(accountRequest, 'ck_live_' + '0'.repeat(64));
	assert.equal(unauthorized.statusCode, 401);
	console.log(
		'API catalog, quotes, and account rejection for absent and invalid credentials passed.',
	);
	if (!key) {
		console.log(
			'Authenticated smoke checks skipped. Set CORMAK_TEST_API_KEY to test a sandbox account.',
		);
		return;
	}

	validateKey(key);
	const account = await api.account();
	assert.ok(Number.isSafeInteger(account.ai_credits));
	console.log('Authenticated account check passed.');
	if (text)
		await paidJob(api, {
			input_mode: 'prompt',
			prompt: 'One plain white ceramic espresso cup on a clean background',
		});
	if (image !== undefined) {
		const file = await open(image, 'r');
		try {
			const { size } = await file.stat();
			if (size > MAX_IMAGE_BYTES) throw new Error('Image exceeds the size limit.');
			const bytes = await file.readFile();
			await paidJob(api, {
				input_mode: 'photo',
				images: [{ mime_type: imageType(bytes), data: bytes.toString('base64') }],
			});
		} finally {
			await file.close();
		}
	}
}

async function paidJob(api, input) {
	const payload = {
		...input,
		quality: 'basic',
		request_id: crypto.randomUUID(),
		expected_max_credits: 25,
	};
	const started = await api.start(payload);
	console.log(input.input_mode + ' generation accepted with ID ' + started.generation_id);
	const replay = await api.start(payload);
	assert.equal(replay.generation_id, started.generation_id);
	assert.equal(replay.replay, true);
	const result = await api.wait(started.generation_id, 15_000, 900_000);
	assert.equal(result.timed_out, false);
	assert.equal(result.status, 'completed');
	assert.ok(result.credits > 0 && result.credits <= 25);
	const { bytes } = await api.download(started.generation_id);
	assert.ok(bytes.length >= 20);
	console.log(
		'GLB validation and idempotent replay passed (' +
			bytes.length +
			' bytes, ' +
			result.credits +
			' credits).',
	);
}

try {
	await smoke();
} catch (error) {
	console.error(
		error instanceof CormakError
			? error.message
			: 'Smoke check failed. Check the account, fixture input, or API response.',
	);
	process.exitCode = 1;
}

const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { test } = require('node:test');

const { Cormak3dApi } = require('../dist/credentials/Cormak3dApi.credentials');
const { Cormak3D } = require('../dist/nodes/Cormak3D/Cormak3D.node');
const { CormakApi } = require('../dist/nodes/Cormak3D/api');
const {
	apiError,
	parseJob,
	retryAfterMs,
	signedAsset,
} = require('../dist/nodes/Cormak3D/contract');

const key = 'ck_live_' + 'a'.repeat(64);
const id = '4ce2e03e-738e-4781-9c2f-d3077d51c6a8';
const requestId = 'fff44bc3-af06-4737-954e-625b4efe397a';
const asset =
	'https://csjjypcilykmdfiznjoc.supabase.co/storage/v1/object/sign/studio-models/u123/white-mug.glb?token=test.123';
const png = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j6k0AAAAASUVORK5CYII=',
	'base64',
);
const glb = Buffer.alloc(24);
glb.write('glTF');
glb.writeUInt32LE(2, 4);
glb.writeUInt32LE(glb.length, 8);
glb.writeUInt32LE(4, 12);
glb.write('JSON', 16);
glb.write('{}  ', 20);

const reply = (body, statusCode = 200, headers = {}) => ({ statusCode, body, headers });
const account = {
	plan: 'pro',
	ai_credits: 73,
	ai_consent_required: false,
	key: { daily_job_limit: 10, jobs_24h: 2, prefix: 'ck_live_fixture' },
};
function job(status = 'running', overrides = {}) {
	return {
		id,
		request_id: requestId,
		kind: '3d',
		model: 'meshy-7.1',
		status,
		created_at: '2026-12-03T10:00:00Z',
		finished_at: null,
		currency: 'ai_credits',
		credits: status === 'complete' ? 23 : 0,
		credits_quoted: 25,
		...(status === 'complete'
			? {
					progress: 100,
					output: { url: asset, mime_type: 'model/gltf-binary', expires_in: 3600 },
				}
			: {}),
		...overrides,
	};
}

function mockContext(parameters, handler, settings = {}) {
	const calls = [];
	const node = new Cormak3D();
	const items = settings.items ?? [{ json: {} }];
	const context = {
		getInputData: () => items,
		getNode: () => ({
			id: 'node-id',
			name: 'Cormak',
			type: 'cormak3D',
			typeVersion: 1,
			position: [0, 0],
			parameters,
			onError: settings.onError,
		}),
		getExecutionCancelSignal: () => settings.signal,
		getNodeParameter: (name, index, fallback) => {
			const value = Array.isArray(parameters)
				? (parameters[index]?.[name] ?? parameters[0]?.[name])
				: parameters[name];
			return value ?? fallback;
		},
		continueOnFail: () => settings.continueOnFail ?? false,
		getCredentials: async (credential, index) => {
			assert.equal(credential, 'cormak3dApi');
			if (settings.noCredentials) throw new Error('not configured');
			return { apiKey: settings.keys?.[index] ?? settings.key ?? key };
		},
		helpers: {
			httpRequest: async (options) => {
				const authenticated = Boolean(options.headers.Authorization);
				calls.push({ authenticated, ...options });
				return handler(options, authenticated);
			},
			getBinaryDataBuffer: async (index, field) =>
				Buffer.from(items[index].binary[field].data, 'base64'),
			getBinaryStream: async () => Readable.from([png.subarray(0, 5), png.subarray(5)]),
			prepareBinaryData: async (bytes, fileName, mimeType) => ({
				data: bytes.toString('base64'),
				fileName,
				mimeType,
			}),
			...settings.helpers,
		},
	};
	return { calls, execute: () => node.execute.call(context).then(([items]) => items) };
}

test('credentials use Bearer and test against /account', () => {
	const credential = new Cormak3dApi();
	assert.equal(credential.properties[0].typeOptions.password, true);
	assert.match(
		credential.authenticate.properties.headers.Authorization,
		/Bearer.+credentials\.apiKey/,
	);
	assert.equal(credential.test.request.baseURL, 'https://api.cormak.app/v1');
	assert.equal(credential.test.request.url, '/account');
});

test('balance uses credentials and only exposes relevant fields', async () => {
	const ctx = mockContext({ operation: 'getCreditBalance' }, (options, auth) => {
		assert.equal(auth, true);
		assert.equal(options.url, 'https://api.cormak.app/v1/account');
		assert.equal(options.disableFollowRedirect, true);
		assert.equal(options.allowedDomains, 'api.cormak.app');
		assert.equal(options.headers.Authorization, 'Bearer ' + key);
		return reply(account);
	});
	const [item] = await ctx.execute();
	assert.deepEqual(item.json, {
		plan: 'pro',
		ai_credits: 73,
		ai_consent_required: false,
		daily_job_limit: 10,
		jobs_24h: 2,
	});
});

test('item-level credentials stay scoped to the API host', async () => {
	const keys = ['  ' + key, 'ck_live_' + 'b'.repeat(64)];
	const ctx = mockContext({ operation: 'getCreditBalance' }, () => reply(account), {
		items: [{ json: {} }, { json: {} }],
		keys,
	});
	await ctx.execute();
	assert.deepEqual(
		ctx.calls.map((call) => call.headers.Authorization),
		keys.map((value) => 'Bearer ' + value.trim()),
	);
});

test('continue on error marks the item for the n8n error output with a safe message', async () => {
	const ctx = mockContext(
		{ operation: 'getGeneration', generationId: id },
		() => reply({ error: { message: key } }, 404),
		{ continueOnFail: true, onError: 'continueErrorOutput' },
	);
	const [item] = await ctx.execute();
	assert.equal(item.json.generation_id, id);
	assert.equal(item.json.code, 'not_found');
	assert.equal(item.error.message, item.json.error);
	assert.ok(!item.error.message.includes(key));
});

test('missing or malformed credentials are caught before network I/O', async () => {
	for (const settings of [{ noCredentials: true }, { key: 'invalid-key' }]) {
		const ctx = mockContext(
			{ operation: 'getCreditBalance' },
			() => assert.fail('network request'),
			settings,
		);
		await assert.rejects(ctx.execute(), /Cormak API (credential|key)/);
		assert.equal(ctx.calls.length, 0);
	}
});

test('unknown remote errors never expose the remote response, URL or API key', async () => {
	const ctx = mockContext(
		{ operation: 'getCreditBalance' },
		() => {
			return reply({ error: { code: key, message: asset } }, 401);
		},
		{ continueOnFail: true },
	);
	const [item] = await ctx.execute();
	assert.equal(item.json.code, 'invalid_api_key');
	assert.ok(!JSON.stringify(item).includes(key));
	assert.ok(!JSON.stringify(item).includes(asset));
});

test('text generation sends the real asynchronous contract and a price cap', async () => {
	const ctx = mockContext(
		{
			operation: 'textTo3d',
			prompt: '  A white ceramic mug  ',
			quality: 'medium',
			options: { requestId },
		},
		(options, auth) => {
			assert.equal(auth, true);
			assert.equal(options.method, 'POST');
			assert.equal(options.url, 'https://api.cormak.app/v1/3d');
			assert.deepEqual(options.body, {
				model: 'meshy-7.1',
				quality: 'medium',
				input_mode: 'prompt',
				prompt: 'A white ceramic mug',
				request_id: requestId,
				expected_max_credits: 35,
			});
			return reply(job('running', { poll_after_seconds: 10, credits_quoted: 35 }), 202);
		},
	);
	const [item] = await ctx.execute();
	assert.equal(item.json.generation_id, id);
	assert.equal(item.json.request_id, requestId);
	assert.equal(item.json.status, 'processing');
	assert.equal(item.json.api_status, 'running');
	assert.equal(item.json.poll_after_seconds, 10);
	assert.deepEqual(item.pairedItem, { item: 0 });
});

test('image generation reads inline and external binary fields with magic bytes', async () => {
	const ctx = mockContext(
		{
			operation: 'imageTo3d',
			binaryProperties: 'front, side',
			textureNote: 'Blue glaze',
			quality: 'basic',
			options: { requestId, maxCredits: 25 },
		},
		(options) => {
			assert.equal(options.body.input_mode, 'photo');
			assert.equal(options.body.prompt, 'Blue glaze');
			assert.deepEqual(
				options.body.images,
				Array(2).fill({ mime_type: 'image/png', data: png.toString('base64') }),
			);
			return reply(job(), 202);
		},
		{
			items: [
				{
					json: {},
					binary: {
						front: { data: png.toString('base64'), mimeType: 'application/octet-stream' },
						side: { data: 'filesystem-v2', id: 'binary-id', mimeType: 'image/png' },
					},
				},
			],
		},
	);
	assert.equal((await ctx.execute())[0].json.generation_id, id);
});

test('invalid prompt, binary input, UUID and quote cap fail without requests', async () => {
	for (const [params, message] of [
		[{ operation: 'textTo3d', quality: 'basic', prompt: 'tiny' }, /10 to 600/],
		[
			{
				operation: 'textTo3d',
				quality: 'basic',
				prompt: 'A white ceramic mug',
				options: { maxCredits: -1 },
			},
			/integer/,
		],
		[{ operation: 'imageTo3d', quality: 'basic', binaryProperties: 'front,front' }, /distinct/],
		[{ operation: 'imageTo3d', quality: 'basic', binaryProperties: 'front' }, /missing/],
		[{ operation: 'getGeneration', generationId: '../../account' }, /UUID/],
	]) {
		const ctx = mockContext(params, () => assert.fail('network request'));
		await assert.rejects(ctx.execute(), message);
	}
});

test('oversized and mislabeled references are rejected before sending', async () => {
	for (const [data, expected] of [
		['a'.repeat(3_000_001), /2,250,000 bytes/],
		[Buffer.from('this is not a picture').toString('base64'), /PNG, JPEG, or WebP/],
	]) {
		const ctx = mockContext(
			{
				operation: 'imageTo3d',
				quality: 'basic',
			},
			() => assert.fail('network request'),
			{ items: [{ json: {}, binary: { data: { data, mimeType: 'image/png' } } }] },
		);
		await assert.rejects(ctx.execute(), expected);
	}
});

test('model catalog and pricing are available without credentials', async () => {
	const ctx = mockContext(
		{ operation: 'listModels' },
		(options, auth) => {
			assert.equal(auth, false);
			assert.match(options.url, /\/models$/);
			return reply({ models_3d: [{ id: 'meshy-7.1', output_format: 'glb' }], images: [] });
		},
		{ noCredentials: true },
	);
	assert.equal((await ctx.execute())[0].json.models[0].id, 'meshy-7.1');
	const quote = mockContext(
		{ operation: 'quoteGeneration', quality: 'high' },
		(options, auth) => {
			assert.equal(auth, false);
			assert.deepEqual(options.body, { kind: '3d', quality: 'high' });
			return reply({ kind: '3d', currency: 'ai_credits', model: 'meshy-7.1', credits: 50 });
		},
		{ noCredentials: true },
	);
	assert.equal((await quote.execute())[0].json.credits_quoted, 50);
});

test('terminal status and result metadata use the documented job details', async () => {
	const ctx = mockContext({ operation: 'getGeneration', generationId: id }, (options) => {
		assert.match(options.url, new RegExp('/jobs/' + id + '$'));
		return reply(job('complete'));
	});
	const [item] = await ctx.execute();
	assert.equal(item.json.download_url, asset);
	assert.equal(item.json.status, 'completed');
	assert.equal(item.json.progress, 100);
	assert.equal(item.json.credits, 23);
	assert.deepEqual(item.json.formats, ['glb']);
	assert.equal(
		parseJob(job('failed', { error: { code: 'content_blocked', refunded: true } })).error.refunded,
		true,
	);
	assert.equal(parseJob(job('unknown')).status, 'unknown');
	assert.throws(() => parseJob(job('pending')), /unexpected response/);
});

test('GLB download refreshes an expired signed URL and enforces a bounded unauthenticated download', async () => {
	const replacement = asset.replace('test.123', 'test.456');
	let count = 0;
	const ctx = mockContext(
		{ operation: 'downloadModel', generationId: id, outputProperty: 'model' },
		(options, auth) => {
			if (auth)
				return reply(
					job('complete', {
						output: { url: count++ === 0 ? asset : replacement, mime_type: 'model/gltf-binary' },
					}),
				);
			assert.equal(options.encoding, 'arraybuffer');
			assert.equal(options.maxResponseBodyBytes, 100_000_000);
			assert.equal(options.disableFollowRedirect, true);
			assert.equal(options.headers.Authorization, undefined);
			if (options.url === asset) return reply(Buffer.alloc(0), 403);
			assert.equal(options.url, replacement);
			return reply(glb);
		},
	);
	const [item] = await ctx.execute();
	assert.deepEqual(item.binary.model, {
		mimeType: 'model/gltf-binary',
		fileName: 'white-mug.glb',
		data: glb.toString('base64'),
	});
	assert.equal(ctx.calls.length, 4);
});

test('malformed GLB or untrusted asset is rejected before sending it downstream', async () => {
	for (const raw of ['https://example.net/evil.glb', asset.replace('?token=', '?different=')]) {
		assert.equal(signedAsset(raw), undefined);
		const ctx = mockContext({ operation: 'downloadModel', generationId: id }, (_, auth) => {
			assert.equal(auth, true);
			return reply(job('complete', { output: { url: raw, mime_type: 'model/gltf-binary' } }));
		});
		await assert.rejects(ctx.execute(), /unavailable/);
		assert.equal(ctx.calls.length, 1);
	}
	for (const contents of [Buffer.from('<html>error</html>'), glb.subarray(0, 20)]) {
		const ctx = mockContext({ operation: 'downloadModel', generationId: id }, (_, auth) => {
			return auth ? reply(job('complete')) : reply(contents);
		});
		await assert.rejects(ctx.execute(), /incomplete|not a GLB/);
	}
});

test('transient starts reuse the request ID and honor Retry-After', async () => {
	let calls = 0;
	const waits = [];
	const api = new CormakApi(
		() => assert.fail(),
		async (options) => {
			assert.equal(options.body.request_id, requestId);
			calls++;
			if (calls === 1)
				return reply({ error: { code: 'rate_limit_reached' } }, 429, { 'retry-after': '60' });
			if (calls === 2) throw new Error('connection dropped');
			return reply(job('running', { replay: true }));
		},
		undefined,
		async (ms) => {
			waits.push(ms);
		},
	);
	assert.equal(
		(
			await api.start({
				input_mode: 'prompt',
				prompt: 'A white ceramic mug',
				quality: 'basic',
				expected_max_credits: 25,
				request_id: requestId,
			})
		).replay,
		true,
	);
	assert.equal(calls, 3);
	assert.equal(waits[0], 60_000);
	assert.ok(waits[1] >= 4000 && waits[1] < 4500);
});

test('daily job limit is not retried and HTTP-date Retry-After is parsed', async () => {
	let calls = 0;
	const api = new CormakApi(
		() => assert.fail(),
		async () => {
			calls++;
			return reply({ error: { code: 'daily_job_limit_reached' } }, 429);
		},
	);
	await assert.rejects(api.status(id), /24-hour/);
	assert.equal(calls, 1);
	const now = Date.parse('2026-12-03T00:00:00Z');
	assert.equal(retryAfterMs('Thu, 03 Dec 2026 00:00:20 GMT', now), 20_000);
	assert.equal(apiError(402, {}, null).code, 'insufficient_credits');
});

test('polling applies exponential backoff, resets after success, and stops on terminal results', async () => {
	let clock = 0;
	const responses = [
		reply({ error: { code: 'service_unavailable' } }, 503),
		reply({ error: { code: 'rate_limit_reached' } }, 429, { 'retry-after': '35' }),
		reply(job()),
		reply(job('failed')),
	];
	const waits = [];
	const api = new CormakApi(
		() => assert.fail(),
		async () => responses.shift(),
		undefined,
		async (ms) => {
			clock += ms;
			waits.push(ms);
		},
		() => clock,
	);
	const status = await api.wait(id, 10_000, 90_000);
	assert.equal(status.status, 'failed');
	assert.equal(status.timed_out, false);
	assert.ok(waits[0] >= 10_000 && waits[0] < 10_500);
	assert.deepEqual(waits.slice(1), [35_000, 10_000]);
	assert.equal(responses.length, 0);
});

test('poll timeout returns the original job and avoids a request beyond the budget', async () => {
	const waits = [];
	const api = new CormakApi(
		() => assert.fail(),
		async () => reply(job('running', { progress: 55 })),
		undefined,
		async (ms) => {
			waits.push(ms);
		},
		() => 0,
	);
	assert.deepEqual(await api.wait(id, 10_000, 10_000), {
		...parseJob(job('running', { progress: 55 })),
		timed_out: true,
	});
	assert.deepEqual(waits, []);
	const rateLimited = new CormakApi(
		() => assert.fail(),
		async () => {
			return reply({}, 429, { 'retry-after': '60' });
		},
	);
	assert.deepEqual(await rateLimited.wait(id, 10_000, 30_000), {
		generation_id: id,
		timed_out: true,
	});
});

test('poll deadline cancels the in-flight helper, and workflow stop propagates', async () => {
	const waitForAbort = (options) =>
		new Promise((resolve, reject) => {
			options.abortSignal.addEventListener('abort', () => reject(options.abortSignal.reason), {
				once: true,
			});
		});
	const keepTestAlive = setTimeout(() => {}, 1000);
	try {
		const api = new CormakApi(() => assert.fail(), waitForAbort);
		assert.deepEqual(await api.wait(id, 10_000, 20), { generation_id: id, timed_out: true });
		const controller = new AbortController();
		const active = new CormakApi(() => assert.fail(), waitForAbort, controller.signal);
		const running = active.wait(id, 10_000, 10_000);
		controller.abort();
		await assert.rejects(running, { name: 'AbortError' });
	} finally {
		clearTimeout(keepTestAlive);
	}
});

test('batch polling preserves linked-item order', async () => {
	const itemId = '52d5374f-18cd-4185-82cb-42b89d91392e';
	const ctx = mockContext(
		[
			{ operation: 'waitForGeneration', generationId: id, pollConcurrency: 2 },
			{ generationId: itemId },
		],
		async (options) => {
			const current = options.url.split('/').at(-1);
			if (current === id) await new Promise((resolve) => setTimeout(resolve, 15));
			return reply(job('complete', { id: current }));
		},
		{ items: [{ json: {} }, { json: {} }] },
	);
	assert.deepEqual(
		(await ctx.execute()).map((item) => [item.json.generation_id, item.pairedItem.item]),
		[
			[id, 0],
			[itemId, 1],
		],
	);
});

test('workflow stop cancels a pending backoff delay', async () => {
	const controller = new AbortController();
	let calls = 0;
	const api = new CormakApi(
		() => assert.fail(),
		async () => {
			calls++;
			return reply({ error: { code: 'rate_limit_reached' } }, 429, { 'retry-after': '60' });
		},
		controller.signal,
	);
	const waiting = api.wait(id, 15_000, 80_000);
	setImmediate(() => controller.abort());
	await assert.rejects(waiting, { name: 'AbortError' });
	assert.equal(calls, 1);
});

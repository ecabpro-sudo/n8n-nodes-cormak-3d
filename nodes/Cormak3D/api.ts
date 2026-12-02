import { sleep, type IDataObject, type IHttpRequestOptions } from 'n8n-workflow';

import {
	API_BASE,
	CormakError,
	GLB_MIME,
	MAX_MODEL_BYTES,
	MODEL,
	apiError,
	parseJob,
	record,
	retryAfterMs,
	signedAsset,
	type Image,
	type Job,
	type Quality,
} from './contract';

type Request = (options: IHttpRequestOptions) => Promise<unknown>;
type Sleeper = (milliseconds: number, signal?: AbortSignal) => Promise<void>;

type Outcome<T> = { ok: true; value: T } | { ok: false; error: unknown };

function attempt<T>(run: () => Promise<T>): Promise<Outcome<T>> {
	return run().then(
		(value) => ({ ok: true, value }),
		(error: unknown) => ({ ok: false, error }),
	);
}

export type StartInput = { quality: Quality; expected_max_credits: number; request_id: string } & (
	| { input_mode: 'prompt'; prompt: string }
	| { input_mode: 'photo'; images: Image[]; prompt?: string }
);

interface HttpResponse {
	status: number;
	body: unknown;
	retryAfter: unknown;
	headers: IDataObject;
}

export class CormakApi {
	constructor(
		private readonly request: Request,
		private readonly authenticate: Request,
		private readonly signal?: AbortSignal,
		private readonly pause: Sleeper = sleep,
		private readonly now: () => number = Date.now,
	) {}

	private async http(
		request: Request,
		options: IHttpRequestOptions,
		signal?: AbortSignal,
	): Promise<HttpResponse> {
		const abortSignal = joinSignals(
			this.signal,
			signal,
			AbortSignal.timeout(options.timeout ?? 20_000),
		);
		abortSignal.throwIfAborted();
		const result = await attempt(() =>
			request({
				...options,
				abortSignal,
				disableFollowRedirect: true,
				returnFullResponse: true,
				ignoreHttpStatusErrors: true,
			}),
		);
		if (!result.ok) {
			this.signal?.throwIfAborted();
			signal?.throwIfAborted();
			if (result.error instanceof CormakError) throw result.error;
			throw new CormakError('connection');
		}
		const response = record(result.value);
		const headers = record(response.headers);
		if (typeof response.statusCode !== 'number') throw new CormakError('protocol');
		return {
			status: response.statusCode,
			body: response.body,
			retryAfter: headers['retry-after'],
			headers,
		};
	}

	private async json(
		path: string,
		authenticated: boolean,
		body?: IDataObject,
		signal?: AbortSignal,
	) {
		const response = await this.http(
			authenticated ? this.authenticate : this.request,
			{
				url: API_BASE + path,
				method: body ? 'POST' : 'GET',
				headers: {
					Accept: 'application/json',
					...(body ? { 'Content-Type': 'application/json' } : {}),
				},
				body,
				json: true,
				maxResponseBodyBytes: 512 * 1024,
				timeout: 20_000,
			},
			signal,
		);
		if (response.status < 200 || response.status >= 300)
			throw apiError(response.status, response.body, response.retryAfter);
		return record(response.body);
	}

	private async retry<T>(run: (signal: AbortSignal) => Promise<T>, budgetMs = 85_000): Promise<T> {
		const deadline = this.now() + budgetMs;
		const budget = AbortSignal.timeout(budgetMs);
		const signal = joinSignals(this.signal, budget);
		for (let failures = 0; ; failures++) {
			const result = await attempt(() => run(signal));
			if (result.ok) return result.value;
			this.signal?.throwIfAborted();
			if (budget.aborted) throw new CormakError('connection');
			const { error } = result;
			if (!(error instanceof CormakError) || !error.transient || failures >= 2) throw error;
			const ms = backoff(error, failures, 2000);
			if (ms >= deadline - this.now()) throw error;
			await this.pause(ms, signal).catch((cause: unknown) => {
				this.signal?.throwIfAborted();
				if (budget.aborted) throw new CormakError('connection');
				throw cause;
			});
		}
	}

	async models(): Promise<IDataObject> {
		const row = await this.retry((signal) => this.json('/models', false, undefined, signal));
		if (
			!Array.isArray(row.models_3d) ||
			row.models_3d.some((model) => typeof record(model).id !== 'string')
		) {
			throw new CormakError('protocol');
		}
		return { models: row.models_3d };
	}

	async quote(quality: Quality): Promise<IDataObject> {
		const row = await this.retry((signal) =>
			this.json('/quote', false, { kind: '3d', quality }, signal),
		);
		if (
			row.kind !== '3d' ||
			row.currency !== 'ai_credits' ||
			typeof row.model !== 'string' ||
			!isCount(row.credits)
		) {
			throw new CormakError('protocol');
		}
		return { model: row.model, quality, credits_quoted: row.credits, currency: 'ai_credits' };
	}

	async account(): Promise<IDataObject> {
		const row = await this.retry((signal) => this.json('/account', true, undefined, signal));
		const key = record(row.key);
		if (
			typeof row.plan !== 'string' ||
			!isCount(row.ai_credits) ||
			!isCount(key.daily_job_limit) ||
			!isCount(key.jobs_24h)
		) {
			throw new CormakError('protocol');
		}
		return {
			plan: row.plan,
			ai_credits: row.ai_credits,
			ai_consent_required: row.ai_consent_required === true,
			daily_job_limit: key.daily_job_limit,
			jobs_24h: key.jobs_24h,
		};
	}

	async start(input: StartInput): Promise<Job> {
		const result = await attempt(async () => {
			const job = parseJob(
				await this.retry((signal) => this.json('/3d', true, { ...input, model: MODEL }, signal)),
			);
			if (job.request_id !== input.request_id) throw new CormakError('protocol');
			return job;
		});
		if (result.ok) return result.value;
		this.signal?.throwIfAborted();
		const { error } = result;
		if (!(error instanceof CormakError)) throw error;
		throw new CormakError(
			error.code,
			error.httpStatus,
			error.retryAfterMs,
			`${error.message} Request ID: ${input.request_id}. Reuse this ID and the same inputs to retry.`,
		);
	}

	private async read(id: string, signal?: AbortSignal): Promise<Job> {
		const job = parseJob(await this.json('/jobs/' + id, true, undefined, signal));
		if (job.generation_id !== id) throw new CormakError('protocol');
		return job;
	}

	status(id: string): Promise<Job> {
		return this.retry((signal) => this.read(id, signal));
	}

	async wait(id: string, intervalMs: number, maxMs: number): Promise<IDataObject> {
		const deadline = this.now() + maxMs;
		const budget = AbortSignal.timeout(maxMs);
		const signal = joinSignals(this.signal, budget);
		let last: Job | undefined;
		let nextDelay = 0;
		let failures = 0;
		while (!signal.aborted && nextDelay < deadline - this.now()) {
			const result = await attempt(async () => {
				if (nextDelay) await this.pause(nextDelay, signal);
				if (this.now() >= deadline) return undefined;
				return await this.read(id, signal);
			});
			this.signal?.throwIfAborted();
			if (budget.aborted) break;
			if (result.ok) {
				if (!result.value) break;
				last = result.value;
				if (last.api_status !== 'running') return { ...last, timed_out: false };
				failures = 0;
				nextDelay = intervalMs;
			} else {
				const { error } = result;
				if (!(error instanceof CormakError) || !error.transient || failures >= 5) throw error;
				nextDelay = backoff(error, failures++, intervalMs);
			}
		}
		this.signal?.throwIfAborted();
		return { ...(last ?? { generation_id: id }), timed_out: true };
	}

	async download(id: string): Promise<{ job: Job; bytes: Buffer; fileName: string }> {
		for (let refresh = 0; refresh < 2; refresh++) {
			const job = await this.status(id);
			const url = signedAsset(job.download_url);
			if (!url) throw new CormakError('download_not_ready');
			const result = await attempt(() =>
				this.retry((signal) => this.getAsset(url, signal), 95_000),
			);
			if (result.ok) {
				const fileName = url.pathname.split('/').at(-1);
				return {
					job,
					bytes: result.value,
					fileName:
						fileName && /^[a-z0-9][a-z0-9_.-]{0,110}\.glb$/i.test(fileName)
							? fileName
							: `cormak-${id}.glb`,
				};
			}
			const { error } = result;
			if (
				refresh ||
				!(error instanceof CormakError) ||
				![401, 403, 404].includes(error.httpStatus)
			) {
				throw error;
			}
		}
		throw new CormakError('download_unavailable');
	}

	private async getAsset(url: URL, signal: AbortSignal): Promise<Buffer> {
		const response = await this.http(
			this.request,
			{
				url: url.href,
				method: 'GET',
				encoding: 'arraybuffer',
				maxResponseBodyBytes: MAX_MODEL_BYTES,
				timeout: 90_000,
				headers: { Accept: GLB_MIME },
			},
			signal,
		);
		if (response.status !== 200) {
			throw new CormakError(
				'download_unavailable',
				response.status,
				retryAfterMs(response.retryAfter),
			);
		}
		const body = response.body;
		const bytes = Buffer.isBuffer(body)
			? body
			: body instanceof ArrayBuffer
				? Buffer.from(body)
				: undefined;
		if (
			!bytes ||
			bytes.length < 20 ||
			bytes.length > MAX_MODEL_BYTES ||
			Number(response.headers['content-length']) > MAX_MODEL_BYTES ||
			bytes.toString('ascii', 0, 4) !== 'glTF' ||
			bytes.readUInt32LE(4) !== 2 ||
			bytes.readUInt32LE(8) !== bytes.length
		) {
			throw new CormakError('invalid_glb');
		}
		return bytes;
	}
}

function isCount(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function joinSignals(...signals: Array<AbortSignal | undefined>): AbortSignal {
	return AbortSignal.any(signals.filter((signal): signal is AbortSignal => signal !== undefined));
}

function backoff(error: CormakError, failures: number, baseline: number): number {
	const exponential = Math.max(baseline, Math.min(60_000, baseline * 2 ** failures));
	return Math.max(error.retryAfterMs, exponential + Math.floor(Math.random() * 500));
}

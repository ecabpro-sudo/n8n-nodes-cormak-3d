import type { IDataObject } from 'n8n-workflow';

export const API_BASE = 'https://api.cormak.app/v1';
export const CREDENTIAL = 'cormak3dApi';
export const MODEL = 'meshy-7.1';
export const GLB_MIME = 'model/gltf-binary';
export const MAX_IMAGE_BYTES = 2_250_000;
export const MAX_BASE64_TOTAL = 10_000_000;
export const MAX_MODEL_BYTES = 100_000_000;

const KEY = /^ck_live_[a-f0-9]{64}$/i;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const ASSET_ORIGIN = 'https://csjjypcilykmdfiznjoc.supabase.co';

const messages: Record<string, string> = {
	missing_api_key: 'Select a Cormak API credential in this node.',
	invalid_api_key: 'Enter a valid Cormak API key from the Cormak API dashboard.',
	plan_required: 'The Cormak API requires a Pro, Business, or Elite plan.',
	account_unavailable: 'Check the status of your Cormak account.',
	ai_consent_required: 'Accept the AI processing terms in Cormak Settings before generating.',
	insufficient_credits: 'Add AI credits in Cormak or choose a lower quality.',
	daily_job_limit_reached:
		'This key reached its 24-hour generation limit. Check the Cormak API dashboard.',
	rate_limit_reached: 'Cormak is rate limiting requests. Wait before retrying.',
	quote_changed:
		'The credit cap is below the current quote. Check the price in List Models before changing the cap.',
	idempotency_conflict:
		'This request ID already has different inputs. Reuse the original inputs or assign a new ID for a new generation.',
	content_blocked: 'Cormak declined this input under its content policy.',
	unsafe_attachment: 'Cormak declined an image. Use a supported PNG, JPEG, or WebP file.',
	invalid_prompt: 'Check the prompt length and try again.',
	invalid_request_id: 'Provide a valid UUID as the request ID.',
	payload_too_large: 'Reduce the size or number of your reference images.',
	provider_unavailable: 'The Cormak 3D service is temporarily unavailable.',
	service_unavailable: 'Cormak is temporarily unavailable.',
	status_unavailable: 'Cormak could not check this generation. Retry with the same generation ID.',
	result_deleted: 'The cloud model was deleted. Use a previously saved copy.',
	result_unknown:
		'Cormak could not confirm the result. Check the original generation before starting a new one.',
	not_found: 'This generation was not found for this account.',
	connection:
		'Cormak could not be reached within the request budget. Check connectivity and try again.',
	protocol: 'Cormak returned an unexpected response. Check the API status and try again.',
	download_unavailable:
		'Cormak could not download the private GLB. Reopen the generation and try again.',
	download_not_ready:
		'A GLB is unavailable for this generation. Check its status before downloading.',
	invalid_glb: 'The model response is incomplete, exceeds 100 MB, or is not a GLB.',
};

export class CormakError extends Error {
	constructor(
		readonly code: string,
		readonly httpStatus = 0,
		readonly retryAfterMs = 0,
		detail?: string,
	) {
		super(
			detail ??
				(Object.hasOwn(messages, code)
					? messages[code]
					: 'Cormak could not complete this request.'),
		);
	}

	get transient() {
		return (
			this.code !== 'daily_job_limit_reached' &&
			(this.httpStatus === 429 ||
				[500, 502, 503, 504].includes(this.httpStatus) ||
				this.code === 'connection')
		);
	}
}

export function record(value: unknown): IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as IDataObject)
		: {};
}

export function apiError(status: number, body: unknown, retryAfter: unknown): CormakError {
	const candidate = record(record(body).error).code;
	const code =
		typeof candidate === 'string' && Object.hasOwn(messages, candidate)
			? candidate
			: ((
					{
						401: 'invalid_api_key',
						402: 'insufficient_credits',
						404: 'not_found',
						413: 'payload_too_large',
						429: 'rate_limit_reached',
						503: 'service_unavailable',
					} as Record<number, string>
				)[status] ?? 'request_failed');
	return new CormakError(code, status, retryAfterMs(retryAfter));
}

export function retryAfterMs(value: unknown, now = Date.now()): number {
	if (typeof value !== 'string' && typeof value !== 'number') return 0;
	const seconds = /^\d+(\.\d+)?$/.test(String(value).trim()) ? Number(value) : NaN;
	const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(String(value)) - now;
	return Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 0;
}

export function validateKey(value: unknown): string {
	if (typeof value !== 'string' || !value.trim()) throw new CormakError('missing_api_key');
	if (!KEY.test(value.trim())) throw new CormakError('invalid_api_key');
	return value.trim();
}

export function uuid(value: unknown, label: string): string {
	if (typeof value !== 'string' || !UUID.test(value.trim())) {
		throw inputError(`Enter a UUID for ${label}.`);
	}
	return value.trim().toLowerCase();
}

export function inputError(detail: string) {
	return new CormakError('invalid_input', 0, 0, detail);
}

export function integer(value: unknown, min: number, max: number, label: string): number {
	if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
		throw inputError(`${label} must be an integer from ${min} to ${max}.`);
	}
	return value;
}

export const qualities = ['basic', 'medium', 'high'] as const;
export type Quality = (typeof qualities)[number];

export function qualityOf(value: unknown): Quality {
	if (value === 'basic' || value === 'medium' || value === 'high') return value;
	throw inputError('Select Basic, Medium, or High quality.');
}

export function promptOf(value: unknown, image: boolean): string {
	const min = image ? 3 : 10;
	if (typeof value === 'string') {
		const prompt = value.trim();
		if ((image && !prompt) || (prompt.length >= min && prompt.length <= 600)) return prompt;
	}
	throw inputError(
		image
			? 'Enter a texture note of 3 to 600 characters or leave it blank.'
			: 'Enter a prompt of 10 to 600 characters.',
	);
}

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp';
export type Image = { mime_type: ImageMime; data: string };

export function imageType(bytes: Buffer): ImageMime {
	if (bytes.length >= 12) {
		if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
			return 'image/png';
		if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
		if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
			return 'image/webp';
	}
	throw inputError('Each reference must be a PNG, JPEG, or WebP image.');
}

export function signedAsset(value: unknown, thumbnail = false): URL | undefined {
	if (typeof value !== 'string' || value.length > 6000) return;
	try {
		const url = new URL(value);
		const suffix = thumbnail ? /\.(png|jpe?g|webp)$/i : /\.glb$/i;
		if (
			url.origin === ASSET_ORIGIN &&
			!url.username &&
			!url.password &&
			!url.hash &&
			/^\/storage\/v1\/object\/sign\/studio-models\/[a-zA-Z0-9_./-]+$/.test(url.pathname) &&
			url.pathname
				.split('/')
				.slice(6)
				.every((part) => part && part !== '.' && part !== '..') &&
			suffix.test(url.pathname) &&
			/^\?token=[A-Za-z0-9_.%-]+$/.test(url.search)
		)
			return url;
	} catch {
		return;
	}
	return undefined;
}

const statuses = {
	running: 'processing',
	complete: 'completed',
	failed: 'failed',
	unknown: 'unknown',
} as const;
export type ApiStatus = keyof typeof statuses;

export interface Job extends IDataObject {
	generation_id: string;
	request_id: string;
	model: string;
	status: (typeof statuses)[ApiStatus];
	api_status: ApiStatus;
	credits: number;
	credits_quoted: number;
	currency: 'ai_credits';
	created_at: string;
	finished_at: string | null;
	error: { code: string; message: string; refunded?: boolean } | null;
	download_url?: string;
}

export function parseJob(value: unknown): Job {
	const row = record(value);
	const { id, request_id, model, status, credits, credits_quoted, created_at, finished_at } = row;
	if (
		row.kind !== '3d' ||
		row.currency !== 'ai_credits' ||
		typeof id !== 'string' ||
		!UUID.test(id) ||
		typeof request_id !== 'string' ||
		!UUID.test(request_id) ||
		typeof model !== 'string' ||
		!/^[a-z\d.-]{1,60}$/i.test(model) ||
		typeof status !== 'string' ||
		!Object.hasOwn(statuses, status) ||
		typeof credits !== 'number' ||
		!Number.isSafeInteger(credits) ||
		credits < 0 ||
		typeof credits_quoted !== 'number' ||
		!Number.isSafeInteger(credits_quoted) ||
		credits_quoted < credits ||
		typeof created_at !== 'string' ||
		!Number.isFinite(Date.parse(created_at)) ||
		(finished_at != null &&
			(typeof finished_at !== 'string' || !Number.isFinite(Date.parse(finished_at))))
	) {
		throw new CormakError('protocol');
	}
	const api_status = status as ApiStatus;
	const error = record(row.error);
	const errorCode =
		typeof error.code === 'string' && Object.hasOwn(messages, error.code)
			? error.code
			: 'generation_failed';
	const output = record(row.output);
	const url =
		api_status === 'complete' && output.mime_type === GLB_MIME
			? signedAsset(output.url)
			: undefined;
	const thumbnail = url ? signedAsset(output.thumbnail_url, true) : undefined;
	return {
		generation_id: id.toLowerCase(),
		request_id: request_id.toLowerCase(),
		model,
		status: statuses[api_status],
		api_status,
		credits,
		credits_quoted,
		currency: 'ai_credits',
		created_at,
		finished_at: finished_at ?? null,
		error: row.error
			? {
					code: errorCode,
					message: new CormakError(errorCode).message,
					...(typeof error.refunded === 'boolean' ? { refunded: error.refunded } : {}),
				}
			: null,
		formats: api_status === 'complete' ? ['glb'] : [],
		...(typeof row.progress === 'number' && row.progress >= 0 && row.progress <= 100
			? { progress: row.progress }
			: {}),
		...(typeof row.poll_after_seconds === 'number' && row.poll_after_seconds > 0
			? { poll_after_seconds: row.poll_after_seconds }
			: {}),
		...(row.replay === true ? { replay: true } : {}),
		...(url ? { download_url: url.href, mime_type: GLB_MIME } : {}),
		...(url && typeof output.expires_in === 'number' ? { expires_in: output.expires_in } : {}),
		...(thumbnail ? { thumbnail_url: thumbnail.href } : {}),
	};
}

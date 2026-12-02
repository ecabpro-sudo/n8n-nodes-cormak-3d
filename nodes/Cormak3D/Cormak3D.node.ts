import {
	NodeConnectionTypes,
	NodeOperationError,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';

import { CormakApi } from './api';
import codex from './Cormak3D.node.json';
import { properties } from './properties';
import {
	CREDENTIAL,
	CormakError,
	GLB_MIME,
	inputError,
	integer,
	promptOf,
	qualityOf,
	record,
	uuid,
	validateKey,
} from './contract';
import { binaryField, readImages } from './images';

export class Cormak3D implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Cormak AI 3D Generator',
		name: 'cormak3D',
		icon: { light: 'file:cormak.light.svg', dark: 'file:cormak.svg' },
		codex,
		usableAsTool: true,
		group: ['transform'],
		version: 1,
		subtitle: '={{ $parameter["operation"] }}',
		description: 'Generate 3D models from text or images with Cormak',
		defaults: { name: 'Cormak AI 3D Generator' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: CREDENTIAL,
				required: true,
				displayOptions: {
					hide: { operation: ['listModels', 'quoteGeneration'] },
				},
			},
		],
		properties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		if (!items.length) return [[]];
		const operation = this.getNodeParameter('operation', 0);
		const signal = this.getExecutionCancelSignal();
		const call = (index: number) => executeItem(this, operation, index, signal);
		const results: INodeExecutionData[] = [];
		const concurrency =
			operation === 'waitForGeneration'
				? integer(this.getNodeParameter('pollConcurrency', 0, 1), 1, 5, 'Concurrent polls')
				: 1;
		for (let i = 0; i < items.length; i += concurrency) {
			signal?.throwIfAborted();
			const batch = items.slice(i, i + concurrency).map((_, offset) => call(i + offset));
			results.push(...(await Promise.all(batch)));
		}
		return [results];
	}
}

async function executeItem(
	context: IExecuteFunctions,
	operation: unknown,
	index: number,
	signal?: AbortSignal,
): Promise<INodeExecutionData> {
	const node = context.getNode();
	const pairedItem = { item: index };
	const value = (name: string, fallback?: string | number) =>
		context.getNodeParameter(name, index, fallback);
	let generationId: string | undefined;
	let requestId: string | undefined;
	try {
		const api = new CormakApi(
			(options) => context.helpers.httpRequest(options),
			async (options) => {
				const credentials = await context.getCredentials(CREDENTIAL, index).catch(() => null);
				const key = validateKey(credentials?.apiKey);
				// The authenticated helper replaces abortSignal with the execution signal in n8n 2.50.
				return await context.helpers.httpRequest({
					...options,
					allowedDomains: 'api.cormak.app',
					headers: { ...options.headers, Authorization: 'Bearer ' + key },
				});
			},
			signal,
		);
		switch (operation) {
			case 'textTo3d':
			case 'imageTo3d': {
				const quality = qualityOf(value('quality'));
				const options = record(context.getNodeParameter('options', index, {}));
				const maxCredits = integer(
					options.maxCredits ?? { basic: 25, medium: 35, high: 50 }[quality],
					0,
					Number.MAX_SAFE_INTEGER,
					'Maximum AI credits',
				);
				requestId =
					options.requestId == null || options.requestId === ''
						? crypto.randomUUID()
						: uuid(options.requestId, 'request ID');
				const image = operation === 'imageTo3d';
				const prompt = promptOf(image ? value('textureNote', '') : value('prompt'), image);
				const job = await api.start({
					quality,
					request_id: requestId,
					expected_max_credits: maxCredits,
					...(image
						? {
								input_mode: 'photo',
								images: await readImages(context, index, value('binaryProperties', 'data')),
								...(prompt ? { prompt } : {}),
							}
						: { input_mode: 'prompt', prompt }),
				});
				return { json: job, pairedItem };
			}
			case 'listModels':
				return { json: await api.models(), pairedItem };
			case 'quoteGeneration':
				return { json: await api.quote(qualityOf(value('quality'))), pairedItem };
			case 'getCreditBalance':
				return { json: await api.account(), pairedItem };
			case 'getGeneration':
			case 'waitForGeneration':
			case 'downloadModel': {
				generationId = uuid(value('generationId'), 'generation ID');
				if (operation === 'getGeneration')
					return { json: await api.status(generationId), pairedItem };
				if (operation === 'waitForGeneration') {
					const interval = integer(value('pollInterval', 15), 10, 300, 'Polling interval');
					const max = integer(value('maxWait', 900), 10, 1800, 'Maximum wait');
					return { json: await api.wait(generationId, interval * 1000, max * 1000), pairedItem };
				}
				const output = binaryField(value('outputProperty', 'data'));
				const { job, bytes, fileName } = await api.download(generationId);
				const file = await context.helpers.prepareBinaryData(bytes, fileName, GLB_MIME);
				return { json: job, binary: { [output]: file }, pairedItem };
			}
			default:
				throw inputError('Select a supported Cormak operation.');
		}
	} catch (error) {
		signal?.throwIfAborted();
		const safe = error instanceof CormakError ? error : new CormakError('request_failed');
		const nodeError = new NodeOperationError(node, safe.message, { itemIndex: index });
		if (context.continueOnFail()) {
			return {
				json: {
					status: 'error',
					error: safe.message,
					code: safe.code,
					...(generationId ? { generation_id: generationId } : {}),
					...(requestId ? { request_id: requestId } : {}),
				},
				pairedItem,
				...(node.onError === 'continueErrorOutput' ? { error: nodeError } : {}),
			};
		}
		throw nodeError;
	}
}

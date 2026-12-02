import type { INodeProperties } from 'n8n-workflow';

const start = { show: { operation: ['textTo3d', 'imageTo3d'] } };
const image = { show: { operation: ['imageTo3d'] } };
const wait = { show: { operation: ['waitForGeneration'] } };

export const properties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'Download Model',
				value: 'downloadModel',
				action: 'Download a GLB model',
				description: 'Save a completed model as binary data',
			},
			{
				name: 'Get Credit Balance',
				value: 'getCreditBalance',
				action: 'Get the AI credit balance',
				description: 'Read credit balance and generation limits',
			},
			{
				name: 'Get Generation',
				value: 'getGeneration',
				action: 'Get a generation status and details',
				description: 'Read status, progress, credits, and the model URL',
			},
			{
				name: 'Image to 3D',
				value: 'imageTo3d',
				action: 'Start a 3D generation from images',
				description: 'Create a 3D job from up to four reference images',
			},
			{
				name: 'List Models',
				value: 'listModels',
				action: 'List 3D models',
				description: 'Get supported models, quality settings, and prices',
			},
			{
				name: 'Quote Generation',
				value: 'quoteGeneration',
				action: 'Quote the AI credits for a 3D generation',
				description: 'Get the maximum cost for the selected quality before discounts',
			},
			{
				name: 'Text to 3D',
				value: 'textTo3d',
				action: 'Start a 3D generation from text',
				description: 'Create a 3D job from a text prompt',
			},
			{
				name: 'Wait for Generation',
				value: 'waitForGeneration',
				action: 'Wait for a 3D generation',
				description: 'Poll a generation until a terminal status or the time limit',
			},
		],
		default: 'textTo3d',
	},
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 4 },
		displayOptions: { show: { operation: ['textTo3d'] } },
		default: '',
		required: true,
		placeholder: 'A white ceramic mug with a round handle',
		description: 'Describe the object, material, and shape in 10 to 600 characters',
	},
	{
		displayName: 'Input Binary Field(s)',
		name: 'binaryProperties',
		type: 'string',
		displayOptions: image,
		default: 'data',
		required: true,
		placeholder: 'front, side',
		description:
			'One to four comma-separated binary field names containing PNG, JPEG, or WebP images. Use HTTP Request in File mode for URLs.',
	},
	{
		displayName: 'Texture Note',
		name: 'textureNote',
		type: 'string',
		typeOptions: { rows: 2 },
		displayOptions: image,
		default: '',
		description: 'Optional texture guidance of 3 to 600 characters',
	},
	{
		displayName: 'Quality',
		name: 'quality',
		type: 'options',
		displayOptions: { show: { operation: ['textTo3d', 'imageTo3d', 'quoteGeneration'] } },
		options: [
			{ name: 'Basic (2K Texture)', value: 'basic' },
			{ name: 'High (8K Texture, PBR)', value: 'high' },
			{ name: 'Medium (4K Texture, PBR)', value: 'medium' },
		],
		default: 'basic',
		description: 'Meshy 7.1 generates a GLB using the selected texture quality',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: start,
		options: [
			{
				displayName: 'Maximum AI Credits',
				name: 'maxCredits',
				type: 'number',
				typeOptions: { minValue: 0, numberPrecision: 0 },
				default: 25,
				description:
					'Maximum allowed quote before discounts. The built-in limits are 25 for Basic, 35 for Medium, and 50 for High.',
			},
			{
				displayName: 'Request ID',
				name: 'requestId',
				type: 'string',
				default: '',
				placeholder: '9cc1947c-4513-46e6-8cb3-63e510ca4397',
				description:
					'Persist a UUID per asset and reuse it with the same inputs to prevent duplicate charges across executions',
			},
		],
	},
	{
		displayName: 'Generation ID',
		name: 'generationId',
		type: 'string',
		displayOptions: {
			show: { operation: ['getGeneration', 'waitForGeneration', 'downloadModel'] },
		},
		default: '={{ $json.generation_id }}',
		required: true,
		description: 'The generation ID returned by a start operation',
	},
	{
		displayName: 'Polling Interval (Seconds)',
		name: 'pollInterval',
		type: 'number',
		typeOptions: { minValue: 10, maxValue: 300, numberPrecision: 0 },
		displayOptions: wait,
		default: 15,
		description: 'Time between status checks while the generation is running',
	},
	{
		displayName: 'Maximum Wait (Seconds)',
		name: 'maxWait',
		type: 'number',
		typeOptions: { minValue: 10, maxValue: 1800, numberPrecision: 0 },
		displayOptions: wait,
		default: 900,
		description:
			'Maximum time per generation. A timeout returns the generation ID with timed_out set to true.',
	},
	{
		displayName: 'Concurrent Polls',
		name: 'pollConcurrency',
		type: 'number',
		noDataExpression: true,
		typeOptions: { minValue: 1, maxValue: 5, numberPrecision: 0 },
		displayOptions: wait,
		default: 1,
		description: 'Maximum number of incoming generation IDs to poll together',
	},
	{
		displayName: 'Put Output File in Field',
		name: 'outputProperty',
		type: 'string',
		displayOptions: { show: { operation: ['downloadModel'] } },
		default: 'data',
		required: true,
		description: 'Name of the binary field to write the GLB to',
	},
];

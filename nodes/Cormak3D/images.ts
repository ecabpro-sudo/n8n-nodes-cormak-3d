import type { IExecuteFunctions } from 'n8n-workflow';

import { MAX_BASE64_TOTAL, MAX_IMAGE_BYTES, imageType, inputError, type Image } from './contract';

export function binaryField(value: unknown): string {
	if (
		typeof value !== 'string' ||
		!/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,79}$/.test(value.trim()) ||
		['constructor', 'prototype', '__proto__'].includes(value.trim())
	) {
		throw inputError(
			'Enter a valid binary field name using letters, numbers, periods, hyphens, or underscores.',
		);
	}
	return value.trim();
}

export async function readImages(
	context: IExecuteFunctions,
	item: number,
	input: unknown,
): Promise<Image[]> {
	const fields = typeof input === 'string' ? input.split(',').map(binaryField) : [];
	if (!fields.length || fields.length > 4 || new Set(fields).size !== fields.length) {
		throw inputError('Provide one to four distinct binary fields containing images.');
	}

	let totalChars = 0;
	const images: Image[] = [];
	for (const field of fields) {
		const metadata = context.getInputData()[item]?.binary?.[field];
		if (!metadata)
			throw inputError(
				`Binary field "${field}" is missing. Use an upstream node that outputs a file.`,
			);
		let bytes: Buffer;
		if (metadata.id) {
			const stream = await context.helpers.getBinaryStream(metadata.id);
			const chunks: Buffer[] = [];
			let size = 0;
			for await (const chunk of stream as AsyncIterable<Buffer>) {
				context.getExecutionCancelSignal()?.throwIfAborted();
				size += chunk.length;
				if (size > MAX_IMAGE_BYTES) throw imageTooLarge();
				chunks.push(chunk);
			}
			bytes = Buffer.concat(chunks, size);
		} else {
			if (metadata.data.length > 3_000_000) throw imageTooLarge();
			bytes = await context.helpers.getBinaryDataBuffer(item, field);
		}
		if (bytes.length > MAX_IMAGE_BYTES) throw imageTooLarge();
		const mime_type = imageType(bytes);
		const data = bytes.toString('base64');
		totalChars += data.length;
		if (totalChars > MAX_BASE64_TOTAL)
			throw inputError(
				'Reference images exceed the combined limit of 10,000,000 base64 characters.',
			);
		images.push({ mime_type, data });
	}
	return images;
}

function imageTooLarge() {
	return inputError('Each reference image must be 2,250,000 bytes or smaller.');
}

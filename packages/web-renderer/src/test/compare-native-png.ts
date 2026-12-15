import {PNG} from 'pngjs';

export type NativePngComparison = {
	width: number;
	height: number;
	mismatchedPixels: number;
	maxChannelDelta: number;
	diff: string | null;
};

const emptyDiffs = new Map<string, string>();

export const compareNativePngs = (
	reference: string,
	actual: string,
	createDiff: boolean,
): NativePngComparison => {
	const expected = PNG.sync.read(Buffer.from(reference, 'base64'));
	const received = PNG.sync.read(Buffer.from(actual, 'base64'));
	if (
		expected.width !== received.width ||
		expected.height !== received.height
	) {
		throw new Error(
			`Dimensions differ: ${expected.width}x${expected.height} vs ${received.width}x${received.height}`,
		);
	}

	const pixels = new Map<string, number>();
	let mismatchedPixels = 0;
	let maxChannelDelta = 0;
	let diff: PNG | null = null;
	for (let offset = 0; offset < expected.data.length; offset += 4) {
		let differs = false;
		for (let channel = 0; channel < 4; channel++) {
			const delta = Math.abs(
				expected.data[offset + channel] - received.data[offset + channel],
			);
			if (delta !== 0) differs = true;
			maxChannelDelta = Math.max(maxChannelDelta, delta);
		}

		if (differs) {
			mismatchedPixels++;
			const x = (offset / 4) % expected.width;
			const y = Math.floor(offset / 4 / expected.width);
			const key = [
				Math.floor(x / 96),
				expected.data.slice(offset, offset + 4).toString('hex'),
				received.data.slice(offset, offset + 4).toString('hex'),
			].join('/');
			if (!pixels.has(key) && pixels.size < 10) console.log('POINT', x, y, key);
			pixels.set(key, (pixels.get(key) ?? 0) + 1);
			if (createDiff) {
				diff ??= new PNG({width: expected.width, height: expected.height});
				diff.data.set([255, 0, 255, 255], offset);
			}
		}
	}

	console.log(
		'MEASURE',
		expected.width,
		mismatchedPixels,
		JSON.stringify(Array.from(pixels).slice(0, 10)),
	);
	let encodedDiff: string | null = null;
	if (createDiff) {
		if (diff) encodedDiff = PNG.sync.write(diff).toString('base64');
		else {
			const key = `${expected.width}x${expected.height}`;
			if (!emptyDiffs.has(key))
				emptyDiffs.set(
					key,
					PNG.sync
						.write(new PNG({width: expected.width, height: expected.height}))
						.toString('base64'),
				);
			encodedDiff = emptyDiffs.get(key)!;
		}
	}

	return {
		width: expected.width,
		height: expected.height,
		mismatchedPixels,
		maxChannelDelta,
		diff: encodedDiff,
	};
};

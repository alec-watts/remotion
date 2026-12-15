import {test} from 'vitest';
import {page} from 'vitest/browser';
import {renderStillOnWeb} from '../render-still-on-web';
import {projectedInsets} from './fixtures/rounded-insets';
import {captureNativeReference} from './native-reference';
import '../symbol-dispose';
const composition = projectedInsets[1];
test('measure variants', async () => {
	await page.viewport(160, 160);
	const pixels = async (blob: Blob) => {
		const ctx = new OffscreenCanvas(160, 160).getContext('2d')!;
		ctx.drawImage(await createImageBitmap(blob), 0, 0);
		return ctx.getImageData(0, 0, 160, 160).data;
	};
	const a = await pixels(
		await captureNativeReference(composition, 0, {omitBackground: false}),
	);
	for (const mode of [
		'base',
		'direct',
		'cpu',
		'float',
		'rasterMask',
		'cpuMask',
		'parent',
		'copied',
		'isolated',
		'clipAlpha',
		'black',
		'white',
	]) {
		(globalThis as any).probe = mode;
		const b = await pixels(
			await (
				await renderStillOnWeb({
					composition,
					frame: 0,
					licenseKey: 'free-license',
					inputProps: {},
					allowHtmlInCanvas: false,
				})
			).blob({format: 'png'}),
		);
		const diffs = [];
		for (let i = 0; i < a.length; i += 4)
			if (
				a[i] !== b[i] ||
				a[i + 1] !== b[i + 1] ||
				a[i + 2] !== b[i + 2] ||
				a[i + 3] !== b[i + 3]
			)
				diffs.push([
					(i / 4) % 160,
					Math.floor(i / 640),
					...a.slice(i, i + 3),
					...b.slice(i, i + 3),
				]);
		console.log(
			'MEASURE',
			mode,
			diffs.length,
			JSON.stringify(diffs.slice(0, mode === 'base' ? 18 : 2)),
		);
	}
}, 45000);

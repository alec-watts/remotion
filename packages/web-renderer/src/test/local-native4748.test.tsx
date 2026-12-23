import {test} from 'vitest';
import '../symbol-dispose';
import {renderStillOnWeb} from '../render-still-on-web';
import {repeatingGradients as composition} from './fixtures/repeating-gradients';
import {captureNativeReference, countNativePixels} from './native-reference';
test('repeat', async () => {
	for (const frame of [0, 3]) {
		const diff = async (a: Blob, b: Blob) =>
			(await countNativePixels(a, b)).mismatchedPixels;
		const native = () =>
			captureNativeReference(composition, frame, {omitBackground: false});
		const paint = async () =>
			(
				await renderStillOnWeb({
					composition,
					frame,
					inputProps: {},
					licenseKey: 'free-license',
					allowHtmlInCanvas: false,
				})
			).blob({format: 'png'});
		const cold = await native();
		const ref = await native();
		const next = await native();
		console.log(
			'BASELINE',
			frame,
			await diff(cold, ref),
			await diff(ref, next),
		);
		for (const mode of [
			'direct',
			'rows',
			'columns',
			'single',
			'scale',
			'translate',
			'pattern',
			'viewport',
			'normal',
			'pixelated',
			'isolate',
			'layer',
			'opaque',
			'split',
			'split-layer',
			'srgb',
			'direct',
		]) {
			(window as any).probe = mode;
			const actual = await paint();
			const read = async (b: Blob) => {
				const img = await createImageBitmap(b);
				const c = new OffscreenCanvas(360, 240).getContext('2d')!;
				c.drawImage(img, 0, 0);
				img.close();
				return c.getImageData(0, 0, 360, 240).data;
			};
			const a = await read(ref),
				b = await read(actual);
			let above = 0,
				hits = 0,
				max = 0;
			const rows = new Map<number, number>();
			const cols = new Map<number, number>();
			for (let y = 0; y < 240; y++)
				for (let x = 0; x < 360; x++) {
					const k = (y * 360 + x) * 4;
					const d = Math.max(
						...[0, 1, 2, 3].map((i) => Math.abs(a[k + i] - b[k + i])),
					);
					if (!d) continue;
					if (hits < 2)
						console.log(
							'PAIR',
							frame,
							mode,
							x,
							y,
							a.slice(k, k + 4).join(','),
							b.slice(k, k + 4).join(','),
						);
					if (x < 186 || y < 126) above++;
					max = Math.max(max, d);
					hits++;
					rows.set(y, (rows.get(y) || 0) + 1);
					cols.set(x, (cols.get(x) || 0) + 1);
				}
			console.log(
				'SAMPLE',
				frame,
				mode,
				hits,
				max,
				above,
				JSON.stringify([...rows].slice(0, 5)),
				JSON.stringify([...cols].slice(0, 5)),
			);
		}
		console.log('AFTER', frame, await diff(ref, await native()));
	}
}, 90000);

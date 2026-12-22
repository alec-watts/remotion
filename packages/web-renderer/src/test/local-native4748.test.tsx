import {test} from 'vitest';
import '../symbol-dispose';
import {renderStillOnWeb} from '../render-still-on-web';
import {repeatingGradients as composition} from './fixtures/repeating-gradients';
import {captureNativeReference, countNativePixels} from './native-reference';
test('repeat', async () => {
	const mode = import.meta.env.VITE_SAMPLE_MODE,
		order = import.meta.env.VITE_ORDER;
	(window as any).probe = mode;
	for (const frame of [0, 1, 2, 3]) {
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
		const ref = await native();
		const actual = order === 'native-only' ? await native() : await paint();
		const next = await native();
		const again = await native();
		console.log(
			'CONTROL',
			order,
			frame,
			await diff(ref, actual),
			await diff(ref, next),
			await diff(ref, again),
			await diff(next, again),
		);
		const read = async (b: Blob) => {
			const img = await createImageBitmap(b);
			const c = new OffscreenCanvas(360, 240).getContext('2d')!;
			c.drawImage(img, 0, 0);
			img.close();
			return c.getImageData(0, 0, 360, 240).data;
		};
		const a = await read(ref),
			b = await read(actual);
		const signature = (pixels: Uint8ClampedArray) => {
			const stats = [];
			for (const oy of [126, 174])
				for (const ox of [186, 240, 294]) {
					let hash = 0,
						nearWhite = 0,
						white = 0;
					for (let y = oy; y < oy + 48; y++)
						for (let x = ox; x < ox + 54; x++) {
							const k = 4 * (y * 360 + x);
							const rgb =
								pixels[k] * 65536 + pixels[k + 1] * 256 + pixels[k + 2];
							if (rgb === 16777215) white++;
							else if (pixels[k] > 249) nearWhite++;
							hash = Math.imul(hash ^ rgb, 16777619) >>> 0;
						}
					stats.push([hash, white, nearWhite]);
				}
			return stats;
		};
		for (const [i, img] of [
			a,
			b,
			await read(next),
			await read(again),
		].entries())
			console.log('TILE', order, frame, i, JSON.stringify(signature(img)));

		const counts = new Map<string, number>();
		const q = [0, 0, 0, 0];
		for (let i = 0; i < a.length; i += 4) {
			const k = i / 4,
				x = k % 360,
				y = Math.floor(k / 360);
			const before = a.slice(i, i + 4).join(','),
				after = b.slice(i, i + 4).join(',');
			if (before === after) continue;
			const pair = before + '>' + after;
			counts.set(pair, (counts.get(pair) || 0) + 1);
			q[+(x >= 180) + 2 * +(y >= 120)]++;
		}
		console.log(
			'DELTA',
			mode,
			order,
			frame,
			q.join(','),
			JSON.stringify([...counts].sort((a, b) => b[1] - a[1]).slice(0, 4)),
		);

		console.log(
			'CHECK',
			mode,
			order,
			frame,
			await diff(ref, actual),
			await diff(ref, next),
			await diff(ref, again),
			await diff(actual, next),
		);
	}
}, 60000);

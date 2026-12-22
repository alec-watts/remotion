import {test} from 'vitest';
import '../symbol-dispose';
import {renderStillOnWeb} from '../render-still-on-web';
import {repeatingGradients as composition} from './fixtures/repeating-gradients';
import {captureNativeReference, countNativePixels} from './native-reference';
test('repeat', async () => {
	const mode = import.meta.env.VITE_SAMPLE_MODE,
		order = import.meta.env.VITE_ORDER;
	(window as any).probe = mode;
	for (const frame of [0, 1, 2]) {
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
		const first = order === 'export' ? await paint() : null;
		const ref = await native();
		const actual = first ?? (await paint());
		const next = await paint();
		const again = await native();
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

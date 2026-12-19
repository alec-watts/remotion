import {test} from 'vitest';
import '../symbol-dispose';
import {renderStillOnWeb} from '../render-still-on-web';
import {radialOrigin} from './fixtures/radial-origin';
import {repeatingGradients} from './fixtures/repeating-gradients';
import {captureNativeReference, countNativePixels} from './native-reference';
test('all', async () => {
	for (const composition of [repeatingGradients, radialOrigin]) {
		for (const frame of composition === radialOrigin
			? [0, 1, 2, 3]
			: [1, 2, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20]) {
			const ref = await captureNativeReference(composition, frame, {
				omitBackground: false,
			});
			const actual = await (
				await renderStillOnWeb({
					composition,
					frame,
					licenseKey: 'free-license',
					inputProps: {},
					allowHtmlInCanvas: false,
				})
			).blob({format: 'png'});
			console.log(
				'CHECK',
				composition.id,
				frame,
				(await countNativePixels(ref, actual)).mismatchedPixels,
			);
			for (const blob of [ref, actual]) {
				const r = new FileReader();
				r.readAsDataURL(blob);
				await new Promise((resolve) => (r.onload = resolve));
				console.log('SAMPLE', r.result);
			}
		}
	}
}, 60000);

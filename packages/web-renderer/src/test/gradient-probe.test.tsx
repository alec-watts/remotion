import {test, expect} from 'vitest';
import '../symbol-dispose';
import {renderStillOnWeb} from '../render-still-on-web';
import {makeNativeGrid} from './expect-native-pixels';
import {repeatingGradients} from './fixtures/repeating-gradients';
import {captureNativeReference, countNativePixels} from './native-reference';
test('compare native gradients', async () => {
	const composition = makeNativeGrid(
		{
			columns: 3,
			cases: [0, 3, 9].map((frame) => ({
				frame,
				composition: repeatingGradients,
			})),
		},
		'white',
	);
	const native = await captureNativeReference(composition, 0, {
		omitBackground: false,
	});
	let best = Infinity;
	for (const mode of 'baseline inline white black explicit reverse srgb-linear-test display-p3-test oklab-test lab-test srgb-test split size repeat single pad-186-126-1080-240 pad-0-0-1080-240 pad-186-126-360-240 pad-1-1-164-104 pad-10-10-200-132'.split(
		' ',
	)) {
		(window as any).probe = mode;
		try {
			const actual = await (
				await renderStillOnWeb({
					composition,
					frame: 0,
					licenseKey: 'free-license',
					inputProps: {},
					allowHtmlInCanvas: false,
				})
			).blob({format: 'png'});
			const n = (await countNativePixels(native, actual)).mismatchedPixels;
			console.log('PROBE', mode, n);
			best = Math.min(best, n);
		} catch (e) {
			console.log('PROBE-ERROR', mode, String(e).slice(0, 120));
		}
	}

	expect(best).toBe(0);
}, 60000);

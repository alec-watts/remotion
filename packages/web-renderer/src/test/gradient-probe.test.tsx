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
	for (const mode of 'normal:normal normal:explicit normal:reverse normal:shift normal:double normal:extend normal:percent explicit:normal explicit:explicit explicit:reverse reverse:normal reverse:explicit reverse:reverse shift:normal shift:shift double:normal double:double extend:normal extend:extend percent:normal percent:percent'.split(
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

import {test} from 'vitest';
import {renderStillOnWeb} from '../render-still-on-web';
import '../symbol-dispose';
import {expectExactPixels} from './expect-native-pixels';
import {repeatingGradients as composition} from './fixtures/repeating-gradients';
import {captureNativeReference} from './native-reference';

test.each([0, 1, 2, 3])(
	'paints repeating linear, radial and conic backgrounds at frame %i',
	async (frame) => {
		const render = async () =>
			(
				await renderStillOnWeb({
					composition,
					frame,
					inputProps: {},
					licenseKey: 'free-license',
					allowHtmlInCanvas: false,
				})
			).blob({format: 'png'});
		// WebKit can switch tile sampling after its first accelerated paint.
		// Compare the first export and redraw against the same native frame.
		const first = await render();
		const reference = await captureNativeReference(composition, frame, {
			omitBackground: false,
		});
		await expectExactPixels(composition, reference, first);
		await expectExactPixels(composition, reference, await render());
	},
);

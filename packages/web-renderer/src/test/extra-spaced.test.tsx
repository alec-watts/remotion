import {AbsoluteFill} from 'remotion';
import {test} from 'vitest';
import {renderStillOnWeb} from '../render-still-on-web';
import '../symbol-dispose';
import {makeNativeGrid} from './expect-native-pixels';
import {repeatingGradients} from './fixtures/repeating-gradients';
import {captureNativeReference, compareNativePixels} from './native-reference';
test('spaced sampling', async () => {
	for (const n of [1, 2, 3]) {
		const composition = makeNativeGrid(
			{
				columns: 3,
				cases: [53, 53.5, 54, 54.25, 38, 38.5].map((w, i) => ({
					frame: 0,
					composition: {
						...repeatingGradients,
						width: 166,
						height: 109,
						id: 'spaced-' + i,
						component: () => (
							<AbsoluteFill
								style={{
									backgroundColor: '#263c61',
									backgroundImage: [90, 0, 45]
										.slice(0, n)
										.map(
											(angle) =>
												'repeating-linear-gradient(' +
												angle +
												'deg, #fff 0 3px, transparent 3px 12px)',
										)
										.join(','),
									backgroundRepeat: 'space',
									backgroundPosition: '5px 2px',
									backgroundSize: w + 'px ' + w + 'px',
								}}
							/>
						),
					},
				})),
			},
			'white',
		);
		const render = async () =>
			(
				await renderStillOnWeb({
					composition,
					frame: 0,
					inputProps: {},
					licenseKey: 'free-license',
					allowHtmlInCanvas: false,
				})
			).blob({format: 'png'});
		const a = await render();
		const b = await captureNativeReference(composition, 0, {
			omitBackground: false,
		});
		const c = await render();
		console.log(
			'TILE',
			n,
			(await compareNativePixels(b, a)).mismatchedPixels,
			(await compareNativePixels(b, c)).mismatchedPixels,
		);
	}
}, 30000);

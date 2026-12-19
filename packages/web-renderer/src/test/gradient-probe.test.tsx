import {test, expect} from 'vitest';
import '../symbol-dispose';
import {renderStillOnWeb} from '../render-still-on-web';
import {repeatingGradients} from './fixtures/repeating-gradients';
import {captureNativeReference, countNativePixels} from './native-reference';
test('spaced gradient sizes', async () => {
	for (const [size, period, span] of [
		[54, 12, 3],
		[54, 10, 3],
		[54, 16, 4],
		[48, 12, 3],
		[50, 12, 3],
		[42, 12, 3],
		[36, 8, 2],
		[30, 12, 3],
		[18, 12, 3],
		[45, 10, 3],
		[63, 14, 5],
		[64, 12, 3],
		[54, 12, 5],
		[54, 12, 6],
		[55, 12, 3],
		[53, 12, 3],
		[60, 16, 4],
		[72, 16, 4],
		[40, 16, 4],
		[54, 8, 2],
	]) {
		if (size !== 54 || period !== 12 || span !== 3) continue;
		for (const color of ['white', 'rgb(253,115,50)']) {
			const composition = {
				...repeatingGradients,
				width: 3 * size,
				height: size + 5,
				component: () => (
					<div
						style={{
							width: '100%',
							height: '100%',
							backgroundColor: '#263c61',
							backgroundImage: [90, 0]
								.map(
									(deg) =>
										'repeating-linear-gradient(' +
										deg +
										'deg,' +
										color +
										' 0 ' +
										span +
										'px, transparent ' +
										span +
										'px ' +
										period +
										'px)',
								)
								.join(','),
							backgroundSize: size + 'px ' + size + 'px',
							backgroundPosition: '5px 2px',
							backgroundRepeat: 'space',
						}}
					/>
				),
			};
			const native = await captureNativeReference(composition, 0, {
				omitBackground: false,
			});
			const counts = [];
			for (const mode of 'normal keywords relative default gray will visible origin wrapper noColor stroke vertical repeatY svgfilter backdrop bitmap bitmap2 float desync pattern pattern2 clip invert natural'.split(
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
					const count = (await countNativePixels(native, actual))
						.mismatchedPixels;
					counts.push(count);
					console.log('PROBE', color, mode, count);
				} catch (e) {
					console.log('ERROR', mode, String(e).slice(0, 100));
				}
			}
			console.log('PROBE', size, period, span, color, counts.join(' '));
			if (color !== 'white') expect(Math.min(...counts)).toBe(0);
		}
	}
}, 120000);

import {test} from 'vitest';
import '../symbol-dispose';
import {renderStillOnWeb} from '../render-still-on-web';
import {makeNativeGrid} from './expect-native-pixels';
import {repeatingGradients} from './fixtures/repeating-gradients';
import {captureNativeReference, countNativePixels} from './native-reference';

const border = {
	...repeatingGradients,
	id: 'border',
	width: 144,
	height: 124,
	component: () => (
		<div style={{position: 'absolute', inset: 0, backgroundColor: 'white'}}>
			<div
				style={{
					width: 120,
					height: 100,
					filter: 'opacity(0.5)',
					backgroundImage:
						'repeating-linear-gradient(90deg,red 0 20px,blue 20px 40px)',
					border: '10px solid lime',
				}}
			/>
		</div>
	),
};
const grid = makeNativeGrid(
	{
		columns: 3,
		cases: [0, 3, 9].map((frame) => ({composition: repeatingGradients, frame})),
	},
	'white',
);
const diff = async (a: Blob, b: Blob) =>
	(await countNativePixels(a, b)).mismatchedPixels;
test('repeat', async () => {
	const mode = import.meta.env.VITE_SAMPLE_MODE ?? 'native';
	for (const composition of mode.endsWith('2')
		? [border, grid]
		: [grid, border]) {
		const reference = () =>
			captureNativeReference(composition, 0, {omitBackground: false});
		const output = async () =>
			(
				await renderStillOnWeb({
					composition,
					frame: 0,
					inputProps: {},
					licenseKey: 'free-license',
					allowHtmlInCanvas: false,
				})
			).blob({format: 'png'});
		if (composition === border) continue;
		const refs = [await reference(), await reference(), await reference()];
		console.log(
			'CHECK native',
			await diff(refs[0], refs[1]),
			await diff(refs[1], refs[2]),
		);
		for (const probe of [
			'',
			'stack',
			'isolated',
			'separate',
			'composite',
			'opaque',
			'split',
			'direct',
			'readback',
		]) {
			(window as any).layerProbe = probe;
			const actual = await output();
			console.log(
				'CHECK',
				probe || 'base',
				await diff(refs[0], actual),
				await diff(refs[1], actual),
				await diff(refs[2], actual),
			);
		}
	}
}, 60000);

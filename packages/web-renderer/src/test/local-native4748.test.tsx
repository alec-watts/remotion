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
	const mode = import.meta.env.VITE_SAMPLE_MODE;
	for (const composition of mode === 'border'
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
		let firstRef: Blob | undefined, firstOut: Blob | undefined;
		if (mode === 'export') firstOut = await output();
		if (mode === 'native') firstRef = await reference();
		if (mode === 'settle') await new Promise((r) => setTimeout(r, 1500));
		for (let i = 0; i < 4; i++) {
			const a = await reference();
			const b = await output();
			if (i < 2) {
				for (const image of [a, b]) {
					const reader = new FileReader();
					reader.readAsDataURL(image);
					await new Promise((r) => (reader.onload = r));
					console.log('IMAGE', composition.id, i, reader.result);
				}
			}
			firstRef ??= a;
			firstOut ??= b;
			console.log(
				'CHECK',
				composition.id,
				i,
				await diff(firstRef, a),
				await diff(firstOut, b),
				await diff(a, b),
			);
		}
	}
}, 60000);

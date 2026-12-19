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
		const captures: Blob[] = [];
		const run = (i: number) => (i % 2 === 0 ? reference() : output());
		for (let i = 0; i < 6; i++) {
			const image = await run(i);
			captures.push(image);
			const reader = new FileReader();
			reader.readAsDataURL(image);
			await new Promise((r) => (reader.onload = r));
			console.log('IMAGE', composition.id, i, reader.result);
			console.log(
				'CHECK',
				composition.id,
				i,
				await diff(captures[0], image),
				await diff(captures[Math.max(0, i - 1)], image),
			);
		}
	}
}, 60000);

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
			'ctx-read',
			'ctx-read-opaque',
			'ctx-read-html',
			'ctx-read-html-opaque',
			'ctx-read-atop',
			'ctx-atop',
			'ctx-reverse',
			'ctx-read-reverse',
			'ctx-read-pattern',
			'ctx-pattern',
			'ctx-read-data',
			'ctx-read-direct',
			'ctx-read-html-direct',
		]) {
			(window as any).layerProbe = probe;
			const actual = await output();
			if (!probe || probe === 'planes') {
				for (const [name, out] of [
					['first', refs[0]],
					['stable', refs[1]],
					['actual', actual],
				] as const) {
					const ctx = new OffscreenCanvas(
						composition.width,
						composition.height,
					).getContext('2d')!;
					ctx.drawImage(await createImageBitmap(out), 0, 0);
					console.log(
						'CHECK samples',
						name,
						[198, 199, 200, 201, 210, 212, 222, 224, 234, 236, 246, 248]
							.map((x) =>
								[132, 133, 134, 135, 143, 144, 145]
									.map((y) => ctx.getImageData(x, y, 1, 1).data.join(','))
									.join('/'),
							)
							.join('|'),
					);
				}
			}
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

import {test} from 'vitest';
import {renderStillOnWeb} from '../render-still-on-web';
import '../symbol-dispose';
import {captureNativeReference} from './native-reference';
for (const kind of [
	'white',
	'black',
	'#666',
	'#1454dd',
	'#fefefe',
	'#010101',
	'#9a34ff',
]) {
	test(kind, async () => {
		const composition = {
			id: 'Opacity',
			width: 160,
			height: 160,
			fps: 30,
			durationInFrames: 1,
			component: () => (
				<div style={{position: 'absolute', inset: 0, background: kind}}>
					{Array.from({length: 100}, (_, i) => {
						const color = [
							'blue',
							'black',
							'red',
							'white',
							'green',
							'#1454dd',
							'#020202',
							'#030303',
							'#fefefe',
							'#ddd',
						][i % 10];
						const alpha = [0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.9][
							Math.floor(i / 10)
						];
						return (
							<div
								key={i}
								style={{
									position: 'absolute',
									left: (i % 10) * 16,
									top: Math.floor(i / 10) * 16,
									width: 16,
									height: 16,
									opacity: alpha,
									background: color,
									willChange: undefined,
									visibility: kind === 'hidden' ? 'hidden' : undefined,
								}}
							>
								{false && (
									<div
										style={{
											width: 16,
											height: 16,
											visibility: 'visible',
											background: color,
											opacity: kind === 'nested' ? 0.5 : 1,
										}}
									/>
								)}
							</div>
						);
					})}
				</div>
			),
		};
		const ref = await captureNativeReference(composition, 0, {
			omitBackground: false,
		});

		const native = new OffscreenCanvas(160, 160).getContext('2d')!;
		native.drawImage(await createImageBitmap(ref), 0, 0);
		const r = native.getImageData(0, 0, 160, 160).data;
		const blob = await (
			await renderStillOnWeb({
				composition,
				frame: 0,
				licenseKey: 'free-license',
				inputProps: {},
				allowHtmlInCanvas: false,
			})
		).blob({format: 'png'});
		native.drawImage(await createImageBitmap(blob), 0, 0);
		const before = native.getImageData(0, 0, 160, 160).data;
		for (const [tag, data] of [
			['REF', r],
			['BASE', before],
		] as const)
			console.log(
				'VALUES',
				kind,
				tag,
				Array.from({length: 100}, (_, i) => {
					const offset = 4 * (16 * (i % 10) + 160 * 16 * Math.floor(i / 10));
					return Array.from(data.slice(offset, offset + 3))
						.map((x) => x.toString(16).padStart(2, '0'))
						.join('');
				}).join('.'),
			);
		let results = [];
		for (const mode of [
			'global',
			'rgba',
			'globalcpu',
			'rgbacpu',
			'floor',
			'float',
		]) {
			const ctx = new OffscreenCanvas(160, 160).getContext('2d', {
				willReadFrequently: mode.endsWith('cpu'),
			})!;
			ctx.fillStyle = kind;
			ctx.fillRect(0, 0, 160, 160);
			for (let i = 0; i < 100; i++) {
				const color = [
					'blue',
					'black',
					'red',
					'white',
					'green',
					'#1454dd',
					'#020202',
					'#030303',
					'#fefefe',
					'#ddd',
				][i % 10];
				const alpha = [0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.9][
					Math.floor(i / 10)
				];

				ctx.fillStyle = color;
				let hex = ctx.fillStyle;
				if (mode.startsWith('global')) ctx.globalAlpha = alpha;
				else if (mode === 'floor')
					ctx.globalAlpha = Math.floor(alpha * 255) / 255;
				else if (mode === 'float')
					ctx.fillStyle =
						'color(srgb ' +
						[1, 3, 5]
							.map((x) => parseInt(hex.slice(x, x + 2), 16) / 255)
							.join(' ') +
						' / ' +
						alpha +
						')';
				else
					ctx.fillStyle =
						'rgb(' +
						[1, 3, 5].map((x) => parseInt(hex.slice(x, x + 2), 16)).join(' ') +
						' / ' +
						alpha +
						')';
				ctx.fillRect((i % 10) * 16, Math.floor(i / 10) * 16, 16, 16);
			}
			const a = ctx.getImageData(0, 0, 160, 160).data;
			let n = 0;
			for (let j = 0; j < a.length; j += 4)
				if (a[j] !== r[j] || a[j + 1] !== r[j + 1] || a[j + 2] !== r[j + 2])
					n++;
			results.push(n / 256 + ':' + a[64 * 160 * 4]);
		}
		console.log(
			'PIX',
			kind,
			r.slice(64 * 160 * 4, 64 * 160 * 4 + 4).join(),
			'EDGE',
			kind,
			results.join('/'),
		);
	});
}

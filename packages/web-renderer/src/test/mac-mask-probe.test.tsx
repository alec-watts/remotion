import {AbsoluteFill} from 'remotion';
import {expect, test} from 'vitest';
import {server} from 'vitest/browser';
import '../symbol-dispose';
import {renderStillOnWeb} from '../render-still-on-web';
import {rasterMask} from './fixtures/mask-image-url-sizing';
import {captureNativeReference, countNativePixels} from './native-reference';
test('compare clipped masks', async () => {
	for (const [label, op] of Object.entries({
		mixed: 'source-in, destination-out',
		four: 'source-in, destination-out, source-in',
		two: 'source-in, source-in',
		dest: 'destination-out',
		xor: 'xor',
		over: 'source-over',
		copy: 'copy',
		reverse: 'destination-out,source-in',
	})) {
		const fixture = {
			component: () => (
				<AbsoluteFill style={{backgroundColor: 'white'}}>
					{['none', 'inset(2px round 4px)'].map((clipPath, index) => (
						<div
							key={clipPath}
							style={{
								position: 'absolute',
								left: index * 64,
								width: 64,
								height: 64,
								clipPath,
							}}
						>
							<AbsoluteFill
								style={{
									backgroundColor: 'red',
									maskImage:
										'linear-gradient(90deg, black 75%, transparent 75%), linear-gradient(black 50%, transparent 50%), linear-gradient(90deg, transparent 25%, black 25%)',
									WebkitMaskComposite: op,
								}}
							/>
						</div>
					))}
				</AbsoluteFill>
			),
			id: 'mixed-legacy-mask',
			width: 128,
			height: 64,
			fps: 30,
			durationInFrames: 1,
		};
		const reference = await captureNativeReference(fixture);
		const actual = await (
			await renderStillOnWeb({
				composition: fixture,
				licenseKey: 'free-license',
				inputProps: {},
				frame: 0,
				allowHtmlInCanvas: false,
			})
		).blob({format: 'png'});
		for (const [name, img] of Object.entries({reference, actual})) {
			const bytes = new Uint8Array(await img.arrayBuffer());
			await server.commands.writeFile(
				'mask-results/' + label + '-' + name + '.png',
				btoa(String.fromCharCode(...bytes)),
				'base64',
			);
		}
		const probe = document.createElement('div');
		probe.style.setProperty('-webkit-mask-composite', op);
		document.body.append(probe);
		const css = getComputedStyle(probe);
		console.log(
			label,
			css.maskComposite,
			css.webkitMaskComposite,
			probe.style.cssText,
			(await countNativePixels(reference, actual)).mismatchedPixels,
		);
		probe.remove();
	}
});

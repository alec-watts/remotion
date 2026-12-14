import {expect, test} from 'vitest';
import {page} from 'vitest/browser';
import {renderStillOnWeb} from '../render-still-on-web';
import '../symbol-dispose';
import {manyLayers} from './fixtures/many-layers';
import {testImage} from './utils';

test('should render many layers efficiently', async () => {
	page.viewport(1080, 1080);
	const still = await renderStillOnWeb({
		licenseKey: 'free-license',
		composition: manyLayers,
		frame: 0,
		inputProps: {},
	});
	const blob = await still.blob({format: 'png'});
	const {internalState} = still;

	const bmp = await createImageBitmap(blob);
	const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
	ctx.drawImage(bmp, 0, 0);
	const rgba = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
	console.log(
		'METRICS',
		internalState.getDrawn3dPixels(),
		internalState.getPrecomposedTiles(),
		Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', rgba)))
			.map((v) => v.toString(16).padStart(2, '0'))
			.join(''),
	);
	await testImage({blob, testId: 'many layers'});
	expect(internalState.getDrawn3dPixels()).toBeGreaterThanOrEqual(1338680);
	expect(internalState.getDrawn3dPixels()).toBeLessThanOrEqual(2450963);
	expect(internalState.getPrecomposedTiles()).toBeGreaterThanOrEqual(16);
	expect(internalState.getPrecomposedTiles()).toBeLessThanOrEqual(19);
});

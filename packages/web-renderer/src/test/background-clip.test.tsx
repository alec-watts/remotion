import {test} from 'vitest';
import {page,server} from 'vitest/browser';
import {renderStillOnWeb} from '../render-still-on-web';
import '../symbol-dispose';
import {backgroundClipText} from './fixtures/text/background-clip-text';
import {testImage} from './utils';

test('should render background-clip: text', async () => {
	const render = async()=> await (
		await renderStillOnWeb({
			licenseKey: 'free-license',
			composition: backgroundClipText,
			frame: 0,
			inputProps: {},
		})
	).blob({format: 'png'});

	const blob=await render();
 const save=async(name:string,b:Blob)=>{
 let binary='';
 for(const byte of new Uint8Array(await b.arrayBuffer())) binary+=String.fromCharCode(byte);
 await server.commands.writeFile('clip-results/raw-'+name+'.png',btoa(binary),'base64');
 };
 await save('original',blob);
 await save('second',await render());
 await page.viewport(400,700);
 await save('viewport',await render());
 await page.viewport(1280,720);
 document.documentElement.dataset.snapGradient='1';
 await save('snapped',await render());
 delete document.documentElement.dataset.snapGradient;
 await testImage({
		blob,
		testId: 'background-clip-text',
		threshold: 0,
		allowedMismatchedPixelRatio: 0.03,
	});
});

test('should render background-clip: text (scaled)', async () => {
	await page.viewport(800, 1400);
	const blob = await (
		await renderStillOnWeb({
			licenseKey: 'free-license',
			composition: backgroundClipText,
			frame: 0,
			inputProps: {},
			scale: 2,
		})
	).blob({format: 'png'});

	await testImage({
		blob,
		testId: 'background-clip-text-scaled',
		threshold: 0,
		allowedMismatchedPixelRatio: 0.06,
	});
});

import {test} from 'vitest';
import {page} from 'vitest/browser';
import '../symbol-dispose';
import {renderStillOnWeb} from '../render-still-on-web';
import {captureNativeReference,countNativePixels} from './native-reference';
import {paragraphs} from './fixtures/text/paragraphs';
import {backgroundClipText} from './fixtures/text/background-clip-text';
test('measure',async()=>{for(const composition of [paragraphs,backgroundClipText]){
await page.viewport(composition.width,composition.height);
const reference=await captureNativeReference(composition,0,{omitBackground:composition===paragraphs});
const actual=await(await renderStillOnWeb({composition,frame:0,licenseKey:'free-license',inputProps:{},allowHtmlInCanvas:false})).blob({format:'png'});
const cmp=await countNativePixels(reference,actual);console.log('METRICS',composition.id,cmp.mismatchedPixels,cmp.maxChannelDelta);
}},60000);

import '../symbol-dispose';
import {test} from 'vitest';
import {page} from 'vitest/browser';
import {textDecoration,textDecorationStyles,textDecorationWavy} from './fixtures/text/text-decoration';
import {captureNativeReference,compareNativePixels} from './native-reference';
import {renderStillOnWeb} from '../render-still-on-web';
test('ink grid local',async()=>{
 for(const composition of [textDecoration,textDecorationStyles,textDecorationWavy]){
 await page.viewport(composition.width,composition.height);
 const reference=await captureNativeReference(composition,0,{omitBackground:false});
 const actual=await(await renderStillOnWeb({composition,frame:0,licenseKey:'free-license',inputProps:{},allowHtmlInCanvas:false})).blob({format:'png'});
 const cmp=await compareNativePixels(reference,actual);console.log('GRID',composition.id,cmp.mismatchedPixels,cmp.maxChannelDelta);
 }
},30000)

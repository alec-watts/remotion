import {AbsoluteFill,useCurrentFrame} from 'remotion';
import {test} from 'vitest';
import {page} from 'vitest/browser';
import '../symbol-dispose';
import {renderStillOnWeb} from '../render-still-on-web';
import {captureNativeReference,compareNativePixels} from './native-reference';
const labels=['playing jazz','gyp (question?)','Fly high','שלום (עולם)','Hello (world)','جمعية (2026)','Typography today','abc (אבג) xyz','Hello world','jumping joy'];
const cases=(['solid','double','dashed','dotted','wavy'] as const).flatMap(line=>labels.map(text=>({line,text})));
const Scene=()=>{
 const frame=useCurrentFrame(), {line,text}=cases[frame];
 return <AbsoluteFill style={{backgroundColor:'white',font:'32px/48px Arial',color:'#213345'}}><div dir={[3,4,5].includes(frame%10)?'rtl':'ltr'} style={{width:560,textDecorationLine:'underline',textDecorationStyle:line}}>{text}</div></AbsoluteFill>
};
const composition={component:Scene,id:'caption-case',width:600,height:110,fps:30,durationInFrames:cases.length} as const;
test('ink matrix',async()=>{
 await page.viewport(600,110);
 for(let frame=0;frame<cases.length;frame++){
 const reference=await captureNativeReference(composition,frame,{omitBackground:false});
 const actual=await (await renderStillOnWeb({composition,frame,licenseKey:'free-license',inputProps:{},allowHtmlInCanvas:false})).blob({format:'png'});
 const cmp=await compareNativePixels(reference,actual);console.log('CASE',frame,cmp.mismatchedPixels,cmp.maxChannelDelta);
 
 }
},60000);

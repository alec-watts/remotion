import {AbsoluteFill,useCurrentFrame} from 'remotion';
import {test} from 'vitest';
import {page} from 'vitest/browser';
import '../symbol-dispose';
import {renderStillOnWeb} from '../render-still-on-web';
import {captureNativeReference,countNativePixels} from './native-reference';
import {paragraphs} from './fixtures/text/paragraphs';
const texts=["What happens next? Watch the new trailer and find out. A story about friendship, trust, and second chances.", "We’ll be live in 5 minutes. Join us for the Q&A — today at 9:30 AM!", "AVATAR. To win, don't stop. Take a step forward, and keep moving!", "今天天气很好，我们一起去公园散步吧。今日はとても良い天気なので一緒に公園へ散歩に行きましょう。", "שלום עולם, איך אתם היום? משפט לדוגמה עם מספרים 1234. שלום עולם"];
const Scene=()=>{const i=useCurrentFrame();return <AbsoluteFill style={{backgroundColor:'white'}}><p style={{margin:0,width:i%2?331.5:330,marginLeft:14.25,marginTop:10.75,fontFamily:['Arial','Times New Roman','Helvetica'][Math.floor(i/5)%3],fontSize:i%2?23:24,lineHeight:1.2,textAlign:(['left','center','right','justify'] as const)[Math.floor(i/15)],direction:i%5===4?'rtl':'ltr',color:'#182045'}}>{texts[i%5]}</p></AbsoluteFill>};
const example={component:Scene,id:'paragraphs-grid',width:360,height:260,fps:30,durationInFrames:60} as const;
test('grid',async()=>{for(const composition of [paragraphs,example]){
await page.viewport(composition.width,composition.height);
for(let frame=0;frame<(composition===paragraphs?1:60);frame++){
const reference=await captureNativeReference(composition,frame,{omitBackground:composition===paragraphs});
const actual=await(await renderStillOnWeb({composition,frame,licenseKey:'free-license',inputProps:{},allowHtmlInCanvas:false})).blob({format:'png'});
const cmp=await countNativePixels(reference,actual);console.log('GRID',composition.id,frame,cmp.mismatchedPixels,cmp.maxChannelDelta);
}}},60000);

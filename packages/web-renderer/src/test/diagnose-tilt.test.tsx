import {test} from 'vitest';
import '../symbol-dispose';
import {renderFramesOnWeb} from '../render-still-on-web';
import {tiltedMask} from './fixtures/tilted-mask';
test('diagnostic',async()=>{
for(const mode of ['normal','outline','nomultisample','nodither','read','highprecision']){
 const proto=OffscreenCanvas.prototype as any,original=proto.getContext;
 proto.getContext=function(type:string,opts:any){
 const context=original.call(this,type,mode==='nomultisample'&&type==='webgl'?{...opts,antialias:false}:mode==='read'&&type==='2d'?{...opts,willReadFrequently:true}:opts);
 if(type==='webgl'&&mode==='nodither')context.disable(context.DITHER);
 if(type==='webgl'&&mode==='highprecision'){const shader=context.shaderSource.bind(context);context.shaderSource=(a:WebGLShader,b:string)=>shader(a,b.replaceAll('mediump','highp'));}
 return context;
 };
 const style=document.createElement('style');if(mode==='outline')style.textContent='div {outline:0px solid transparent !important}';document.head.appendChild(style);
 for(const start of [6,9,12]){
 const frames=[start,start+1,start+2];
 const results=await renderFramesOnWeb({composition:tiltedMask,allowHtmlInCanvas:false,frames,inputProps:{},licenseKey:'free-license'});
 const arrays:Uint8ClampedArray[]=[];
 for(const item of results){
 const blob=await item.blob({format:'png'});const image=await createImageBitmap(blob);const ctx=new OffscreenCanvas(320,180).getContext('2d')!;ctx.drawImage(image,0,0);arrays.push(ctx.getImageData(0,0,320,180).data);image.close()
 }
 console.log('CHECK',mode,start,arrays.slice(1).map(b=>{let diffs=[];for(let i=0;i<b.length;i++){if(arrays[0][i]!==b[i])diffs.push([i/4%320,Math.floor(i/1280),arrays[0][i],b[i]].join(','))}return diffs.length+':'+diffs.slice(0,3).join('/')}).join(' '));
 }
 proto.getContext=original;style.remove()
}
},90000)

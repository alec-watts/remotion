import {Freeze} from 'remotion';import {test} from 'vitest';
import '../symbol-dispose';
import {renderFramesOnWeb} from '../render-still-on-web';
import {tiltedMask} from './fixtures/tilted-mask';
test('diagnostic',async()=>{
for(const mode of ['normal','identical','outline','nomultisample','flush','preserve','fixed']){
 const proto=OffscreenCanvas.prototype as any,original=proto.getContext;
 proto.getContext=function(type:string,opts:any){
 const context=original.call(this,type,mode==='nomultisample'&&type==='webgl'?{...opts,antialias:false}:mode==='preserve'&&type==='webgl'?{...opts,preserveDrawingBuffer:true}:opts);
 if(type==='webgl'&&mode==='flush'){const draw=context.drawArrays.bind(context);context.drawArrays=(...args:unknown[])=>{draw(...args);context.finish()};}
 if(type==='webgl'&&mode==='fixed'){const shader=context.shaderSource.bind(context);context.shaderSource=(a:WebGLShader,b:string)=>shader(a,b.replace('texture2D(uTexture, vTexCoord)','texture2D(uTexture, floor(vTexCoord * 65536.0 + 0.5) / 65536.0)').replaceAll('mediump','highp'));}
 if(type==='webgl'&&mode==='highprecision'){const shader=context.shaderSource.bind(context);context.shaderSource=(a:WebGLShader,b:string)=>shader(a,b.replaceAll('mediump','highp'));}
 return context;
 };
 const style=document.createElement('style');if(mode==='outline')style.textContent='div {outline:0px solid transparent !important}';document.head.appendChild(style);
 for(const start of [6,9,12]){let fails=0;for(let k=0;k<8;k++){
 const frames=[start,start+1,start+2];
 const results=await renderFramesOnWeb({composition:mode==='identical'?{...tiltedMask,component:()=> <Freeze frame={start}><tiltedMask.component/></Freeze>}:tiltedMask,allowHtmlInCanvas:false,frames,inputProps:{},licenseKey:'free-license'});
 const arrays:Uint8ClampedArray[]=[];
 for(const item of results){
 const blob=await item.blob({format:'png'});const image=await createImageBitmap(blob);const ctx=new OffscreenCanvas(320,180).getContext('2d')!;ctx.drawImage(image,0,0);arrays.push(ctx.getImageData(0,0,320,180).data);image.close()
 }
 if(arrays.slice(1).some(b=>b.some((v,i)=>v!==arrays[0][i])))fails++;
 }
 console.log('CHECK',mode,start,fails)
 }
 proto.getContext=original;style.remove()
}
},90000)

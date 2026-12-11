import { expect, it, vi } from 'vitest';
import { drawFrame } from '../src/share/draw.js';
import { prepareContent, contentAt } from '../src/share/content.js';
import { resolveVideoTheme } from '../src/share/videoTheme.js';
import { DEFAULT_SETTINGS } from '../src/data/settings.js';
import { normaliseVideoExport } from '../src/share/options.js';
it('blurs only the pristine source, never the canvas with overlays', () => {
  const output={width:1080,height:1920}; const source={width:640,height:480};
  const calls:unknown[][]=[];
  const ctx=new Proxy({canvas:output,measureText:(s:string)=>({width:s.length*15}),drawImage:(...a:unknown[])=>calls.push(a)}, {get:(o,k)=>k in o?o[k as keyof typeof o]:vi.fn(),set:(o,k,v)=>{Reflect.set(o,k,v);return true;}});
  const p=prepareContent({id:'s',sessionId:'s',scramble:'R U',timeMs:14240,penalty:'OK',finishedAt:0});
  drawFrame(ctx as unknown as OffscreenCanvasRenderingContext2D,{source:source as unknown as CanvasImageSource,sourceWidth:640,sourceHeight:480,size:output,prepared:p,content:contentAt(p,500),theme:resolveVideoTheme(DEFAULT_SETTINGS,false),options:normaliseVideoExport(),endCard:false});
  expect(calls.length).toBeGreaterThan(2); expect(calls.every(c=>c[0]===source)).toBe(true);
});
it('draws a portrait crop without stretching landscape source frames',()=>{
  const output={width:1080,height:1920},source={width:1920,height:1080};const calls:unknown[][]=[];
  const ctx=new Proxy({canvas:output,measureText:(s:string)=>({width:s.length*15}),drawImage:(...a:unknown[])=>calls.push(a)}, {get:(o,k)=>k in o?o[k as keyof typeof o]:vi.fn(),set:(o,k,v)=>{Reflect.set(o,k,v);return true;}});
  const p=prepareContent({id:'s',sessionId:'s',scramble:'R U',timeMs:14240,penalty:'OK',finishedAt:0});
  const crop={x:.4208984375,y:.27,width:.158203125,height:.5};
  drawFrame(ctx as unknown as OffscreenCanvasRenderingContext2D,{source:source as unknown as CanvasImageSource,sourceWidth:1920,sourceHeight:1080,size:output,sourceCrop:crop,prepared:p,content:contentAt(p,500),theme:resolveVideoTheme(DEFAULT_SETTINGS,false),options:normaliseVideoExport(),endCard:false});
  const args=calls[0]!;
  expect(args.slice(1,5)).toEqual([crop.x*1920,crop.y*1080,crop.width*1920,crop.height*1080]);
  expect(args.slice(5)).toEqual([0,0,1080,1920]);
});
it('uses only the manually selected OBS inset pixels for fixed framing',()=>{
  const output={width:1920,height:1080},source={width:1920,height:1080};const calls:unknown[][]=[];
  const ctx=new Proxy({canvas:output,measureText:(s:string)=>({width:s.length*15}),drawImage:(...a:unknown[])=>calls.push(a)}, {get:(o,k)=>k in o?o[k as keyof typeof o]:vi.fn(),set:(o,k,v)=>{Reflect.set(o,k,v);return true;}});
  const p=prepareContent({id:'obs',sessionId:'s',scramble:'R U',timeMs:14240,penalty:'OK',finishedAt:0});
  const crop={x:.55,y:.2,width:.35,height:.6};
  drawFrame(ctx as unknown as OffscreenCanvasRenderingContext2D,{source:source as unknown as CanvasImageSource,sourceWidth:1920,sourceHeight:1080,size:output,sourceCrop:crop,prepared:p,content:contentAt(p,0),theme:resolveVideoTheme(DEFAULT_SETTINGS,false),options:normaliseVideoExport(),endCard:false});
  expect(calls[0]!.slice(1,5)).toEqual([1056,216,672,648]);
  expect(calls[0]!.slice(5,7)).toEqual([0,-385.7142857142858]);
  expect(calls[0]![7]).toBe(1920);expect(Number(calls[0]![8])).toBeCloseTo(1851.4285714285716);
});
it('uses a large grade to the right of the solve time on every results format',()=>{
  const source={width:640,height:480},rankArt={naturalWidth:300,naturalHeight:360};
  const p=prepareContent({id:'s',sessionId:'s',scramble:"R'",timeMs:14240,penalty:'OK',finishedAt:0,
    reconstruction:{source:'virtual',moves:[]}});
  p.reliability='solved';
  p.analysis={...p.analysis!,moveCount:1,tps:1,rotationCount:0,splits:[]};
  for(const size of [{width:1080,height:1920},{width:1080,height:1080},{width:1920,height:1080}]){
    let rankX=0,rankHeight=0,timeX=0,timeSize=0;
    const fake={canvas:size,font:'',measureText:(s:string)=>({width:s.length*15}),
      drawImage:(src:unknown,x:number,_y:number,_w:number,h:number)=>{if(src===rankArt){rankX=x;rankHeight=h;}},
      fillText:(value:string,x:number)=>{if(value==='14.24'){timeX=x;timeSize=Number(/([0-9]+)px/.exec(fake.font)?.[1]);}},
      createLinearGradient:()=>({addColorStop:vi.fn()})};
    const ctx=new Proxy(fake,{get:(o,k)=>k in o?o[k as keyof typeof o]:vi.fn()});
    drawFrame(ctx as unknown as OffscreenCanvasRenderingContext2D,{source:source as unknown as CanvasImageSource,
      sourceWidth:640,sourceHeight:480,size,prepared:p,content:contentAt(p,500),
      theme:resolveVideoTheme(DEFAULT_SETTINGS,false),options:normaliseVideoExport(),endCard:true,
      grade:{tier:'S',approximate:false} as import('../src/components/solve-grade.js').SolveGrade,
      rankArt:rankArt as HTMLImageElement});
    expect(timeX).toBeGreaterThan(0);
    expect(rankX).toBeGreaterThan(timeX);
    expect(rankHeight).toBeGreaterThan(timeSize);
  }
});

it('uses a showcase S on a solved archive only in Shorts mode and does not blur its source',()=>{
  const size={width:1080,height:1920},source={width:1920,height:1080},texts:string[]=[],draws:unknown[][]=[];
  const ctx=new Proxy({canvas:size,measureText:(value:string)=>({width:value.length*14}),
    createLinearGradient:()=>({addColorStop:vi.fn()}),fillText:(s:string)=>texts.push(s),drawImage:(...a:unknown[])=>draws.push(a)},
  {get:(o,k)=>k in o?o[k as keyof typeof o]:vi.fn(),set:(o,k,v)=>{Reflect.set(o,k,v);return true;}});
  const p=prepareContent({id:'s',sessionId:'s',scramble:"R'",timeMs:1500,penalty:'OK',finishedAt:0,
    reconstruction:{source:'archive',moves:[]}});
  p.reliability='solved';
  const base={source:source as unknown as CanvasImageSource,sourceWidth:1920,sourceHeight:1080,size,prepared:p,content:contentAt(p,500),theme:resolveVideoTheme(DEFAULT_SETTINGS,false)};
  const render=(options:ReturnType<typeof normaliseVideoExport>,endCard:boolean)=>drawFrame(ctx as unknown as OffscreenCanvasRenderingContext2D,{...base,options,endCard,shortsMetadata:{title:'Competition'},replay:!endCard});
  render(normaliseVideoExport({format:'shorts'}),false);
  expect(draws).toHaveLength(1);
  expect(draws[0]!.slice(-4)).toEqual([0,656.25,1080,607.5]);
  expect(texts).toContain('Competition');expect(texts).toContain('0.4×');
  texts.length=0;render(normaliseVideoExport({format:'shorts'}),true);expect(texts).toContain('S');
  texts.length=0;render(normaliseVideoExport({format:'standard'}),true);expect(texts).not.toContain('S');
  texts.length=0;render(normaliseVideoExport({format:'shorts',showcaseRank:false}),true);expect(texts).not.toContain('S');
});

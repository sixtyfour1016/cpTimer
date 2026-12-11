import { expect,it } from 'vitest';
import { cameraBoxTrack,boxAt,cropAtZoom,frameSourceCrop,mapBoxToCrop } from '../src/share/follow.js';
const obs=(tMs:number,cubeBox?:{x:number;y:number;w:number;h:number},cubeFound=true)=>({frame:tMs, tMs, cubeFound, sides:[], cubeBox} as any);
it('stores only ordered, finite normalised cube boxes from detector observations',()=>{
  expect(cameraBoxTrack([obs(300,{x:.7,y:.6,w:.1,h:.2}),obs(100,{x:.2,y:.3,w:.2,h:.2}),obs(200,undefined),obs(400,{x:NaN,y:.2,w:.1,h:.1})])).toEqual([
    {tMs:100,box:{x:.2,y:.3,w:.2,h:.2}},
    {tMs:300,box:{x:.7,y:.6,w:.1,h:.2}},
  ]);
});
it('interpolates tracked motion and holds only briefly across detector gaps',()=>{
  const track=cameraBoxTrack([obs(0,{x:.1,y:.2,w:.2,h:.2}),obs(200,{x:.5,y:.4,w:.2,h:.2})]);
  expect(boxAt(track,100)).toMatchObject({w:.2,h:.2});expect(boxAt(track,100)?.x).toBeCloseTo(.3);expect(boxAt(track,100)?.y).toBeCloseTo(.3);
  expect(boxAt(track,500)).toBeTruthy();
  expect(boxAt(track,2000)).toBeUndefined();
});
it('centres and clamps a user-selected zoom crop, leaving 1x as full frame',()=>{
  expect(cropAtZoom({x:.8,y:.8,w:.1,h:.1},1)).toEqual({x:0,y:0,width:1,height:1});
  expect(cropAtZoom({x:.45,y:.4,w:.1,h:.2},2)).toEqual({x:.25,y:.27,width:.5,height:.5});
  expect(cropAtZoom({x:.98,y:.98,w:.1,h:.1},2)).toEqual({x:.5,y:.5,width:.5,height:.5});
});
it('puts the followed cube in the clear band above the live overlays and caps obstructing zoom',()=>{
  const crop=cropAtZoom({x:.45,y:.4,w:.1,h:.2},2);
  expect(crop.y).toBeCloseTo(.27);
  const large=cropAtZoom({x:.4,y:.25,w:.2,h:.5},2.8);
  expect(large.height).toBeGreaterThan(1/2.8);
  const displayedCenter=(.25+.25-large.y)/large.height,displayedHeight=.5/large.height;
  expect(displayedCenter-displayedHeight/2).toBeGreaterThanOrEqual(.14);
  expect(displayedCenter+displayedHeight/2).toBeLessThanOrEqual(.79);
});
it('keeps a tracked crop at the output aspect ratio for landscape camera footage',()=>{
  const crop=cropAtZoom({x:.45,y:.4,w:.1,h:.2},2,16/9,9/16);
  expect((crop.width*(16/9))/crop.height).toBeCloseTo(9/16);
  expect(crop.x).toBeCloseTo(.5-crop.width/2);
});
it('keeps portrait source crops inside bounds when exporting landscape',()=>{
  const crop=cropAtZoom({x:.45,y:.4,w:.1,h:.2},2,9/16,16/9);
  expect(crop.x).toBeGreaterThanOrEqual(0);expect(crop.y).toBeGreaterThanOrEqual(0);
  expect(crop.x+crop.width).toBeLessThanOrEqual(1);expect(crop.y+crop.height).toBeLessThanOrEqual(1);
  expect((crop.width*(9/16))/crop.height).toBeCloseTo(16/9);
});
it('maps detector boxes from the full OBS scene into a manually cropped camera source once',()=>{
  const inset={x:.55,y:.2,width:.35,height:.6};
  expect(mapBoxToCrop({x:.62,y:.38,w:.07,h:.12},inset)).toMatchObject({y:.3,h:.2});
  expect(mapBoxToCrop({x:.62,y:.38,w:.07,h:.12},inset)?.x).toBeCloseTo(.2);
  expect(mapBoxToCrop({x:.62,y:.38,w:.07,h:.12},inset)?.w).toBeCloseTo(.2);
  expect(frameSourceCrop({x:.62,y:.38,w:.07,h:.12},inset,false,2,16/9,16/9)).toEqual(inset);
});
it('follows a cube inside the selected inset without escaping or double-applying the source crop',()=>{
  const inset={x:.55,y:.2,width:.35,height:.6};
  const box={x:.62,y:.38,w:.07,h:.12};
  const crop=frameSourceCrop(box,inset,true,2,16/9,16/9)!;
  const mapped=mapBoxToCrop(box,inset)!;
  expect(crop.x).toBeGreaterThanOrEqual(inset.x);
  expect(crop.y).toBeGreaterThanOrEqual(inset.y);
  expect(crop.x+crop.width).toBeLessThanOrEqual(inset.x+inset.width);
  expect(crop.y+crop.height).toBeLessThanOrEqual(inset.y+inset.height);
  expect(crop.width*16/9/crop.height).toBeCloseTo(16/9);
  const localCrop={x:(crop.x-inset.x)/inset.width,y:(crop.y-inset.y)/inset.height,
    width:crop.width/inset.width,height:crop.height/inset.height};
  const expected=cropAtZoom(mapped,2,(16/9)*inset.width/inset.height,16/9);
  expect(localCrop.x).toBeCloseTo(expected.x);expect(localCrop.y).toBeCloseTo(expected.y);
  expect(localCrop.width).toBeCloseTo(expected.width);expect(localCrop.height).toBeCloseTo(expected.height);
});
it('falls back to the selected camera inset when its tracked box is stale or outside the crop',()=>{
  const inset={x:.55,y:.2,width:.35,height:.6};
  expect(frameSourceCrop(undefined,inset,true,2,16/9,16/9)).toEqual(inset);
  expect(frameSourceCrop({x:.05,y:.1,w:.1,h:.1},inset,true,2,16/9,16/9)).toEqual(inset);
});it('clips audio samples to the requested source window and rebases their timestamps',async()=>{
  const {audioSampleWindow}=await import('../src/share/audio.js');
  expect(audioSampleWindow(0.08,.02,.09,.1,48000)).toEqual({startFrame:480,endFrame:960,timestamp:0});
  expect(audioSampleWindow(.095,.02,.09,.1,48000)).toMatchObject({startFrame:0,endFrame:240});expect(audioSampleWindow(.095,.02,.09,.1,48000)?.timestamp).toBeCloseTo(.005);
  expect(audioSampleWindow(.03,.01,.09,.1,48000)).toBeNull();
});

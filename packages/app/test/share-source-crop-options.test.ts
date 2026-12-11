import { expect,it } from 'vitest';
import { normaliseVideoExport } from '../src/share/options.js';

it('keeps existing exports full-frame unless a valid source crop is enabled',()=>{
  expect(normaliseVideoExport().sourceCrop).toEqual({enabled:false,x:0,y:0,width:1,height:1});
  expect(normaliseVideoExport({sourceCrop:{enabled:true,x:.2,y:.1,width:.5,height:.7}}).sourceCrop)
    .toEqual({enabled:true,x:.2,y:.1,width:.5,height:.7});
});
it('clamps malformed manual source crop geometry inside the frame',()=>{
  const crop=normaliseVideoExport({sourceCrop:{enabled:true,x:.9,y:.8,width:.9,height:.9}}).sourceCrop;
  expect(crop).toMatchObject({enabled:true,x:.9,y:.8,width:.1});expect(crop.height).toBeCloseTo(.2);
});

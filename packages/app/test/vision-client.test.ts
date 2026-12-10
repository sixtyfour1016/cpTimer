import { afterEach, describe, expect, it, vi } from 'vitest';
import { VISION_URL, visionHealthy, visionStatus, visionReset, visionFrame, visionClipStart } from '../src/camera/visionClient.js';
afterEach(()=>vi.unstubAllGlobals());
describe('cpTimer vision cutover',()=>{
  it('uses the same-origin cpTimer service for live check, clips and calibration',async()=>{
    const request=vi.fn().mockImplementation(()=>Promise.resolve(new Response(JSON.stringify({id:'job',observations:[]}))));
    vi.stubGlobal('fetch',request);
    expect(VISION_URL).toBe('/api/cptimer-vision');
    expect(await visionHealthy()).toBe(true);
    await visionReset();await visionFrame(new Blob(),0);
    await visionClipStart(new Blob(),{startMs:0,stopMs:1000});await visionClipStart(new Blob(),{calibration:true});
    expect(request.mock.calls.map(x=>x[0])).toEqual(['health','reset','frame','clip','calibration'].map(x=>`/api/cptimer-vision/${x}`));
  });
  it('reports which execution provider the local model worker selected',async()=>{
    const status={ok:true,backend:'cptimer-models-cptimer-fitter',live:true,providers:{box:['CUDAExecutionProvider','CPUExecutionProvider'],stickers:['CUDAExecutionProvider','CPUExecutionProvider']}};
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify(status),{status:200})));
    expect(await visionStatus()).toEqual(status);
  });
});

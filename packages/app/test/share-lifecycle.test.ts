import { expect,it,vi } from 'vitest';
import { abortable } from '../src/share/lifecycle.js';
import { DEFAULT_SETTINGS } from '../src/data/settings.js';
import { normaliseVideoExport } from '../src/share/options.js';
import { patchExportOptions } from '../src/share/settings.js';
it('cancellation wins over a late asynchronous completion',async()=>{
  const controller=new AbortController();let finish!:(n:number)=>void;
  const work=new Promise<number>(resolve=>{finish=resolve;});
  const result=abortable(work,controller.signal);controller.abort();finish(1);
  await expect(result).rejects.toMatchObject({name:'AbortError'});
});
it('updates only the export field, preserving concurrent settings and unknown fields',()=>{
  const row={key:'app',value:{...DEFAULT_SETTINGS,appearance:{...DEFAULT_SETTINGS.appearance,themeId:'paper'},unrelated:'user edit',videoExport:normaliseVideoExport({logo:false})}};
  const update=vi.fn((fn:(r:typeof row)=>void)=>fn(row));
  patchExportOptions(update,{opacity:.7,logo:true});
  expect(row.value.unrelated).toBe('user edit');expect(row.value.appearance.themeId).toBe('paper');expect(row.value.videoExport).toMatchObject({opacity:.7,logo:true});
});

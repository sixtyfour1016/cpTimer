import { db,loadSettings } from '../data/db.js';
import type { Settings } from '../data/settings.js';
import { normaliseVideoExport,type VideoExportOptions } from './options.js';
/** The app holds a settings snapshot in React. A small export-only mirror prevents
 * its later full-row saves from forgetting these options, without changing frozen app code. */
const KEY='cptimer-videoExport';
export function patchExportOptions<T>(modify:(patch:(row:{value:Partial<Settings>})=>void)=>T,raw:unknown):T {
  const options=normaliseVideoExport(raw);
  return modify(row=>{row.value.videoExport=options;});
}
export async function readExportSettings():Promise<Settings> {
  const settings=await loadSettings();
  try{const saved=localStorage.getItem(KEY);if(saved)settings.videoExport=normaliseVideoExport(JSON.parse(saved));}catch{/* storage unavailable */}
  return settings;
}
export async function rememberExportOptions(options:VideoExportOptions):Promise<void> {
  try{localStorage.setItem(KEY,JSON.stringify(options));}catch{/* IndexedDB remains the primary store */}
  await db.transaction('rw',db.settings,async()=>{
    const count=await patchExportOptions(fn=>db.settings.where('key').equals('app').modify(fn),options);
    if(!count)await db.settings.put({key:'app',value:{videoExport:normaliseVideoExport(options)}});
  });
}

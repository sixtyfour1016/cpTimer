export const abortError=()=>new DOMException('Export cancelled','AbortError');
export function checkAbort(signal:AbortSignal):void { if(signal.aborted)throw abortError(); }
/** Abortable await, with rejection handlers retained on the underlying work. */
export function abortable<T>(work:Promise<T>,signal:AbortSignal):Promise<T> {
  checkAbort(signal);
  return new Promise((resolve,reject)=>{
    const abort=()=>{signal.removeEventListener('abort',abort);reject(abortError());};
    signal.addEventListener('abort',abort,{once:true});
    work.then(value=>{signal.removeEventListener('abort',abort);if(signal.aborted)reject(abortError());else resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});
  });
}
export function nextPaint(signal:AbortSignal):Promise<void> {
  checkAbort(signal);
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{cancelAnimationFrame(id);clearTimeout(timeout);signal.removeEventListener('abort',abort);};
    const abort=()=>{cleanup();reject(abortError());};
    const id=requestAnimationFrame(()=>{cleanup();resolve();});
    const timeout=setTimeout(()=>{cleanup();reject(new Error('Keep this tab visible while exporting the 3D cube.'));},15000);
    signal.addEventListener('abort',abort,{once:true});
  });
}

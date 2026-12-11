export interface Size { width:number; height:number }
export interface Box extends Size { x:number; y:number }
export const frameSize=(width:number,height:number):Size => width>height?{width:1920,height:1080}:width<height?{width:1080,height:1920}:{width:1080,height:1080};
export const exportFrameSize=(width:number,height:number,format?:'standard'|'shorts'):Size =>
  format==='shorts'?{width:1080,height:1920}:frameSize(width,height);
export function coverRect(sw:number,sh:number,w:number,h:number):Box {
  const scale=Math.max(w/sw,h/sh); return {x:(w-sw*scale)/2,y:(h-sh*scale)/2,width:sw*scale,height:sh*scale};
}
export function containRect(sw:number,sh:number,w:number,h:number):Box {
  const scale=Math.min(w/sw,h/sh);return {x:(w-sw*scale)/2,y:(h-sh*scale)/2,width:sw*scale,height:sh*scale};
}
export type Measure = (text:string,size:number)=>number;
/** Conservative monospace estimate; production supplies canvas metrics for the selected font. */
const estimate:Measure=(text,size)=>text.length*size*.66;
export function wrapText(text:string,width:number,size:number,measure:Measure=estimate):string[] {
  const lines:string[]=[]; let line='';
  for(const word of text.split(/\s+/).filter(Boolean)) {
    if(line && measure(`${line} ${word}`,size)>width) {lines.push(line);line='';}
    if(measure(word,size)>width) {
      for(const ch of word) { if(line && measure(line+ch,size)>width){lines.push(line);line='';} line+=ch; }
    } else line+=(line?' ':'')+word;
  }
  if(line) lines.push(line);
  return lines.length?lines:[''];
}
export function placeMoves(moves: readonly string[], width: number, size: number, measure: Measure) {
  let x=0, y=0;
  return moves.map(move=>{
    const advance=measure(move,size)+12;
    if(x>0 && x+advance>width){x=0;y+=size+8;}
    const position={x,y,width:advance}; x+=advance;
    return position;
  });
}
interface Identity { label:string; chips:readonly string[]; detail?:string }
export interface EndCardRow extends Identity { detail?:string; moves:readonly string[]; timeMs:number|null; turns:number|null; tps:number|null }
export function placeIdentity(row:Identity,width:number,size:number,measure:Measure) {
  const lines=wrapText(row.label,width,size,measure);
  let x=measure(lines.at(-1)!,size)+8, y=(lines.length-1)*(size+3);
  const chips=row.chips.map(color=>{
    if(x+22>width){x=0;y+=size+4;}
    const position={x,y:y+2,width:22,height:22,color}; x+=26;
    return position;
  });
  return {lines,chips,height:y+Math.max(size,24)};
}
export function layoutFrame(size:Size,moves:readonly string[],activeIndex:number,measure:Measure=estimate,identities:readonly Identity[]=[], measureUi:Measure=measure,inspectionLine=false,shorts=false,stepsSide:'right'|'left'|'above-camera'='right',cameraTop?:number) {
  const landscape=size.width>size.height, square=size.width===size.height,aboveCamera=!landscape&&stepsSide==='above-camera';
  const inset=shorts?82:28,identityWidth=shorts?172:190, moveX=24+identityWidth+16;
  const stepsWidth=landscape?760:size.width-inset*2;
  const movesWidth=shorts?stepsWidth-moveX-214:stepsWidth-48-190-84-32;
  const normalMaxHeight=shorts?632:landscape?size.height-80-(stepsSide==='left'?230:0):size.height/2-40;
  const maxHeight=aboveCamera?Math.min(normalMaxHeight,Math.max(0,(cameraTop??size.height)-676)):normalMaxHeight;
  const baseHeight=shorts?(inspectionLine?160:128):(inspectionLine?162:124);
  const heights=(font:number)=>moves.map((m,i)=>{
    const end=placeMoves(m.split(/\s+/).filter(Boolean),movesWidth,font,measure).at(-1);
    const identity=identities[i];
    const heading=identity&&(shorts?placeEndIdentity({...identity,moves:[],timeMs:null,turns:null,tps:null},identityWidth,font,measureUi):placeIdentity(identity,identityWidth,font,measureUi));
    const padding=shorts?12:24;
    return Math.max(shorts?42:76,(end?.y??0)+font+8+padding,(heading?.height??0)+padding);
  });
  let fontSize=shorts?26:28, rowHeights=heights(fontSize);
  while(baseHeight+rowHeights.reduce((s,n)=>s+n,0)>maxHeight && fontSize>22) rowHeights=heights(--fontSize);
  let visibleRows=moves.map((_,i)=>i);
  if(baseHeight+rowHeights.reduce((s,n)=>s+n,0)>maxHeight) {
    const center=Math.max(0,Math.min(moves.length-1,activeIndex));
    visibleRows=moves.length?[center]:[];
    let used=baseHeight+(rowHeights[center]??0);
    for(let d=1;d<moves.length;d++) for(const i of [center-d,center+d]) {
      if(i>=0&&i<moves.length&&used+rowHeights[i]!<=maxHeight) { visibleRows.push(i);used+=rowHeights[i]!; }
    }
    visibleRows.sort((a,b)=>a-b);
  }
  // Extremely long individual steps stay inside the panel; drawing clips its move area.
  rowHeights=rowHeights.map(h=>Math.min(h,maxHeight-baseHeight));
  const height=baseHeight+visibleRows.reduce((s,i)=>s+rowHeights[i]!,0);
  const steps:Box={x:landscape?(stepsSide==='left'?28:size.width-788):inset,y:aboveCamera?Math.max(660,(cameraTop??size.height)-16-height):landscape?(stepsSide==='left'?270:40):(shorts?1538:size.height-40)-height,width:stepsWidth,height:landscape?(stepsSide==='left'?size.height-310:size.height-80):height};
  const header:Box={x:inset,y:shorts?188:40,width:landscape?1080:size.width-inset*2,height:square?190:210};
  const cube:Box=shorts?{x:82,y:416,width:212,height:212}:landscape?{x:stepsSide==='left'?size.width-308:28,y:size.height-320,width:280,height:280}:square?{x:size.width-248,y:246,width:220,height:220}:{x:size.width-308,y:278,width:280,height:280};
  const logo:Box=shorts?{x:size.width-322,y:steps.y-88,width:240,height:72}:landscape?{x:stepsSide==='left'?size.width-568:328,y:stepsSide==='left'?steps.y-88:size.height-112,width:240,height:72}:square?{x:40,y:steps.y-88,width:240,height:72}:{x:size.width-280,y:steps.y-88,width:240,height:72};
  const endCard:Box=shorts?{x:82,y:202,width:size.width-176,height:size.height-559}:{x:40,y:landscape||square?40:220,width:size.width-80,height:size.height-(landscape||square?80:440)};
  return { ...size,header,cube,logo,steps,endCard,fontSize,rowHeights,visibleRows,movesWidth,baseHeight,identityWidth,moveX };
}
export type FrameLayout=ReturnType<typeof layoutFrame>;
export function stepsSideForCamera(size:Size,physicalBox:Box|undefined):'right'|'left'|'above-camera' {
  if(!physicalBox)return 'right';
  const overlaps=(a:Box,b:Box)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
  if(size.width<size.height) {
    // Portrait step rows can grow as solve progress changes. Reserve the whole
    // lower half so the panel never jumps back over a tracked phone-camera subject.
    const lower:Box={x:28,y:size.height/2,width:size.width-56,height:size.height/2};
    if(!overlaps(physicalBox,lower))return 'right';
    const available=Math.min(size.height/2-40,physicalBox.y-676);
    const upper:Box={x:28,y:660,width:size.width-56,height:Math.max(0,available)};
    return available>=200&&!overlaps(physicalBox,upper)?'above-camera':'right';
  }
  if(size.width<=size.height)return 'right';
  const right:Box={x:size.width-788,y:40,width:760,height:size.height-80};
  if(!overlaps(physicalBox,right))return 'right';
  const left:Box={x:28,y:270,width:760,height:size.height-310};
  return overlaps(physicalBox,left)?'right':'left';
}

/** Unlike live chips, details on the final card get their own line. */
export function placeEndIdentity(row:EndCardRow,width:number,size:number,measure:Measure) {
  const title=wrapText(row.label,width,size,measure);
  const detailSize=Math.max(18,Math.round(size*.76));
  const detail=row.detail?wrapText(row.detail,width,detailSize,measure):[];
  let chipX=0,chipY=0;
  const chipSize=Math.max(13,Math.round(size*.65));
  const chips=row.chips.map(color=>{
    if(chipX+chipSize>width){chipX=0;chipY+=chipSize+5;}
    const pos={x:chipX,y:chipY,width:chipSize,height:chipSize,color};chipX+=chipSize+5;
    return pos;
  });
  const titlePitch=size+3,detailPitch=detailSize+3,detailY=title.length*titlePitch+3;
  const chipsY=detailY+detail.length*detailPitch;
  const height=chips.length?chipsY+chipY+chipSize:detail.length?chipsY:title.length*titlePitch;
  return {title,titlePitch,detail,detailSize,detailPitch,detailY,chips,chipsY,height};
}

/** Square frames retain portrait reading order with a compact summary. */
export function layoutEndCard(size:Size,rows:readonly EndCardRow[],scramble:string,measureUi:Measure=estimate,measureScramble:Measure=estimate,shorts=false) {
  const landscape=size.width>size.height,square=size.width===size.height;
  const panel:Box=shorts?{x:82,y:202,width:size.width-176,height:size.height-559}:{x:40,y:landscape||square?40:220,width:size.width-80,height:size.height-(landscape||square?80:440)};
  const left=panel.x+40,top=panel.y+(square?28:40),inner=panel.width-80;
  const summaryWidth=landscape?inner*.48:inner;
  const resultY=top+(square?34:52),resultSize=square?100:180;
  const tileY=top+(square?133:shorts?209:251),tileHeight=square?78:shorts?104:124;
  const logo:Box={x:landscape?left:left+inner-220,y:panel.y+panel.height-80,width:220,height:60};
  const scrambleSize=square?31:38,scramblePitch=scrambleSize+7;
  const scrambleWidth=landscape?summaryWidth:summaryWidth*.72;
  const scrambleLines=scramble.trim()?wrapText(scramble,scrambleWidth,scrambleSize,measureScramble):[];
  const scrambleY=(landscape?logo.y-18:panel.y+panel.height-32)-scrambleLines.length*scramblePitch;
  const scrambleLabelY=scrambleY-30;
  const tableX=landscape?panel.x+panel.width*.5:left;
  const tableWidth=landscape?panel.width*.5-40:inner;
  const tableY=landscape?top+48:tileY+tileHeight+25;
  const tableBottom=landscape?panel.y+panel.height-44:scrambleLabelY-10;
  let tableFont=square?28:32;
  const stepWidth=tableWidth*.235,movesWidth=tableWidth*.445,timeWidth=tableWidth*.112,turnsWidth=tableWidth*.105,tpsWidth=tableWidth-stepWidth-movesWidth-timeWidth-turnsWidth;
  const headerHeight=40;
  const heights=(sz:number)=>rows.map(row=>{
    const moves=placeMoves(row.moves,movesWidth-12,sz,measureScramble);
    const moveHeight=moves.length?(moves.at(-1)!.y+sz+6):0;
    return Math.max(sz+10,placeEndIdentity(row,stepWidth-12,sz,measureUi).height+10,moveHeight+10);
  });
  let rowHeights=heights(tableFont);
  while(tableFont>22&&tableY+headerHeight+rowHeights.reduce((s,n)=>s+n,0)>tableBottom)rowHeights=heights(--tableFont);
  const extra=Math.max(0,Math.min(16,(tableBottom-tableY-headerHeight-rowHeights.reduce((s,n)=>s+n,0))/Math.max(1,rows.length)));
  rowHeights=rowHeights.map(h=>h+Math.floor(extra));
  const columns=[tableX,tableX+stepWidth,tableX+stepWidth+movesWidth,tableX+stepWidth+movesWidth+timeWidth,tableX+stepWidth+movesWidth+timeWidth+turnsWidth];
  return {panel,left,top,summaryWidth,resultY,resultSize,tileY,tileHeight,tileValueSize:square?40:66,logo,scrambleLines,scrambleY,scrambleLabelY,scrambleSize,scramblePitch,tableX,tableWidth,tableY,tableBottom,tableFont,headerHeight,rowHeights,movesWidth,stepWidth,timeWidth,turnsWidth,tpsWidth,columns};
}

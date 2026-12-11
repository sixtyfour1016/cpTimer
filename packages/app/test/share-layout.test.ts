import { expect, it } from 'vitest';
import { frameSize, layoutFrame, coverRect, placeMoves, placeIdentity, placeEndIdentity, stepsSideForCamera } from '../src/share/layout.js';
it('source orientation chooses dimensions and cover never letterboxes', () => {
  expect(frameSize(480, 640)).toEqual({ width: 1080, height: 1920 });
  expect(frameSize(640, 480)).toEqual({ width: 1920, height: 1080 });
  expect(frameSize(640, 640)).toEqual({ width: 1080, height: 1080 });
  const r = coverRect(640, 480, 1080, 1920); expect(r.width).toBeGreaterThanOrEqual(1080); expect(r.height).toBe(1920);
});
it('fits disjoint panels and windows long step lists without tiny text', () => {
  for (const size of [frameSize(480, 640), frameSize(640, 480), frameSize(640, 640)]) {
    const l = layoutFrame(size, Array(12).fill("R U R' U' R U R' U' R U R' U' R U R' U' R2"), 6);
    const boxes = [l.header, l.cube, l.logo, l.steps];
    for (const b of boxes) { expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y).toBeGreaterThanOrEqual(0); expect(b.x+b.width).toBeLessThanOrEqual(size.width); expect(b.y+b.height).toBeLessThanOrEqual(size.height); }
    for (let i=0;i<boxes.length;i++) for (let j=i+1;j<boxes.length;j++) { const a=boxes[i]!, b=boxes[j]!; expect(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y).toBe(true); }
    expect(l.fontSize).toBeGreaterThanOrEqual(22); expect(l.visibleRows).toContain(6);
    if(size.width<=size.height) expect(l.steps.y).toBeGreaterThanOrEqual(size.height/2);
  }
});
it('moves the landscape steps panel to the clear side only when the camera would be covered',()=>{
  const size={width:1920,height:1080};
  expect(stepsSideForCamera(size,{x:890,y:282,width:414,height:414})).toBe('left');
  expect(stepsSideForCamera(size,{x:410,y:282,width:414,height:414})).toBe('right');
  expect(stepsSideForCamera({width:1080,height:1920},{x:890,y:282,width:100,height:100})).toBe('right');
});
it('moves portrait steps clear of a tracked lower cube without reframing the source',()=>{
  const size={width:1080,height:1920},subject={x:360,y:1180,width:410,height:460};
  const side=stepsSideForCamera(size,subject);
  expect(side).toBe('above-camera');
  const l=layoutFrame(size,Array(8).fill("R U R' U'"),3,undefined,[],undefined,false,false,side,subject.y);
  const small=layoutFrame(size,[],0,undefined,[],undefined,false,false,side,subject.y);
  expect(small.steps.y+small.steps.height).toBeLessThanOrEqual(subject.y-16);
  expect(l.steps.y).toBeGreaterThanOrEqual(660);
  expect(l.steps.y+l.steps.height).toBeLessThanOrEqual(subject.y-16);
  const boxes=[l.header,l.cube,l.logo,l.steps];
  for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
    const a=boxes[i]!,b=boxes[j]!;
    expect(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y).toBe(true);
  }
});
it('offers a lower-left landscape panel layout that keeps the tracked right-side camera clear',()=>{
  const size={width:1920,height:1080};
  const l=layoutFrame(size,[],0,undefined,[],undefined,false,false,'left');
  expect(l.steps).toEqual({x:28,y:270,width:760,height:770});
  expect(l.steps.y).toBeGreaterThanOrEqual(l.header.y+l.header.height);
  expect(l.cube.x).toBeGreaterThan(size.width/2);
  expect(l.logo.x).toBeGreaterThan(size.width/2);
  const boxes=[l.header,l.cube,l.logo,l.steps];
  for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
    const a=boxes[i]!,b=boxes[j]!;
    expect(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y).toBe(true);
  }
});it('reserves the same lines it draws for long moves and multislot chips',()=>{
  const size=frameSize(640, 480);
  const measure=(text:string,font:number)=>text.trim().length*font*.6;
  const labels=[{label:'F2L 1–3',chips:Array(6).fill('#fff')}];
  const moves=Array(20).fill("U'").join(' ');
  const l=layoutFrame(size,[moves],0,measure,labels,measure);
  const moveExtent=placeMoves(moves.split(' '),l.movesWidth,l.fontSize,measure).at(-1)!.y+l.fontSize+8;
  const labelExtent=placeIdentity(labels[0]!,190,l.fontSize,measure).height;
  expect(l.rowHeights[0]).toBeGreaterThanOrEqual(Math.max(moveExtent,labelExtent)+24);
});
it('keeps row geometry stable when a future case or chips are revealed', () => {
  const size=frameSize(480,640),moves=Array(8).fill("R U R' U'");
  const labels=Array.from({length:8},(_,i)=>({label:i===7?'PLL T':'2nd + 3rd pair',chips:i===7?[]:['#fff','#fff','#fff','#fff']}));
  const before=layoutFrame(size,moves,0,undefined,labels),after=layoutFrame(size,moves,2,undefined,labels);
  expect(before.steps).toEqual(after.steps);expect(before.rowHeights).toEqual(after.rowHeights);
});
it('fits end-card tables, scramble and logo in all three frame shapes', async () => {
  const { layoutEndCard }=await import('../src/share/layout.js');
  const rows=Array.from({length:9},(_,i)=>({label:i===7?'2nd + 3rd pair':'1st pair',chips:i===7?['#fff','#fff','#fff','#fff']:['#fff','#fff'],moves:Array(i===7?18:6).fill("R'"),timeMs:500,turns:4,tps:8}));
  for(const size of [frameSize(480,640),frameSize(640,480),frameSize(640,640)]){
    const e=layoutEndCard(size,rows,"R U R' U' F2 D2 L2 B2 U R U' L2");
    expect(e.tableFont).toBeGreaterThanOrEqual(22);
    expect(e.tableY+e.headerHeight+e.rowHeights.reduce((s,n)=>s+n,0)).toBeLessThanOrEqual(e.tableBottom);
    expect(e.scrambleY+e.scrambleLines.length*e.scramblePitch).toBeLessThanOrEqual(e.panel.y+e.panel.height);
    expect(e.logo.y+e.logo.height).toBeLessThanOrEqual(e.panel.y+e.panel.height);
  }
});
it('allocates an end-card move column and grows rows to fit each step sequence',async()=>{
  const {layoutEndCard}=await import('../src/share/layout.js');
  const size=frameSize(480,640),short=[{label:'Cross',chips:[],moves:['U','R'],timeMs:10,turns:2,tps:200}],long=[{label:'1st pair',chips:['#fff','#000'],moves:Array(18).fill("R'"),timeMs:400,turns:20,tps:50}];
  const a=layoutEndCard(size,short,''),b=layoutEndCard(size,long,'');
  expect(b.movesWidth).toBeGreaterThan(200);expect(b.rowHeights[0]).toBeGreaterThan(a.rowHeights[0]!);
  expect(b.columns.length).toBe(5);
});

it('puts colour and case details on their own lines and wraps a WCA scramble at a legible size',async()=>{
  const {layoutEndCard}=await import('../src/share/layout.js');
  const row={label:'Cross',chips:['#fff'],moves:['R','U'],timeMs:500,turns:2,tps:4};
  const scramble="R2 U F' D2 R' F U2 L2 D B2 D' R2 U2 L' B' U R F2 D' L";
  const placement=placeEndIdentity(row,200,30,(text,size)=>text.length*size*.6);
  expect(placement.chipsY).toBeGreaterThan(30);
  const oll=placeEndIdentity({...row,label:'OLL',detail:'37',chips:[]},200,30,(text,size)=>text.length*size*.6);
  expect(oll.detailY).toBeGreaterThan(30);
  expect(oll.detail).toEqual(['37']);
  for(const size of [frameSize(480,640),frameSize(640,640),frameSize(640,480)]){
    const e=layoutEndCard(size,[row],scramble);
    expect(e.scrambleLines.length).toBeGreaterThan(1);
    expect(e.scrambleLines.join(' ')).toBe(scramble);
    expect(e.scrambleSize).toBeGreaterThanOrEqual(31);
  }
});

it('keeps Shorts panels and cube clear of top and bottom interface controls',async()=>{
  const {exportFrameSize,layoutEndCard}=await import('../src/share/layout.js');
  const size=exportFrameSize(1920,1080,'shorts');
  expect(size).toEqual({width:1080,height:1920});
  const moves=Array(8).fill("R U R' U'");
  const identities=moves.map((_,i)=>({label:i===7?'PLL':'Step '+i,chips:['#fff'],detail:i===7?'T Perm':undefined}));
  const l=layoutFrame(size,moves,2,undefined,identities,undefined,true,true);
  expect(l.header).toMatchObject({x:82,y:188});
  expect(l.cube).toEqual({x:82,y:416,width:212,height:212});
  expect(l.steps.y+l.steps.height).toBe(1538);
  expect(l.steps.y).toBeGreaterThan(l.cube.y+l.cube.height);
  expect(l.visibleRows).toHaveLength(8);
  const rows=identities.map(x=>({...x,moves:['R','U','R\'','U\''],timeMs:500,turns:4,tps:8}));
  const e=layoutEndCard(size,rows,"R U R' U' F2 D2 L2 B2 U R U' L2",undefined,undefined,true);
  expect(e.panel).toMatchObject({x:82,y:202});
  expect(e.panel.y+e.panel.height).toBeLessThanOrEqual(1563);
  expect(e.tableY+e.headerHeight+e.rowHeights.reduce((s,n)=>s+n,0)).toBeLessThanOrEqual(e.tableBottom);
});

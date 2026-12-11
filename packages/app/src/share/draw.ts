import { stepLabel as stepLabelForShortsInternal } from '@cube/coach';
import { containRect,coverRect, layoutFrame, layoutEndCard, stepsSideForCamera, wrapText, placeIdentity, placeMoves, placeEndIdentity, type Box, type Size } from './layout.js';
import { endCardRows, resultText, stepIdentity, type FrameContent, type PreparedContent } from './content.js';
import type { VideoTheme } from './videoTheme.js';
import type { ShortsMetadata,VideoExportOptions } from './options.js';
import type { SolveGrade } from '../components/solve-grade.js';
import type { NormalizedCubeBox,SourceCrop } from './follow.js';
type Context=CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D;
export interface DrawFrame {
  source:CanvasImageSource; sourceWidth:number; sourceHeight:number; size:Size;
  sourceCrop?:SourceCrop;physicalCubeBox?:NormalizedCubeBox;shortsMetadata?:ShortsMetadata;replay?:boolean;
  prepared:PreparedContent; content:FrameContent; theme:VideoTheme; options:VideoExportOptions;
  endCard:boolean; cube?:CanvasImageSource; logo?:CanvasImageSource; grade?:SolveGrade; rankArt?:HTMLImageElement;
}
function physicalBoxInFrame(f:DrawFrame):Box|undefined {
  const b=f.physicalCubeBox;
  if(!b||![b.x,b.y,b.w,b.h].every(Number.isFinite)||b.w<=0||b.h<=0)return undefined;
  const crop=f.sourceCrop??{x:0,y:0,width:1,height:1};
  const left=Math.max(b.x,crop.x),top=Math.max(b.y,crop.y);
  const right=Math.min(b.x+b.w,crop.x+crop.width),bottom=Math.min(b.y+b.h,crop.y+crop.height);
  if(right<=left||bottom<=top)return undefined;
  const sw=crop.width*f.sourceWidth,sh=crop.height*f.sourceHeight;
  const fit=(f.options.format==='shorts'&&!f.sourceCrop?containRect:coverRect)(sw,sh,f.size.width,f.size.height);
  return {x:fit.x+(left-crop.x)/crop.width*fit.width,y:fit.y+(top-crop.y)/crop.height*fit.height,
    width:(right-left)/crop.width*fit.width,height:(bottom-top)/crop.height*fit.height};
}
/** Both the live preview and encoder use this compositor. The source must be pristine. */
export function drawFrame(ctx:Context,f:DrawFrame):void {
  const {theme:t,options:o,content:c,size}=f, colors=t.colors,shorts=o.format==='shorts';
  const font=(size:number,kind:keyof VideoTheme['fonts']='ui',bold=false)=> {const ff=t.fonts[kind];ctx.font=`${ff.weight??(bold?700:400)} ${size}px ${ff.stack}`;};
  const text=(s:string,x:number,y:number,size:number,color=colors.text,kind:keyof VideoTheme['fonts']='ui',bold=false,max?:number)=>{font(size,kind,bold);ctx.fillStyle=color;ctx.fillText(s,x,y,max);};
  const measure=(s:string,size:number)=>{font(size,'scramble');return ctx.measureText(s).width;};
  const round=(b:Box,r=t.radius)=>{ctx.beginPath();ctx.roundRect(b.x,b.y,b.width,b.height,r);};
  const crop=f.sourceCrop??{x:0,y:0,width:1,height:1};
  const background=()=>{
    const sourceWidth=crop.width*f.sourceWidth,sourceHeight=crop.height*f.sourceHeight;
    const cover=(shorts&&!f.sourceCrop?containRect:coverRect)(sourceWidth,sourceHeight,size.width,size.height);
    ctx.drawImage(f.source,crop.x*f.sourceWidth,crop.y*f.sourceHeight,sourceWidth,sourceHeight,cover.x,cover.y,cover.width,cover.height);
  };
  ctx.save();ctx.clearRect(0,0,size.width,size.height);ctx.textBaseline='top';if(shorts){ctx.fillStyle='#000';ctx.fillRect(0,0,size.width,size.height);}background();
  const panel=(b:Box,r=t.radius)=>{
    ctx.save();round(b,r);ctx.clip();if(!shorts){ctx.filter='blur(10px)';background();ctx.filter='none';}
    ctx.globalAlpha=Math.max(o.opacity,t.minimumOpacity);ctx.fillStyle=colors.bg;ctx.fillRect(b.x,b.y,b.width,b.height);ctx.restore();
    ctx.save();round(b,r);ctx.strokeStyle=colors.border;ctx.lineWidth=1;ctx.stroke();ctx.restore();
  };
  const identity=(row:{label:string;chips:readonly string[]},x:number,y:number,width:number,sz:number,color:string)=>{
    const placed=placeIdentity(row,width,sz,(s,size)=>{font(size);return ctx.measureText(s).width;});
    placed.lines.forEach((s,i)=>text(s,x,y+i*(sz+3),sz,color));
    for(const chip of placed.chips){ctx.fillStyle=chip.color;round({...chip,x:x+chip.x,y:y+chip.y},5);ctx.fill();}
  };
  const logo=(b:Box,height:number,nameSize:number,withPanel=true)=>{
    if(!o.logo)return;
    if(withPanel)panel(b);
    if(f.logo)ctx.drawImage(f.logo,b.x+12,b.y+(b.height-height)/2,height,height);
    font(nameSize,'ui',true);const x=b.x+height+22,y=b.y+(b.height-nameSize)/2;
    if(colors.logoBack){ctx.fillStyle=colors.logoBack;ctx.fillRect(x-4,y-4,ctx.measureText('cpTimer').width+8,nameSize+10);}
    text('cpTimer',x,y,nameSize,colors.logo??colors.text,'ui',true);
  };
  const allMoves=c.rows.map(r=>r.moves.map(m=>m.text).join(' '));
  let active=c.rows.findIndex(r=>r.state==='current');if(active<0)active=c.rows.every(r=>r.state==='done')?c.rows.length-1:0;
  // Measure full identities even while their cases are hidden, so rows never jump as chips appear.
  const identities=c.showMoves?c.rows.map(r=>{
    const identity=stepIdentity(r.step,f.prepared.tags.get(r.stepIndex),true,t.cube.palette);
    const label=stepLabelForShortsInternal(r.step);
    if(!shorts||label===identity.label)return identity;
    return {...identity,label,detail:identity.label.slice(label.length).trim()};
  }):[];
  const showInspection=Boolean(c.inspectionAlg)&&(shorts||c.inspecting);
  const cameraBox=physicalBoxInFrame(f);
  const stepsSide=stepsSideForCamera(size,cameraBox);
  const l=layoutFrame(size,c.showMoves?allMoves:[],active,measure,identities,(s,size)=>{font(size);return ctx.measureText(s).width;},showInspection,shorts,stepsSide,cameraBox?.y);
  if(f.endCard){
    const tableRows=endCardRows(f.prepared,c.showMoves,t.cube.palette);
    const eligible=c.showMoves&&f.prepared.reliability==='solved'&&f.prepared.solve.penalty==='OK';
    const grade=eligible?(shorts?(o.showcaseRank?{tier:'S' as const,approximate:false}:undefined)
      :f.prepared.solve.reconstruction?.source!=='archive'?f.grade:undefined):undefined;
    const cardFont=(px:number,bold=false,mono=false)=>{ctx.font=`${bold?700:400} ${px}px ${mono?'ui-monospace, monospace':'system-ui, sans-serif'}`;};
    const cardText=(value:string,x:number,y:number,px:number,ink=colors.text,bold=false,mono=false,max?:number)=>{
      cardFont(px,bold,mono);ctx.fillStyle=ink;ctx.fillText(value,x,y,max);
    };
    const measureCard=(s:string,px:number)=>{cardFont(px,true);return ctx.measureText(s).width;};
    const measureMono=(s:string,px:number)=>{cardFont(px,false,true);return ctx.measureText(s).width;};
    const e=layoutEndCard(size,tableRows,f.prepared.solve.scramble,measureCard,measureMono,shorts);
    // Classic rhythm-game results: title strip, score and counters on the
    // left, one oversized rank on the right. The solve breakdown stays below
    // in portrait and beside the score panel in landscape.
    const compact=size.width===size.height;
    const time=resultText(f.prepared.solve);
    ctx.save();round(e.panel,24);ctx.clip();
    ctx.fillStyle='rgba(12, 14, 23, .95)';
    ctx.fillRect(e.panel.x,e.panel.y,e.panel.width,e.panel.height);
    const bar=ctx.createLinearGradient(e.panel.x,0,e.panel.x+e.panel.width,0);
    bar.addColorStop(0,'#262838');bar.addColorStop(1,'#353041');
    ctx.fillStyle=bar;
    ctx.fillRect(e.panel.x,e.panel.y,e.panel.width,compact?59:76);
    ctx.restore();
    cardText('3×3 SOLVE',e.left,e.top-(compact?5:21),compact?24:29,'#e6e3ed',true);
    ctx.textAlign='right';
    cardText('RESULTS',e.panel.x+e.panel.width-40,e.top-(compact?5:21),compact?24:29,'#e6e3ed',true);
    ctx.textAlign='left';

    const heroY=e.resultY+(compact?2:6),heroBottom=e.tileY+e.tileHeight;
    const scoreW=grade?Math.floor(e.summaryWidth*.58):e.summaryWidth;
    const scoreX=e.left;
    cardText('SOLVE TIME',scoreX,heroY+(compact?10:17),compact?20:25,'#d7cbdc',true);
    cardText(time,scoreX,heroY+(compact?35:53),compact?68:112,'#ffffff',true,true,scoreW-40);
    if(c.showMoves&&f.prepared.analysis){
      const a=f.prepared.analysis,tileWidth=(scoreW-40)/3;
      const statsY=heroBottom-(compact?65:91);
      ctx.fillStyle='#555164';ctx.fillRect(scoreX,statsY-9,scoreW-40,1);
      [['TPS',a.tps.toFixed(2)],['TURNS',String(a.moveCount)],['ROTATIONS',String(a.rotationCount)]].forEach(([label,value],i)=>{
        const x=scoreX+i*tileWidth;
        cardText(label!,x,statsY,compact?16:21,'#d7cbdc',true,false,tileWidth-7);
        cardText(value!,x,statsY+(compact?20:27),compact?31:shorts?41:47,'#ffffff',true,true,tileWidth-(shorts?14:7));
      });
    }
    if(grade){
      const x=e.left+scoreW+(e.summaryWidth-scoreW)/2;
      const y=(heroY+heroBottom)/2;
      const art=f.rankArt;
      const rankScale=grade.tier==='S'?.9:1;
      if(art){
        const scale=rankScale*Math.min((e.summaryWidth-scoreW-28)/art.naturalWidth,(heroBottom-heroY-16)/art.naturalHeight);
        const w=art.naturalWidth*scale,h=art.naturalHeight*scale;
        ctx.drawImage(art,x-w/2,y-h/2,w,h);
      }else{
        const fontSize=(compact?142:240)*rankScale;
        const ink={S:['#fff3b7','#d99624'],A:['#dcff9e','#4d9d38'],B:['#bfedff','#398ac4'],C:['#f5cfff','#a667c9']}[grade.tier];
        ctx.save();ctx.translate(x,y);ctx.transform(1,0,-.16,1,0,0);
        ctx.font=`900 ${fontSize}px system-ui, sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
        const shade=ctx.createLinearGradient(0,-fontSize*.37,0,fontSize*.4);
        shade.addColorStop(0,ink[0]!);shade.addColorStop(1,ink[1]!);
        ctx.lineJoin='round';ctx.lineWidth=compact?7:10;ctx.strokeStyle='#191720';
        ctx.strokeText(grade.tier,0,8);ctx.fillStyle=shade;ctx.fillText(grade.tier,0,8);
        ctx.restore();
      }
      if(grade.approximate){ctx.textAlign='center';cardText('EST.',x,heroBottom-(compact?21:28),compact?15:19,'#d7cbdc',true);ctx.textAlign='left';}
    }
    if(tableRows.length){
      const rule=(y:number)=>{ctx.strokeStyle='#4b465a';ctx.beginPath();ctx.moveTo(e.tableX,y);ctx.lineTo(e.tableX+e.tableWidth,y);ctx.stroke();};
      ['STEP','MOVES','TIME','TURNS','TPS'].forEach((s,i)=>cardText(s,e.columns[i]!,e.tableY,shorts?21:25,'#f5f2fa',true,false,shorts?([e.stepWidth,e.movesWidth,e.timeWidth,e.turnsWidth,e.tpsWidth][i]!-8):undefined));
      rule(e.tableY+33);
      let y=e.tableY+e.headerHeight;
      tableRows.forEach((row,i)=>{
        const h=e.rowHeights[i]!;
        const label=placeEndIdentity(row,e.stepWidth-12,e.tableFont,measureCard);
        const rowY=y+4;
        label.title.forEach((s,j)=>cardText(s,e.columns[0]!,rowY+j*label.titlePitch,e.tableFont,'#f5f2fa',true));
        label.detail.forEach((s,j)=>cardText(s,e.columns[0]!,rowY+label.detailY+j*label.detailPitch,label.detailSize,'#c1b6cd',true));
        for(const chip of label.chips){
          round({...chip,x:e.columns[0]!+chip.x,y:rowY+label.chipsY+chip.y},4);
          ctx.fillStyle=chip.color;ctx.fill();ctx.strokeStyle='#4b465a';ctx.stroke();
        }
        const positions=placeMoves(row.moves,e.movesWidth-12,e.tableFont,measureMono);
        row.moves.forEach((move,j)=>{const p=positions[j]!;cardText(move,e.columns[1]!+p.x,rowY+p.y,e.tableFont,'#f5f2fa',false,true);});
        const values=[row.timeMs===null?'—':(row.timeMs/1000).toFixed(2),row.turns===null?'—':String(row.turns),row.tps===null?'—':row.tps.toFixed(2)];
        const widths=[e.timeWidth,e.turnsWidth,e.tpsWidth];
        values.forEach((value,k)=>cardText(value,e.columns[k+2]!,rowY,e.tableFont,'#f5f2fa',false,true,widths[k]!-8));
        y+=h; rule(y-3);
      });
    }
    if(e.scrambleLines.length){
      cardText('SCRAMBLE',e.left,e.scrambleLabelY,22,'#f5f2fa',true);
      e.scrambleLines.forEach((s,i)=>cardText(s,e.left,e.scrambleY+i*e.scramblePitch,e.scrambleSize,'#f5f2fa',false,true));
    }
    logo(e.logo,50,24,false);
    ctx.restore();return;
  }
  panel(l.header);
  text(resultText(f.prepared.solve),l.header.x+28,l.header.y+22,84,colors.text,'timer',false,l.header.width-330);
  font(84,'timer');const timeWidth=Math.min(ctx.measureText(resultText(f.prepared.solve)).width,l.header.width-330);
  text('s solve',l.header.x+40+timeWidth,l.header.y+57,36,colors.muted);
  const chip={x:l.header.x+l.header.width-120,y:l.header.y+28,width:92,height:52};
  round(chip,12);ctx.strokeStyle=colors.border;ctx.stroke();text(f.replay?'0.4×':'3x3',chip.x+12,chip.y+10,28);
  const scrambleLines=wrapText(f.prepared.solve.scramble,l.header.width-56,28,measure);
  const available=l.header.height-120;
  const scrambleSize=Math.min(28,available/Math.max(1,scrambleLines.length)-3);
  if(shorts&&f.shortsMetadata?.title){
    text(f.shortsMetadata.title,l.header.x+28,l.header.y+120,32,colors.text,'ui',true,l.header.width-56);
    if(f.shortsMetadata.subtitle)text(f.shortsMetadata.subtitle,l.header.x+28,l.header.y+164,24,colors.muted,'ui',false,l.header.width-56);
  }else if(shorts&&f.shortsMetadata?.subtitle)text(f.shortsMetadata.subtitle,l.header.x+28,l.header.y+120,30,colors.muted,'ui',true,l.header.width-56);
  else scrambleLines.forEach((s,i)=>text(s,l.header.x+28,l.header.y+118+i*(scrambleSize+3),scrambleSize,colors.text,'scramble'));
  if(o.cube&&c.showMoves&&f.cube){
    if(shorts){ctx.save();round(l.cube,l.cube.width/2);ctx.clip();ctx.fillStyle='#000';ctx.fillRect(l.cube.x,l.cube.y,l.cube.width,l.cube.height);
      const inset=l.cube.width*.1;ctx.drawImage(f.cube,l.cube.x+inset,l.cube.y+inset,l.cube.width-2*inset,l.cube.height-2*inset);ctx.restore();
    }else{panel(l.cube);ctx.drawImage(f.cube,l.cube.x,l.cube.y,l.cube.width,l.cube.height);}
  }
  logo(l.logo,52,30);
  panel(l.steps);
  const counterW=(l.steps.width-48)/(c.showMoves?3:1);
  const counters=c.showMoves?[['TIME',(c.elapsedMs/1000).toFixed(2)],['TPS',c.tps.toFixed(2)],['TURNS',String(c.turns)]]:[['TIME',(c.elapsedMs/1000).toFixed(2)]];
  counters.forEach(([label,value],i)=>{const x=l.steps.x+24+i*counterW;text(label!,x,l.steps.y+18,22,label==='TPS'?colors.accent:colors.muted);text(value!,x,l.steps.y+46,52,colors.text,'timer');});
  let y=l.steps.y+(shorts?93:114);
  if(showInspection){
    text(`Inspection · ${c.inspectionAlg}`,l.steps.x+24,y,22,colors.muted,'scramble');
    y+=shorts?34:48;
  }
  if(shorts&&c.showMoves){
    const labels=[['STEP',24],['MOVES',l.moveX],['TIME',l.steps.width-202],['TURNS',l.steps.width-97]] as const;
    labels.forEach(([label,x])=>text(label,l.steps.x+x,y,19,colors.muted,'ui',true));
    y+=30;
  }
  for(const i of l.visibleRows){
    const row=c.rows[i]!,height=l.rowHeights[i]!;
    const box={x:l.steps.x+12,y,width:l.steps.width-24,height};
    ctx.save();round(box,10);ctx.clip();
    if(row.state==='current'){ctx.globalAlpha=.08;ctx.fillStyle=colors.text;ctx.fillRect(box.x,box.y,box.width,box.height);ctx.globalAlpha=1;}
    const ink=row.state==='current'?colors.accent:row.state==='upcoming'?colors.muted:colors.text;
    const dy=shorts?6:12;
    if(shorts){
      const full=identities[i]??row;
      const p=placeEndIdentity({...full,moves:[],timeMs:null,turns:null,tps:null},l.identityWidth,l.fontSize,
        (s,size)=>{font(size,'ui',true);return ctx.measureText(s).width;});
      p.title.forEach((s,j)=>text(s,l.steps.x+24,y+dy+j*p.titlePitch,l.fontSize,ink,'ui',true));
      p.detail.forEach((s,j)=>text(s,l.steps.x+24,y+dy+p.detailY+j*p.detailPitch,p.detailSize,ink));
      for(const chip of p.chips){ctx.fillStyle=chip.color;round({...chip,x:l.steps.x+24+chip.x,y:y+dy+p.chipsY+chip.y},3);ctx.fill();}
    }else identity(row,l.steps.x+24,y+dy,l.identityWidth,l.fontSize,ink);
    const mx=l.steps.x+l.moveX;
    if(!shorts&&row.state==='upcoming')text('—',mx,y+dy,l.fontSize,colors.muted,'scramble');
    else{
      const placements=placeMoves(row.moves.map(m=>m.text),l.movesWidth,l.fontSize,measure);
      row.moves.forEach((move,index)=>{
        const placed=placements[index]!,x=mx+placed.x,my=y+dy+placed.y;
        ctx.globalAlpha=shorts&&row.state==='upcoming'?move.opacity*.66:move.opacity;
        if(move.state==='current'){round({x:x-3,y:my-3,width:placed.width,height:l.fontSize+6},6);ctx.fillStyle=colors.accent;ctx.fill();}
        text(move.text,x,my,l.fontSize,move.state==='current'?colors.onAccent:move.rotation||move.state==='upcoming'?colors.muted:colors.text,'scramble');ctx.globalAlpha=1;
      });
      if(shorts){
        text(row.timeMs===null?'—':(row.timeMs/1000).toFixed(2),l.steps.x+l.steps.width-202,y+dy,22,ink,'timer',false,80);
        text(String(row.turns),l.steps.x+l.steps.width-97,y+dy,22,ink,'timer',false,66);
      }else{ctx.textAlign='right';text(((row.timeMs??0)/1000).toFixed(2),l.steps.x+l.steps.width-24,y+dy,26,colors.text,'timer');ctx.textAlign='left';}
    }
    ctx.restore();ctx.strokeStyle=colors.border;ctx.beginPath();ctx.moveTo(l.steps.x+24,y+height);ctx.lineTo(l.steps.x+l.steps.width-24,y+height);ctx.stroke();y+=height;
  }
  ctx.restore();
}

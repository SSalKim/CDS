const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const context={window:{}};vm.createContext(context);vm.runInContext(fs.readFileSync('chart-capture.js','utf8'),context);
const {packRows,rowsFor}=context.window.CDSChartCapture;
const rows=rowsFor([{left:0,width:600,height:2000},{left:300,width:640,height:730},{left:0,width:910,height:660}]);
const layout=packRows(rows);
assert.equal(rows.length,2);assert.equal(layout.width,1553);assert.equal(layout.height,2663);
assert.equal(layout.placements[1].width,640,'No source image may be resized');
assert.equal(layout.placements[2].y,2003);
// 비율 기반 자동 배치처럼 윗줄 1장·아랫줄 3장이면 줄마다 따로 채운다(아랫줄이 윗줄 열 폭에 끌려가지 않게).
const justified=packRows([[{width:1752,height:666}],[{width:902,height:661},{width:906,height:661},{width:902,height:660}]]);
assert.equal(justified.width,2716);
assert.deepEqual([...justified.placements.slice(1).map(p=>p.x)],[0,905,1814]);
assert.equal(justified.placements[0].x,482,'The single wide image is centred above');
const aligned=packRows([[{width:601,height:2001},{width:640,height:730,align:'top'}]]);
assert.equal(aligned.placements[1].y,0,'Winter unsupported panels must remain top aligned');
assert(aligned.placements.every(item=>Number.isInteger(item.x)&&Number.isInteger(item.y)),'Do not blur originals with fractional-pixel offsets');
const {drawLenses}=context.window.CDSChartCapture;
const calls=[];const ctx=new Proxy({},{get:(_,key)=>typeof key==='string'&&key!=='then'?(key in ctxProps?ctxProps[key]:(...args)=>calls.push([key,...args])):undefined,set:()=>true});
const ctxProps={};
drawLenses(ctx,{source:'SRC',width:584,height:1998,lenses:[{fx:.5,fy:.5,diameter:.95,zoom:2.5}]},10,20);
const draw=calls.find(call=>call[0]==='drawImage');
const diameter=Math.round(.95*584);
assert.deepEqual(draw.slice(1),['SRC',292-diameter/2.5/2,999-diameter/2.5/2,diameter/2.5,diameter/2.5,10+292-diameter/2,20+999-diameter/2,diameter,diameter],
'Lens enlarges the same native region the screen loupe showed');
assert(calls.some(call=>call[0]==='clip'),'Lens is clipped to a circle');
console.log('Chart capture: natural-resolution packing, wrapping, mixed sizes and rows passed');

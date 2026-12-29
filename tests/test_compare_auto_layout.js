const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const context={Math,Set,Infinity,console};
context.globalThis=context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname,'..','compare-auto-layout.js'),'utf8'),context);
const {plan}=context.CDSCompareAutoLayout;
const item=(aspect,maxHeight=2000)=>({aspect,maxHeight,extraW:6,extraH:6});
const rowsOf=result=>Array.from(result.rows,row=>Array.from(row.indices));
const screen={width:1600,height:860,gap:2,contain:true};

// 가로로 긴 겨울철 합성도(3:1)가 맨 앞이면 혼자 윗줄을 차지하고 나머지는 아랫줄로 간다.
let result=plan([item(3),item(1.25),item(1.25),item(1.25)],screen);
assert.deepEqual(rowsOf(result),[[0],[1,2,3]],'Wide composite takes the top row, the rest go below');

// 실제 크기(1752×666 겨울 합성도 + 902×661 세 장, 뷰어 1156×581)에서도 합성도가 윗줄을 혼자 쓴다.
const real=[item(1752/666,666),item(902/661,661),item(906/661,661),item(902/660,660)];
assert.deepEqual(rowsOf(plan(real,{width:1155,height:557,gap:2,contain:true})),[[0],[1,2,3]]);

// 비슷한 비율 네 장은 화면 비율에 맞춰 2×2가 아니라 한 줄 또는 두 줄 중 더 크게 보이는 쪽을 고른다.
result=plan([item(1.3),item(1.3),item(1.3),item(1.3)],screen);
const total=rowsOf(result).flat();
assert.deepEqual(total,[0,1,2,3],'Order never changes');
assert(result.rows.every(row=>row.height>0));

// 세로로 긴 이미지(겨울 비교용 세로판)는 한 줄에 여러 장 놓인다.
result=plan(Array.from({length:6},()=>item(0.33)),screen);
assert.equal(result.rows.length,1,'Portrait panels sit side by side');

// 원본보다 크게 늘리지 않는다.
result=plan([item(1.3,500)],screen);
assert.equal(result.rows[0].height,500,'Images are not upscaled');

// 화면 높이에 맞출 때는 모든 줄이 화면 안에 들어간다.
result=plan(Array.from({length:9},()=>item(1.3)),screen);
const used=result.rows.reduce((sum,row)=>sum+row.height+6,0)+2*(result.rows.length-1);
assert(used<=screen.height+0.5,'Everything fits on screen');

// 많은 칸(예측경향 달력 등)도 순서를 지키며 계산한다.
result=plan(Array.from({length:28},(_,i)=>item(i%3?1.3:0.9)),screen);
assert.deepEqual(rowsOf(result).flat(),Array.from({length:28},(_,i)=>i));
// 같은 비율이 많으면 줄마다 개수가 고르게 나뉜다(한 줄에 몰리고 마지막 줄만 휑하지 않게).
result=plan(Array.from({length:17},()=>item(0.34,1986)),{width:1155,height:557,gap:2,contain:true});
let counts=Array.from(result.rows,row=>row.indices.length);
assert(Math.max(...counts)-Math.min(...counts)<=1,`Rows are balanced: ${counts}`);
// 32칸(예측경향 달력)도 마찬가지.
result=plan(Array.from({length:32},()=>item(0.3,1986)),{width:1155,height:557,gap:2,contain:true});
counts=Array.from(result.rows,row=>row.indices.length);
assert(Math.max(...counts)-Math.min(...counts)<=1,`Rows are balanced: ${counts}`);
// 안내 칸은 옆 이미지와 같은 모양이 되어, 세로 그림이 안내 칸 높이 제한 때문에 작아지지 않는다.
{
  const portrait={aspect:0.33,maxHeight:2000,extraW:6,extraH:6,images:[]};
  const note={aspect:4/3,maxHeight:420,extraW:6,extraH:6,images:[],placeholder:true};
  const fitted=context.CDSCompareAutoLayout.fitPlaceholders([portrait,note]);
  assert.equal(fitted[1].aspect,0.33);
  const result=plan(fitted,{width:900,height:520,gap:2,contain:true});
  assert.equal(result.rows.length,1);
  assert(result.rows[0].height>480,'Portrait panel fills the viewer height next to a notice');
}
console.log('Compare auto layout: wide-first rows, order kept, portrait rows, no upscaling, screen fit, many panels passed');

// 가로로 긴 합성도 2장 + 일반 이미지 2장은 합성도 한 장 + 일반 한 장씩 두 줄(3+1 / 3+1)로 짝짓는다.
{
  const wide=item(1752/666,666),normal=item(902/1030,1030);
  for(const size of [{width:2000,height:925},{width:1155,height:557},{width:2540,height:1180}]){
    const paired=plan([wide,wide,normal,normal],{...size,gap:2,contain:true});
    assert.deepEqual(rowsOf(paired),[[0,2],[1,3]],'Each wide composite shares a row with one normal image');
    assert.deepEqual(Array.from(paired.order),[0,2,1,3]);
  }
  // 비율이 고르게 퍼진 이미지는 짝짓지 않고 순서도 바꾸지 않는다.
  const spread=plan([item(0.75),item(1.0),item(1.36),item(1.8)],screen);
  assert.equal(spread.order,undefined);
  assert.deepEqual(rowsOf(spread).flat(),[0,1,2,3]);
}

// 상하 맞춤: 폭에 막혀 아래가 비는 배치는 같은 줄 나눔 그대로 높이를 채운다(원본보다 크게는 안 늘림).
{
  const {fillHeight}=context.CDSCompareAutoLayout;
  const tall=Array.from({length:8},()=>item(0.3,1980));
  const fitted=plan(tall,{width:1900,height:800,gap:2,contain:true});
  assert.equal(fitted.rows.length,1);
  assert(fitted.rows[0].height<800-6-1,'Width-limited row leaves space below');
  const filled=fillHeight(tall,fitted,{height:800,gap:2});
  assert.deepEqual(rowsOf(filled),rowsOf(fitted));
  assert(Math.abs(filled.rows[0].height+6-800)<0.5,'Row fills the height');
  const small=Array.from({length:8},()=>item(0.3,500));
  const capped=fillHeight(small,plan(small,{width:1900,height:800,gap:2,contain:true}),{height:800,gap:2});
  assert(capped.rows[0].height<=500+1e-6,'Never upscales past the native height');
}

// 기상청(714)과 자체 생산(715) 그림이 나란히 있어도 둘 다 원본 크기 그대로다(0.1%만 줄여도 흐려진다).
{
  const {shareHeights}=context.CDSCompareAutoLayout;
  const image=(naturalWidth,naturalHeight)=>({aspect:naturalWidth/naturalHeight,maxHeight:naturalHeight,extraW:6,extraH:6,images:[{naturalWidth,naturalHeight}]});
  const shared=shareHeights([image(893,714),image(893,715),image(902,661)]);
  assert.deepEqual(Array.from(shared,info=>info.maxHeight),[714,714,661],'Only near-equal heights are shared');
  const fitted=plan(shared.slice(0,2),{width:1900,height:760,gap:2,contain:true});
  assert.equal(fitted.rows[0].height,714);
  assert(shared.slice(0,2).every(info=>Math.abs(info.aspect*714-893)<1e-9),'Both keep their own width');
}

// KIM(902x661)과 ECMWF(917x652): 넓은 화면에서는 둘 다 원본 크기, 좁으면 같은 비율로 줄이고 화면을 넘지 않는다.
{
  const {shareHeights,imageSize,sharpens}=context.CDSCompareAutoLayout;
  const image=(naturalWidth,naturalHeight)=>({aspect:naturalWidth/naturalHeight,maxHeight:naturalHeight,extraW:6,extraH:6,images:[{naturalWidth,naturalHeight}]});
  const pair=shareHeights([image(902,661),image(917,652)]);
  const size=(info,content)=>Array.from(imageSize(info.images[0],info.bases[0],content));
  const wide=plan(pair,{width:1895,height:790,gap:2,contain:true}).rows[0].height;
  assert.deepEqual(pair.map(info=>size(info,wide)),[[902,661],[917,652]]);
  for(const [width,height] of [[1595,801],[1287,671],[1895,500]]){
    const result=plan(pair,{width,height,gap:2,contain:true});
    const rows=result.rows.map(row=>row.indices.map(i=>size(pair[i],row.height)));
    rows.forEach(row=>assert(row.reduce((sum,[w])=>sum+w+6,0)+2*(row.length-1)<=width));
    assert(rows.reduce((sum,row)=>sum+Math.max(...row.map(([,h])=>h))+6,0)+2*(rows.length-1)<=height+1e-6);
    rows.flat().forEach(([w,h],i)=>assert(Math.abs(w/h-pair[i].images[0].naturalWidth/pair[i].images[0].naturalHeight)<.006,'Not stretched'));
  }
  assert(!sharpens(pair[0].images[0],902) && sharpens(pair[0].images[0],758));
}

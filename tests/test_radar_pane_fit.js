const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','radar-analysis.js'),'utf8').replace(/\r\n/g,'\n');
const start=source.indexOf('function fitRadarPanes('),end=source.indexOf('/* 고른 배치를',start);
const context={RADAR_IMAGE_WIDTH_MARGIN:35,RADAR_IMAGE_HEIGHT_MARGIN:20,RADAR_MIN_IMAGE_SIZE:250};
vm.createContext(context);
vm.runInContext(source.slice(start,end),context);
const fit=(count,width,height)=>{
  const result=context.fitRadarPanes({count,width,height,header:36});
  return result && {...result,sizes:[...result.sizes].map(Math.floor)};
};

test('a PC screen keeps its usual radar layout',()=>{
  for(const count of [1,2,3]) assert.equal(fit(count,1906,930),null,String(count));
  assert.equal(fit(4,2546,930),null);
  // 1920x1080 with four panes used to run off the right edge: same layout, a little smaller
  const wide=fit(4,1906,930);
  assert.equal(wide.layout,'side');
  assert.ok(2*(wide.sizes[0]+37)+(wide.sizes[2]+37)+16<=1906);
});

test('a tablet shows all four panes on one screen',()=>{
  const portrait=fit(4,806,1010);
  assert.equal(portrait.layout,'grid');
  assert.equal(portrait.columns,2);
  const landscape=fit(4,1166,690);
  assert.equal(landscape.layout,'side');
  const [a,b,c,d]=landscape.sizes;
  assert.ok(a===b && c===d && a>c);
  assert.ok(2*(a+37)+(c+37)+16<=1166 && 2*(c+58)+8<=690);
});

test('a tall phone screen gives the first of three panes the full width',()=>{
  assert.equal(fit(3,786,1400).layout,'lead');
  assert.equal(fit(2,786,1400).columns,1);
});

test('a low screen scrolls down instead of sideways',()=>{
  const low=fit(4,726,250);
  assert.equal(low.columns,2);
  assert.ok(low.sizes.every(size=>size>=250 && 2*(size+37)+8<=726));
});

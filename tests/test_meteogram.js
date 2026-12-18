// node --test tests/test_meteogram.js
// 격자·DEM 픽스처는 생산 저장소 코드(public_charts/meteogram/grid.py, dem.py)로 만든다:
//   CDS_PUBLIC_CHARTS=../CDS-Public-Charts python tests/fixtures/make_meteogram_fixture.py
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');
const core=require('../meteogram-core.js');

const fixtures=path.join(__dirname,'fixtures');
const gridBlob=fs.readFileSync(path.join(fixtures,'meteogram_grid.bin'));
const demBlob=fs.readFileSync(path.join(fixtures,'meteogram_dem.bin'));
const expected=JSON.parse(fs.readFileSync(path.join(fixtures,'meteogram_expected.json'),'utf8'));

test('grid header from a short prefix asks for the rest',()=>{
  assert.deepEqual(core.parseGridHeader(gridBlob.subarray(0,8)),{need:12});
  const partial=core.parseGridHeader(gridBlob.subarray(0,40));
  assert.ok(partial.need>40);
  const full=core.parseGridHeader(gridBlob.subarray(0,partial.need));
  assert.equal(full.header.model,'gfs');
  assert.equal(full.dataOffset%8,0);
});

test('grid point choice and decoded series match grid.py select_point',()=>{
  const {header,dataOffset}=core.parseGridHeader(gridBlob);
  const rules=new Set();
  for(const item of expected.grid_cases){
    const chosen=core.selectPoint(header,item.lat,item.lon,item.elevation,item.tie);
    assert.deepEqual([chosen.j,chosen.i,chosen.rule],[item.j,item.i,item.rule],JSON.stringify(item));
    rules.add(chosen.rule);
    const range=core.pointRange(header,dataOffset,chosen.j,chosen.i);
    const series=core.decodePoint(gridBlob.subarray(range.start,range.end+1),header);
    assert.deepEqual(series,item.series);
  }
  assert.deepEqual([...rules].sort(),['all_sea_nearest','land_min_elevation_diff','land_nearest']);
});

test('tie tolerance falls back to the grid header value',()=>{
  const {header}=core.parseGridHeader(gridBlob);
  const item=expected.grid_cases.find(c=>c.tie===50 && c.elevation!==null);
  const chosen=core.selectPoint(header,item.lat,item.lon,item.elevation);
  assert.deepEqual([chosen.j,chosen.i],[item.j,item.i]);
});

test('DEM lookup matches dem.lookup',()=>{
  const {header,dataOffset}=core.parseDemHeader(demBlob);
  for(const item of expected.dem_cases){
    const offset=core.demOffset(header,dataOffset,item.lat,item.lon);
    assert.equal(core.readInt16(demBlob.subarray(offset,offset+2)),item.elevation);
  }
  assert.equal(core.demOffset(header,dataOffset,33.9,126.01),null);
});

test('wind direction is where the wind blows from',()=>{
  assert.equal(Math.round(core.windDirection(0,-5)),0);
  assert.equal(Math.round(core.windDirection(-5,0)),90);
  assert.equal(Math.round(core.windDirection(5,0)),270);
  assert.equal(core.windSpeed(3,4),5);
  assert.equal(core.windSpeed(null,4),null);
});

test('precipitation intervals sum into 6 h bins only when fully covered',()=>{
  const leads=[0,3,6,9,12,18,24];
  const values=[0,1,2,0.5,null,4,1.25];
  const native=core.precipBars('2026121300',leads,values);
  assert.equal(native.length,6);
  assert.equal((native[4].end-native[4].start)/core.HOUR_MS,6);
  const bins=core.precipBars('2026121300',leads,values,6);
  assert.deepEqual(bins.map(b=>b.value),[3,null,4,1.25]);
  assert.equal(new Date(bins[0].end).toISOString(),'2026-12-13T06:00:00.000Z');
});

test('cycle choice uses the newest filled cycle at or before the target',()=>{
  const record={cycles:{'2026121300':{filled:10},'2026121306':{filled:4},'2026121312':{filled:0}}};
  assert.deepEqual(core.chooseCycle(record),{cycle:'2026121306',previous:'2026121300'});
  assert.deepEqual(core.chooseCycle(record,'2026121303'),{cycle:'2026121300',previous:null});
  assert.deepEqual(core.chooseCycle(undefined),{cycle:null,previous:null});
});

test('sample store builds every object with the production keys',()=>{
  const objects=core.buildSample(Date.UTC(2026,11,13,12));
  const index=objects.get('meteogram/index.json');
  assert.deepEqual(Object.keys(index.models),['ecmwf','aifs','gfs','cmc']);
  for(const [model,record] of Object.entries(index.models)){
    for(const entry of Object.values(record.cycles)){
      assert.match(entry.grid,new RegExp(`^meteogram/grid/${model}/\\d{10}\\.[a-f0-9]{12}\\.bin$`));
      const pack=objects.get(entry.stations);
      assert.equal(Object.keys(pack.stations).length,core.SAMPLE_STATIONS.length);
      const {header}=core.parseGridHeader(objects.get(entry.grid));
      assert.equal(header.filled.length,entry.filled);
    }
  }
  assert.ok(objects.get(index.dem.key) instanceof ArrayBuffer);
});

test('nice scale covers the data',()=>{
  const scale=core.niceScale(-3.2,7.9,5);
  assert.ok(scale.min<=-3.2 && scale.max>=7.9);
  assert.ok(core.niceScale(0,0.1,4,{zero:true,minSpan:2}).max>=2);
});

test('height correction uses the standard lapse rate and keeps dew point at or below temperature',()=>{
  assert.equal(core.LAPSE_RATE,0.0065);
  assert.ok(Math.abs(core.heightCorrection(869,269)-3.9)<1e-9);
  assert.ok(Math.abs(core.heightCorrection(40,85.8)+0.2977)<1e-9);
  assert.equal(core.heightCorrection(40,null),null);
  assert.equal(core.heightCorrection(undefined,100),null);
  assert.deepEqual(core.correctedPair(2,1,-1.5),{t:0.5,td:0.5});
  assert.deepEqual(core.correctedPair(2,-3,1),{t:3,td:-3});
  assert.deepEqual(core.correctedPair(null,-3,1),{t:null,td:-3});
  assert.deepEqual(core.correctedPair(2,-3,null),{t:2,td:-3});
});

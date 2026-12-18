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

test('grid header carries the 2 m max/min window starts; pre-12-18 six-field files still parse',()=>{
  const {header}=core.parseGridHeader(gridBlob);
  assert.deepEqual(header.fields.map(f=>f.name),['t2m','td2m','u10','v10','mslp','precip','tmax','tmin']);
  assert.deepEqual(header.extreme_start,[null,0,3,null]);
  const legacy={format:1,model:'gfs',cycle:'2026121300',lat:[34],lon:[126],leads:[0],fields:core.FIELDS.slice(0,6),point_bytes:12};
  const text=new TextEncoder().encode(JSON.stringify(legacy));
  const blob=new Uint8Array(12+text.length);
  blob.set(new TextEncoder().encode(core.GRID_MAGIC));
  new DataView(blob.buffer).setUint32(8,text.length,true);
  blob.set(text,12);
  assert.equal(core.parseGridHeader(blob).header.model,'gfs');
  const changed={...legacy,fields:[...core.FIELDS.slice(0,5),{name:'gust',unit:'m/s',scale:0.01}]};
  const other=new TextEncoder().encode(JSON.stringify(changed));
  const bad=new Uint8Array(12+other.length);
  bad.set(new TextEncoder().encode(core.GRID_MAGIC));
  new DataView(bad.buffer).setUint32(8,other.length,true);
  bad.set(other,12);
  assert.throws(()=>core.parseGridHeader(bad),/요소가 바뀌었습니다/);
});

test('2 m max/min windows: nested GFS bucket values drop, ends widen the bar, shift applies',()=>{
  // GFS: hourly leads inside the 18-24 h bucket (18-19, 18-20, 18-24) and the next bucket's first hour.
  const leads=[18,19,20,24,25];
  const starts=[12,18,18,18,24];
  const t2m=[5,6,7,4,3];
  const tmax=[8,6.5,7.5,7.9,3.4];
  const tmin=[1,5.5,5.5,3.8,2.9];
  const items=core.extremeWindows('2026121300',leads,starts,tmax,tmin,t2m);
  assert.deepEqual(items.map(i=>[i.startLead,i.endLead]),[[12,18],[18,24],[24,25]]);
  // 18-24 h: min 3.8 widened by nothing, max 7.9; 24-25 h: min 2.9; start lead 24 has t2m 4 -> max 4.
  assert.deepEqual(items.map(i=>[i.max,i.min]),[[8,1],[7.9,3.8],[4,2.9]]);
  assert.equal(new Date(items[1].start).toISOString(),'2026-12-13T18:00:00.000Z');
  const shifted=core.extremeWindows('2026121300',leads,starts,tmax,tmin,t2m,-0.5);
  assert.deepEqual(shifted.map(i=>i.max),[7.5,7.4,3.5]);
  // Leads without a window, and old files without extreme_start, draw nothing.
  assert.deepEqual(core.extremeWindows('2026121300',leads,null,tmax,tmin,t2m),[]);
  assert.deepEqual(core.extremeWindows('2026121300',[0,3],[null,0],[null,null],[null,null],[1,2]),[]);
});

test('sample packs carry 2 m max/min except for AIFS',()=>{
  const objects=core.buildSample(Date.UTC(2026,11,13,12));
  const index=objects.get('meteogram/index.json');
  for(const [model,record] of Object.entries(index.models)){
    const entry=Object.values(record.cycles)[0];
    const pack=objects.get(entry.stations);
    const station=Object.values(pack.stations)[0];
    const items=core.extremeWindows(pack.cycle,pack.leads,pack.extreme_start,station.tmax,station.tmin,station.t2m);
    assert.equal(items.length>0,model!=='aifs',model);
    items.forEach(item=>assert.ok(item.max>=item.min));
  }
});

test('daily KST max/min come from windows whose midpoint is in the day, only for full days',()=>{
  // 3 h windows from 2026-12-12 15 UTC (= 12-13 00 KST) for 27 h: one full KST day plus 3 h.
  const leads=[],starts=[],tmax=[],tmin=[],t2m=[];
  for(let lead=15;lead<=42;lead+=3){
    leads.push(lead);starts.push(lead===15?null:lead-3);t2m.push(lead===27?5:lead===21?-3:0);
    tmax.push(lead===27?9:lead===42?20:1);tmin.push(lead===21?-7:-1);
  }
  const windows=core.extremeWindows('2026121200',leads,starts,tmax,tmin,t2m);
  const days=core.dailyExtremes(windows);
  assert.equal(days.length,1);
  assert.equal(new Date(days[0].start).toISOString(),'2026-12-12T15:00:00.000Z');
  assert.deepEqual([days[0].max.value,days[0].min.value],[9,-7]);
  // ▲▼ sit at the hourly extreme inside the window (lead 27 = 03 UTC, lead 21 = 21 UTC), not the window middle.
  assert.equal(new Date(days[0].max.time).toISOString(),'2026-12-13T03:00:00.000Z');
  assert.equal(new Date(days[0].min.time).toISOString(),'2026-12-12T21:00:00.000Z');
  assert.deepEqual(core.dailyExtremes([]),[]);
});

test('relative humidity from temperature and dew point',()=>{
  assert.equal(core.relativeHumidity(10,10),100);
  assert.ok(Math.abs(core.relativeHumidity(20,10)-52.5)<0.5);
  assert.equal(core.relativeHumidity(5,8),100);
  assert.equal(core.relativeHumidity(null,1),null);
});

test('zoom and pan windows stay inside the full range',()=>{
  const H=core.HOUR_MS;
  const full={start:0,end:360*H};
  const half=core.zoomWindow(full,full,180*H,0.5,12*H);
  assert.deepEqual(half,{start:90*H,end:270*H});
  const tight=core.zoomWindow(half,full,100*H,0.01,12*H);
  assert.equal(tight.end-tight.start,12*H);
  const edge=core.zoomWindow({start:0,end:48*H},full,0,0.5,12*H);
  assert.deepEqual(edge,{start:0,end:24*H});
  assert.deepEqual(core.zoomWindow(half,full,180*H,10,12*H),full);
  assert.deepEqual(core.panWindow({start:0,end:24*H},full,-5*H),{start:0,end:24*H});
  assert.deepEqual(core.panWindow({start:300*H,end:348*H},full,20*H),{start:312*H,end:360*H});
});

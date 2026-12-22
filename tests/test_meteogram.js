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
  // 기준 사이클을 정하면 정확히 그 사이클만(없으면 옛 사이클로 대신하지 않는다).
  assert.deepEqual(core.chooseCycle(record,'2026121300'),{cycle:'2026121300',previous:null});
  assert.deepEqual(core.chooseCycle(record,'2026121303'),{cycle:null,previous:null});
  assert.deepEqual(core.previousCycles(record,'2026121306',4),['2026121300']);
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

test('morning min (03:01-09:00 KST) and daytime max (09:01-18:00 KST) per KST day',()=>{
  // Hourly t2m from 2026-12-12 15 UTC (= 12-13 00 KST) for 48 h. 12-13 KST: min 03:01-09:00 = UTC 18:00-00:00, max 09:01-18:00 = UTC 00:00-09:00.
  const leads=[],t2m=[];
  for(let lead=15;lead<=63;lead++){
    leads.push(lead);
    t2m.push(lead===22?-6:lead===28?9:lead===21?-3:lead===24?4:lead===36?-8:lead===31?7:0);
  }
  const days=core.periodExtremes('2026121200',leads,null,null,null,t2m);
  assert.equal(new Date(days[0].start).toISOString(),'2026-12-12T15:00:00.000Z');
  assert.deepEqual([days[0].min.value,days[0].max.value],[-6,9]);
  assert.equal(new Date(days[0].min.time).toISOString(),'2026-12-12T22:00:00.000Z');
  assert.equal(new Date(days[0].max.time).toISOString(),'2026-12-13T04:00:00.000Z');
  // Next KST day: window ends need data to 12-14 18 KST = 12-14 09 UTC = lead 57; here to lead 63, so both exist; the -8 at lead 36 is in 12-13 KST evening (not a period).
  assert.equal(days.length,2);
  assert.ok(days[1].min && days[1].max);
  // A forecast that stops before the end of a window gives no value for it; a window that begins before the cycle does not either.
  const short=core.periodExtremes('2026121200',[15,16,17,18,19,20,21,22,23,24,25],null,null,null,[1,1,1,1,1,1,1,-1,1,1,1]);
  assert.equal(short.length,1);
  assert.equal(short[0].min.value,-1);
  assert.equal(short[0].max,null);
  assert.deepEqual(core.periodExtremes('2026121203',[0,1,2,3,4,5,6],null,null,null,[1,2,3,4,5,6,7]),[]);
  // Model windows that lie fully inside a period are candidates too (3 h tmin 06-09 KST = 21-24 UTC lead 24).
  const tmax=leads.map(()=>null),tmin=leads.map(()=>null),starts=leads.map(()=>null);
  const k=leads.indexOf(24);
  starts[k]=21;tmax[k]=2;tmin[k]=-7.5;
  const withWindow=core.periodExtremes('2026121200',leads,starts,tmax,tmin,t2m);
  assert.equal(withWindow[0].min.value,-7.5);
  assert.deepEqual(core.periodExtremes('2026121200',[],null,null,null,[]),[]);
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

test('12-21 additions: wet bulb, snow ratio parity, accumulation, multi-model extremes', () => {
  // Wet bulb lies between dewpoint and temperature, equals both when saturated.
  const tw = core.wetBulb(10, 0, 1013);
  assert.ok(tw > 0 && tw < 10);
  assert.ok(Math.abs(core.wetBulb(5, 5, 1000) - 5) < 0.01);
  assert.ok(Math.abs(core.stationPressure(1013, 10, 0) - 1013) < 1e-9);
  assert.ok(core.stationPressure(1013, 10, 800) < 930);
  // Same coefficients as public_charts/diagnostics.snow_ratio: 3 mm/3h, -2 C, RH 90 %, T850 -10 C -> 5.0 cm.
  assert.ok(Math.abs(core.snowDepth(3, -2, 90, -10, 3) - 3 * (-3.738 * Math.log(3) + 20.784) / 10) < 1e-9);
  assert.strictEqual(core.snowDepth(3, 3, 95, -3, 3), 0);
  // Hourly leads are summed into 3 h windows; T850 every 3 h is interpolated where missing.
  const w = core.snowWindows('2026122100', [0, 1, 2, 3, 6], [0, 1, 1, 1, 2], [-2, -2, -2, -2, -2], [-3, -3, -3, -3, -3], [-10, null, null, -10, null]);
  assert.deepStrictEqual(w.leads, [0, 3, 6]);
  assert.ok(w.values[1] > 0);
  assert.strictEqual(w.values[2], null); // no T850 after +3 h
  assert.deepStrictEqual(core.accumulate([{start: 0, end: 6, value: 1}, {start: 6, end: 12, value: 2}]).map(p => p.value), [0, 1, 3]);
  const day = start => ({start, min: {value: -1, time: start + 6 * 3600e3}, max: {value: 5, time: start + 15 * 3600e3}});
  const other = start => ({start, min: {value: -3, time: start + 8 * 3600e3}, max: {value: 7, time: start + 13 * 3600e3}});
  const ens = core.ensembleExtremes([[day(0)], [other(0)], [{start: 86400e3, min: null, max: null}]]);
  assert.strictEqual(ens.length, 1);
  assert.deepStrictEqual([ens[0].max.max, ens[0].max.mean, ens[0].max.min, ens[0].max.time], [7, 6, 5, 15 * 3600e3]);
  assert.deepStrictEqual([ens[0].min.max, ens[0].min.mean, ens[0].min.min, ens[0].min.time], [-1, -2, -3, 6 * 3600e3]); // fixed at 06 and 15 KST, not the mean of 06/08 and 15/13
  assert.strictEqual(core.ensembleExtremes([[day(0)]]).length, 0); // one model is not an ensemble
});

test('between leads: the value on the line, none outside the forecast or across a broken line',()=>{
  const H=core.HOUR_MS,times=[0,3,6,12,18,36].map(h=>h*H);
  const values=[0,3,null,9,12,20];
  const at=h=>{
    const around=core.leadsAround(times,h*H,k=>values[k]!==null,12*H);
    return around&&core.mix(values[around.before],values[around.after],around.ratio);
  };
  assert.equal(at(3),3);        // a lead keeps its own value
  assert.equal(at(1),1);
  assert.equal(at(6),5);        // an empty lead is bridged from 3 h to 12 h, as the line is
  assert.equal(at(15),10.5);
  assert.equal(at(24),null);    // 18 h gap: the line breaks
  assert.deepEqual([at(-1),at(37)],[null,null]);
  assert.equal(core.leadsAround([],0,()=>true,12*H),null);
});

test('value table label: cycle hour and lead, a star when the lead is interpolated',()=>{
  const H=core.HOUR_MS,cycle='2026122200',base=core.cycleTime(cycle);
  assert.equal(core.leadLabel(cycle,base+63*H,false),'00Z +63h');
  assert.equal(core.leadLabel(cycle,base+32*H,true),'00Z +32h*');
  assert.equal(core.leadLabel('2026122206',base+6*H,false),'06Z +0h');
  assert.equal(core.leadLabel('2026122206',base,false),'06Z'); // before this cycle: no lead
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8');
  assert.match(page,/별표\(\*\) 예측시각은 선형보간에 따른 내삽값<\/small>/);
});

test('snow follows the charts: KMA display windows from the cutover cycle, 3 h-equivalent before it',()=>{
  const cycle=core.KMA_SNOW_WINDOW_CUTOVER,old='2026122206';
  assert.deepEqual([core.kmaSnowWindow(old),core.kmaSnowWindow(cycle),core.kmaSnowWindow(null)],[false,true,false]);
  const leads=[],precip=[],t=[],td=[],t850=[];
  for(let lead=0;lead<=120;lead+=3){
    leads.push(lead);precip.push(lead?1+lead%9/10:0);t.push(-4+5*Math.sin(lead/17));td.push(-6+5*Math.sin(lead/17));t850.push(-8+4*Math.cos(lead/23));
  }
  const at=lead=>lead/3;
  const rain=(a,b)=>leads.reduce((sum,lead,k)=>lead>a && lead<=b?sum+precip[k]:sum,0);
  const depth=(a,b,hours)=>core.snowDepth(rain(a,b),t[at(b)],core.relativeHumidity(t[at(b)],td[at(b)]),t850[at(b)],hours);
  const snow=core.snowWindows(cycle,leads,precip,t,td,t850);
  assert.deepEqual(snow.leads,[...Array.from({length:29},(_,k)=>3*k),90,96,102,108,114,120]);
  const value=lead=>snow.values[snow.leads.indexOf(lead)];
  assert.equal(value(84),depth(81,84,null));
  assert.equal(value(90),depth(84,90,null));
  for(const end of [108,120]) assert.ok(Math.abs(value(end-6)+value(end)-depth(end-12,end,null))<1e-9);
  // The two 6 h bars of a 12 h window add up to the chart's window.
  const bars=core.precipBars(cycle,snow.leads,snow.values,6);
  assert.equal(bars.length,20);
  assert.ok(bars.every(bar=>bar.value!==null));
  const before=core.snowWindows(old,leads,precip,t,td,t850);
  assert.equal(before.leads.length,leads.length);
  assert.equal(before.values[at(90)],depth(87,90,3));
  // Without scaling 12 mm in 12 h gives less snow than the same rate over 3 h.
  assert.ok(core.snowDepth(12,-3,80,-10,null)<core.snowDepth(12,-3,80,-10,12));
});

test('a 12 h window puts its snow in the half that could snow',()=>{
  const cycle=core.KMA_SNOW_WINDOW_CUTOVER;
  const run=(t102,precip)=>core.snowWindows(cycle,[96,102,108],[null,...precip],[-2,t102,-2],[-4,t102-2,-4],[-10,-10,-10]).values;
  const total=core.snowDepth(8,-2,core.relativeHumidity(-2,-4),-10,null);
  assert.deepEqual(run(8,[6,2]),[0,0,total]); // rain first, snow after
  const both=run(-1,[6,2]);
  assert.ok(Math.abs(both[1]-total*0.75)<1e-9 && Math.abs(both[2]-total*0.25)<1e-9);
  assert.deepEqual(run(-1,[0,0]),[0,0,0]);
  assert.deepEqual(run(-1,[null,2]),[0,null,null]);
});

test('observed sums start with the forecast: the bars before it are left out',()=>{
  const H=core.HOUR_MS,start=core.cycleTime('2026122012');
  // Winter ASOS: 3-hour amounts at 00, 03, 06 ... UTC, 0 in between. The file starts at 00 UTC, 12 h before the forecast.
  const amounts={3:2.3,6:4.8,9:7.7,12:6.2,15:6.2,18:0.1};
  const times=[],rn=[],sd3=[];
  for(let h=0;h<=24;h++){times.push(start+(h-12)*H);rn.push(amounts[h]||0);sd3.push(h%3?null:amounts[h]||0);}
  const forecast=core.precipBars('2026122012',[0,3,6,9,12],[0,1,1,1,1],6);
  for(const bins of [core.obsPrecipBins(times,rn,6),core.obsSnowBins(times,sd3,6)]){
    assert.equal(core.accumulate(bins).at(-1).value,27.3);
    const kept=core.barsFrom(bins,start);
    // Same 6 h intervals as the forecast bars, and the sum starts from 0 at the same time.
    assert.deepEqual(kept.map(bar=>[bar.start,bar.end]),forecast.map(bar=>[bar.start,bar.end]));
    assert.deepEqual(core.accumulate(kept).map(point=>point.value),[0,6.3,6.3]);
    assert.equal(core.accumulate(kept)[0].time,core.accumulate(forecast)[0].time);
  }
  assert.equal(core.barsFrom(forecast,null),forecast);
});

test('graph order: arrows step over hidden graphs, a saved order survives new and unknown names',()=>{
  const all=['a','b','c','d','e'];
  const shown=new Set(['a','c','e']);
  assert.deepEqual(core.moveInOrder(all,shown,'e',-1),['a','b','e','c','d']);
  assert.deepEqual(core.moveInOrder(all,shown,'a',1),['b','c','a','d','e']);
  assert.equal(core.moveInOrder(all,shown,'a',-1),all);
  assert.equal(core.moveInOrder(all,shown,'e',1),all);
  assert.equal(core.moveInOrder(all,shown,'b',1),all);
  assert.deepEqual(core.moveInOrder(core.moveInOrder(all,shown,'c',1),shown,'c',-1).filter(id=>shown.has(id)),['a','c','e']);
  assert.deepEqual(core.normalizeOrder(null,all),all);
  assert.deepEqual(core.normalizeOrder(['x'],all),all);
  assert.deepEqual(core.normalizeOrder(['e','a','e','x','c'],all),['e','a','b','c','d']);
  assert.deepEqual(core.normalizeOrder(['c','b'],all),['a','c','d','e','b']);
});

test('guidance opens with temperature, humidity, wind, precipitation and 500 hPa height, in that order',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8');
  const elements=page.slice(page.indexOf('const ELEMENTS=['),page.indexOf('// 값 표(툴팁) 열 순서'));
  assert.deepEqual([...elements.matchAll(/\{id:'(\w+)'.*on:true/g)].map(match=>match[1]),['t2m','rh','wind10','precip','z500']);
});

test('settings line: run time, forecast length, station, position; a position needs no button',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8');
  const head=page.slice(page.indexOf("cell('자료생산시각'"),page.indexOf('ui.gridCards,\nel('));
  assert.deepEqual([...head.matchAll(/cell\('([^']+)'|(pointForm)/g)].map(match=>match[1]||match[2]),['자료생산시각','예보기간','지점','pointForm']);
  assert.match(page,/DAY_NAMES=\{5:'5일\(단기\)',10:'10일\(중기\)',15:'15일\(중장기\)'\}/);
  assert.doesNotMatch(page,/geolocation|내 위치/);
});

test('station fit: no order before enough dates, the best model and those as good',()=>{
  const objects=core.buildSample(Date.UTC(2026,11,22));
  const file=objects.get('verify/stations.json');
  const [near,middle,far]=core.stationFit(file,'47108');
  assert.deepEqual([near.label,middle.label,far.label],['1~3일','4~7일','8~10일']);
  assert.deepEqual(near.elements.t2m,{best:'aifs',second:'ecmwf'});
  assert.deepEqual(near.elements.wind,{best:'gfs',second:'aifs'});
  assert.deepEqual(middle.elements.rain,{periods:3});
  assert.equal(far.ready,false);
  assert.deepEqual([far.days,far.need,far.readyOn],[8,14,'20261228']);
  assert.deepEqual(far.elements,{});
  // A station the file does not hold still says how long to wait; no file, no line.
  assert.deepEqual(core.stationFit(file,'47999')[0].elements,{});
  assert.equal(core.stationFit(null,'47108'),null);
});

test('elevation correction: standard lapse rate, dew point kept at or below, extremes moved alike',()=>{
  assert.ok(Math.abs(core.heightCorrection(869,269)-3.9)<1e-9);
  assert.ok(Math.abs(core.heightCorrection(40,85.8)+0.2977)<1e-9);
  assert.equal(core.heightCorrection(40,null),null);
  assert.equal(core.heightCorrection(undefined,100),null);
  assert.deepEqual(core.correctedPair(2,1,-1.5),{t:0.5,td:0.5});
  assert.deepEqual(core.correctedPair(2,-3,1),{t:3,td:-3});
  assert.deepEqual(core.correctedPair(null,-3,1),{t:null,td:-3});
  assert.deepEqual(core.correctedPair(2,2.4,0),{t:2,td:2.4});  // off: the grid values untouched
  const days=[{start:0,min:{value:-4,time:1},max:null}];
  assert.deepEqual(core.shiftPeriods(days,1.5),[{start:0,min:{value:-2.5,time:1},max:null}]);
  assert.equal(core.shiftPeriods(days,0),days);
  assert.equal(days[0].min.value,-4);
});

test('station fit: the corrected order follows the elevation box, other elements stay',()=>{
  const file=core.buildSample(Date.UTC(2026,11,22)).get('verify/stations.json');
  const raw=core.stationFit(file,'47108')[0].elements,on=core.stationFit(file,'47108',true)[0].elements;
  assert.equal(raw.t2m.best,'aifs');
  assert.equal(on.t2m.best,'ecmwf');
  assert.deepEqual(on.wind,raw.wind);
  assert.deepEqual(Object.keys(on),Object.keys(raw));
  // A file without corrected orders falls back to the order it has.
  delete file.stations['47108'].d1_3.t2m_corrected;
  assert.deepEqual(core.stationFit(file,'47108',true)[0].elements.t2m,raw.t2m);
});

test('a forecast that starts at +1 h gets an empty lead 0; one that starts at 0 is unchanged',()=>{
  const own=core.fromHourZero([1,2],{t2m:[5,6],t850:[]});
  assert.deepEqual(own,{leads:[0,1,2],values:{t2m:[null,5,6],t850:[]}});
  assert.deepEqual(core.precipBars('2026122300',own.leads,[null,1,1],1),core.precipBars('2026122300',[0,1,2],[0,1,1],1));
  const same=core.fromHourZero([0,1],{t2m:[4,5]});
  assert.deepEqual(same,{leads:[0,1],values:{t2m:[4,5]}});
});

/* Open-Meteo WeatherNext 3: 응답 모양은 공개 문서와 서버 소스(JsonWriter.swift, ModelMetaJson.swift)를 따른 가짜 자료 */
function openMeteoFixture(cycle,change){
  const start=core.cycleTime(cycle)/1000;
  const time=Array.from({length:361},(_,h)=>start+h*3600);
  const json={latitude:37.55,longitude:126.95,generationtime_ms:1,utc_offset_seconds:0,timezone:'GMT',timezone_abbreviation:'GMT',
    hourly_units:{time:'unixtime',...core.OPEN_METEO.units},
    hourly:{time,temperature_2m:time.map((_,h)=>h/10),dew_point_2m:time.map((_,h)=>h/10-5),pressure_msl:time.map(()=>1020),
      precipitation:time.map(()=>0.5),wind_speed_10m:time.map(()=>5),wind_direction_10m:time.map(()=>270)}};
  if(change) change(json);
  return json;
}

test('Open-Meteo request: one point, raw grid value, exactly the 0-360 h of one run',()=>{
  const url=new URL(core.openMeteoUrl(37.5714,126.9658,'2026122118'));
  assert.equal(url.origin+url.pathname,'https://ensemble-api.open-meteo.com/v1/ensemble');
  const query=Object.fromEntries(url.searchParams);
  assert.equal(query.models,'google_weathernext3_ensemble_mean');
  assert.equal(query.elevation,'nan');
  assert.equal(query.wind_speed_unit,'ms');
  assert.deepEqual([query.start_hour,query.end_hour],['2026-12-21T18:00','2027-01-05T18:00']);
});

test('Open-Meteo run time comes from meta.json and must be a 6-hourly run',()=>{
  const time=core.cycleTime('2026122118')/1000;
  assert.equal(core.openMeteoCycle({last_run_initialisation_time:time}),'2026122118');
  for(const bad of [null,{},{last_run_initialisation_time:0},{last_run_initialisation_time:time+3600}]){
    assert.throws(()=>core.openMeteoCycle(bad));
  }
});

test('Open-Meteo answer becomes hourly leads; lead 0 belongs to an earlier run and stays empty',()=>{
  const cycle='2026122118';
  const {leads,values,grid}=core.openMeteoSeries(openMeteoFixture(cycle),cycle);
  assert.deepEqual([leads[0],leads[360],leads.length],[0,360,361]);
  assert.deepEqual([values.t2m[0],values.t2m[1],values.t2m[360]],[null,0.1,36]);
  assert.deepEqual([values.precip[0],values.u10[0]],[null,null]);
  // 서풍 5 m/s
  assert.equal(core.windSpeed(values.u10[1],values.v10[1]),5);
  assert.equal(Math.round(core.windDirection(values.u10[1],values.v10[1])),270);
  assert.deepEqual([values.t850,values.z500,grid.terrain_m],[[],[],null]);
  const bars=core.precipBars(cycle,leads,values.precip,6);
  assert.equal(bars.length,60);
  assert.ok(bars.every(bar=>bar.value===3));
  // 850 hPa 기온이 없으면 적설은 0이 아니라 빈 값
  const snow=core.snowWindows(cycle,leads,values.precip,values.t2m,values.td2m,values.t850);
  assert.ok(core.precipBars(cycle,snow.leads,snow.values,6).every(bar=>bar.value===null));
});

test('Open-Meteo gaps stay gaps; other units or an empty answer are refused',()=>{
  const cycle='2026122118';
  const gap=core.openMeteoSeries(openMeteoFixture(cycle,json=>{
    json.elevation=42;
    json.hourly.temperature_2m[5]=null;
    Object.values(json.hourly).forEach(list=>{list.length=200;});
  }),cycle);
  assert.deepEqual([gap.values.t2m[5],gap.values.t2m[199],gap.values.t2m[200],gap.grid.terrain_m],[null,19.9,null,42]);
  assert.throws(()=>core.openMeteoSeries(openMeteoFixture(cycle,json=>{json.hourly_units.wind_speed_10m='km/h';}),cycle));
  assert.throws(()=>core.openMeteoSeries(openMeteoFixture(cycle,json=>{delete json.hourly.precipitation;}),cycle));
  assert.throws(()=>core.openMeteoSeries(openMeteoFixture(cycle,json=>{json.hourly.temperature_2m.fill(null);}),cycle));
  assert.throws(()=>core.openMeteoSeries({error:true,reason:'x'},cycle));
});

test('WeatherNext 3 is off for everyone until sharing is allowed',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8');
  assert.match(page,/const WN3_PUBLIC=false;/);
});

test('station fit with WeatherNext 3: its own ranking once ready, the usual one until then',()=>{
  const file=core.buildSample(Date.UTC(2026,11,22)).get('verify/stations.json');
  const before=JSON.stringify(file);
  const rank=order=>({t2m:{order,score:[1,2],near:[1,0]}});
  const guest=ready=>({format:1,min_days:14,groups:{d1_3:{leads:[6,72],models:['aifs','weathernext'],days:14,ready},d4_7:{leads:[78,168],models:[],days:3,ready:false}},
    stations:ready?{'47108':{d1_3:rank(['weathernext','aifs'])}}:{}});
  assert.equal(core.fitWithGuest(file,null),file);
  assert.equal(core.fitWithGuest(null,guest(true)),null);
  assert.equal(core.fitWithGuest(file,guest(false)),file);
  const [near,middle]=core.stationFit(core.fitWithGuest(file,guest(true)),'47108');
  assert.deepEqual(near.elements,{t2m:{best:'weathernext',second:null}});
  assert.deepEqual(middle,core.stationFit(file,'47108')[1]);
  assert.equal(JSON.stringify(file),before);
});

test('minimap: the drawing, the station dots and a click use one projection inside the data box',()=>{
  const map=require('../meteogram-map.js');
  const data=JSON.parse(fs.readFileSync(path.join(__dirname,'..','meteogram-map.json'),'utf8'));
  assert.deepEqual(data.box,core.BOX);
  const view=map.projection(core.BOX,400);
  for(const [lat,lon] of [[37.57,126.97],[33.51,126.53],[38.7,132],[33,124.5]]){
    assert.deepEqual(map.positionAt(core.BOX,view,view.x(lon),view.y(lat)),{lat,lon});
  }
  assert.deepEqual(map.positionAt(core.BOX,view,-5,view.height+5),{lat:33,lon:124.5});
  // Same units as the shapes: the easternmost land point is Dokdo.
  const zoom=view.scale/data.units_per_degree;
  let east=0;
  for(const part of data.land.match(/M[^M]+/g)){
    const numbers=part.match(/-?\d+/g).map(Number);
    let x=numbers[0];
    for(let k=2;k<numbers.length;k+=2) x+=numbers[k];
    east=Math.max(east,x*zoom);
  }
  assert.ok(Math.abs(view.lon(east)-131.87)<0.01,String(view.lon(east)));
  const places=[{id:'a',lat:37.57,lon:126.97},{id:'b',lat:37.48,lon:126.62}];
  assert.equal(map.nearest(places,view,view.x(126.97)+3,view.y(37.57),9).id,'a');
  assert.equal(map.nearest(places,view,view.x(128),view.y(36),9),null);
});

test('minimap shapes load only when the map is opened, and stay small',()=>{
  const root=path.join(__dirname,'..');
  assert.doesNotMatch(fs.readFileSync(path.join(root,'meteogram.html'),'utf8'),/meteogram-map\.json/);
  assert.doesNotMatch(fs.readFileSync(path.join(root,'meteogram.js'),'utf8'),/meteogram-map\.json/);
  assert.ok(fs.statSync(path.join(root,'meteogram-map.json')).size<60000);
});

test('minimap marks redrawn under the mouse never take the press, so a shaky click still counts',()=>{
  const code=fs.readFileSync(path.join(__dirname,'..','meteogram-map.js'),'utf8');
  assert.match(code,/marks=node\('g',\{'pointer-events':'none'\}\)/);
});

test('a partial read never downloads the 1.1 GB terrain file, and replaced files are looked up again',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8');
  const store=page.slice(page.indexOf('const WHOLE_FILE_MAX='),page.indexOf('function sampleStore(){'));
  const calls=[];
  const answer=(status,size)=>({status,headers:new Map([['content-length',String(size)]]),arrayBuffer:async()=>new Uint8Array([1,2,3,4]).buffer});
  const run=answers=>new Function('fetch',store+"return httpStore('https://x.test/');")(async(url,options)=>{calls.push(options.signal);return answers.shift();});
  return (async()=>{
    const big=1108080928;
    assert.equal((await run([answer(200,big),answer(206,2)]).range('dem',0,1)).byteLength,4);
    assert.deepEqual(calls.map(signal=>signal.aborted),[true,false]);
    await assert.rejects(run([answer(200,big),answer(200,big),answer(200,big)]).range('dem',0,1),/부분 읽기 실패/);
    assert.equal((await run([answer(200,4)]).range('small',1,2)).byteLength,2);
    await assert.rejects(run([answer(404,0)]).range('grid',0,1),/HTTP 404$/);
  })();
});

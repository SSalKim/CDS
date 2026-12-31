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

test('station-head values behind the grid are read at their own nearest point',()=>{
  const {header,dataOffset}=core.parseGridHeader(gridBlob);
  assert.equal(core.stationHeadPoint(header,dataOffset,37,127),null);
  const own={...header,station_head:{fields:['t2m','td2m'],lat:[37,37.05,37.1],lon:[127,127.05]}};
  const leads=header.leads.length,scale=header.fields.find(field=>field.name==='t2m').scale;
  // Point n holds n for temperature and -n for dewpoint at every lead.
  const extra=Buffer.alloc(3*2*2*leads*2);
  for(let n=0;n<6;n++) for(let f=0;f<2;f++) for(let k=0;k<leads;k++) extra.writeInt16LE(f?-n:n,((n*2+f)*leads+k)*2);
  const end=dataOffset+header.lat.length*header.lon.length*header.point_bytes;
  const blob=Buffer.concat([gridBlob.subarray(0,end),extra]);
  const point=core.stationHeadPoint(own,dataOffset,37.06,127.04);
  assert.deepEqual([point.lat,point.lon],[37.05,127.05]);
  const values=core.decodePoint(blob.subarray(point.start,point.end+1),point.header);
  assert.deepEqual(Object.keys(values),['t2m','td2m']);
  assert.ok(values.t2m.every(value=>Math.abs(value-3*scale)<1e-9) && values.td2m.every(value=>Math.abs(value+3*scale)<1e-9));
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
  // Marks stay on 04-09 and 10-18 KST: a window whose coldest (warmest) hour is its 03 (09) KST start is marked at the next one inside.
  const edge=leads.map(()=>null),high=leads.map(()=>null),low=leads.map(()=>null);
  const falling=leads.map(lead=>lead===18?-9:lead===20?-5:lead===24?12:lead===26?11:0); // 03, 05, 09, 11 KST
  [[21,18],[27,24]].forEach(([end,start])=>{const n=leads.indexOf(end);edge[n]=start;high[n]=13;low[n]=-10;});
  const marks=core.periodExtremes('2026121200',leads,edge,high,low,falling)[0];
  assert.deepEqual([marks.min.value,(marks.min.time-marks.start)/core.HOUR_MS],[-10,5]);
  assert.deepEqual([marks.max.value,(marks.max.time-marks.start)/core.HOUR_MS],[13,11]);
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
  assert.deepStrictEqual([ens[0].max.max, ens[0].max.mean, ens[0].max.min, ens[0].max.time], [7, 6, 5, 14 * 3600e3]);
  assert.deepStrictEqual([ens[0].min.max, ens[0].min.mean, ens[0].min.min, ens[0].min.time], [-1, -2, -3, 7 * 3600e3]); // mean of the models' own hours (06/08 and 15/13 KST), not fixed at 06 and 15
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

test('value table label: cycle hour and lead, the star of an interpolated value stands at the value',()=>{
  const H=core.HOUR_MS,cycle='2026122200',base=core.cycleTime(cycle);
  const range=[base+6*H,base+168*H];
  assert.equal(core.leadLabel(cycle,base+63*H,range),'00Z +63h');
  assert.equal(core.leadLabel('2026122206',base+6*H,range),'06Z +0h');
  assert.equal(core.leadLabel(cycle,base+168*H,range),'00Z +168h');
  assert.equal(core.leadLabel('2026122206',base,range),'06Z'); // before this cycle: no lead
  assert.equal(core.leadLabel(cycle,base+240*H,range),'00Z'); // past the model's last lead
  assert.equal(core.leadLabel(cycle,base+3*H,range),'00Z'); // before its first lead
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8');
  assert.match(page,/<span class="mg-tip-star[^>]*>\*선형보간<\/span>/);
  // The star hangs outside the number, so the decimal points of a column stay in line.
  const css=fs.readFileSync(path.join(__dirname,'..','meteogram.css'),'utf8');
  assert.match(css,/\.mg-star\{position:absolute;left:100%;/);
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

test('snow of a run whose pressure levels start at +6 h, and of one without any (WeatherNext 3 at 00/12Z and 06/18Z)',()=>{
  const leads=[0,1,2,3,4,5,6,9,12];
  const cold=leads.map(()=>-3),dry=leads.map(()=>-5),rain=leads.map(lead=>lead?0.5:null);
  // The window before the first level takes its value; one that starts later than +12 h gives none.
  const own=first=>core.snowWindows('2026122300',leads,rain,cold,dry,leads.map(lead=>lead>=first?-9:null)).values;
  assert.ok(own(6).slice(1).every(value=>value>0));
  assert.deepEqual(own(6),own(0));
  assert.equal(core.snowWindows('2026122300',[0,3,18],[null,1,1],[-3,-3,-3],[-5,-5,-5],[null,null,-9]).values[1],null);
  assert.deepEqual(core.snowWindows('2026122306',leads,rain,cold,dry,[]).values.slice(1),[null,null,null,null]);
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
  const times=[],rn=[],depth=[];
  let ground=0;
  for(let h=0;h<=24;h++){times.push(start+(h-12)*H);rn.push(amounts[h]||0);depth.push(ground=Math.round((ground+(amounts[h]||0))*10)/10);}
  const forecast=core.precipBars('2026122012',[0,3,6,9,12],[0,1,1,1,1],6);
  for(const bins of [core.obsPrecipBins(times,rn,6),core.binBars(core.obsSnow(times,depth,times.map(()=>0)),6)]){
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
  assert.ok(fs.statSync(path.join(root,'meteogram-map.json')).size<80000);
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

test('value table: blank without data, a dash only for no rain or snow at all and for the direction of a calm wind',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8').replace(/\r\n/g,'\n');
  const between=(from,to)=>{
    assert.ok(page.includes(from) && page.indexOf(to)>page.indexOf(from),from);
    return page.slice(page.indexOf(from),page.indexOf(to));
  };
  const {tooltipCell,extremeText}=new Function('C','HOUR','LINE_GAP','PRECIP_HOURS','state','barsFor','ownBars',
    [['function noNegativeZero(','/* 해발고도'],['function compass(','/* ---------- 화면 골격'],['function valueOf(','function windAt('],
      ['function windAt(','\n}\n'],['/* 아침최저·낮최고 칸','/* 모델 이름 옆'],['/* 강수와 적설 칸','function showTooltip(']]
      .map(([from,to])=>to==='\n}\n'?page.slice(page.indexOf(from),page.indexOf(to,page.indexOf(from))+3):between(from,to)).join('\n')
      +'\nreturn {tooltipCell,extremeText};')(
    core,core.HOUR_MS,6*core.HOUR_MS,6,{sumStart:0,barStart:0},(element,s)=>s.bars,(element,s)=>s.bars);
  const start=core.cycleTime('2026122318'),times=[1,2,3].map(h=>start+h*core.HOUR_MS);
  const series=(list,amount=null,obs=false)=>({obs,times,values:{x:list,u:list,v:list.map(value=>value===null?null:0)},bars:[{start,end:times[2],value:amount}]});
  const cell=(element,s,k=1,part)=>tooltipCell(element,s,k,times[element.bars?2:1],part);
  const temperature={field:'x'},wind={barbsOnly:true,u:'u',v:'v'},snow={bars:'snow'},rain={bars:'rain'},none=[null,null,null];
  // WeatherNext 3 has no upper air and no snow at 06/18 UTC; a gap of the observations is blank too.
  for(const s of [series(none),series([1,null,3],null,true)])
    assert.deepEqual([cell(temperature,s),cell(wind,s),cell(snow,s),cell(snow,s,1,'acc'),cell(rain,s)],['','','','','']);
  assert.deepEqual([extremeText(null,'min'),extremeText({min:{value:-3.04}},'min'),extremeText({min:{value:1}},'max')],['','-3.0','']);
  const amounts=[0,0.001,0.049,0.05,0.1,2];
  for(const [element,part] of [[snow,'bar'],[snow,'acc'],[rain,'bar'],[rain,'acc']])
    assert.deepEqual(amounts.map(value=>cell(element,series(none,value),1,part)),['-','0.0','0.0','0.1','0.1','2.0']);
  assert.deepEqual([0,0.3,0.5,0.6,4].map(speed=>cell(wind,series([speed,speed,speed]))),['- 0.0','- 0.3','- 0.5','서 0.6','서 4.0']);
  assert.deepEqual([0.5,4].map(speed=>cell({...wind,knots:true},series([speed,speed,speed]))),['- 1','서 8']);
  // Before the forecast there are only analyses 6 or 12 hours apart: nothing is filled in between.
  assert.equal(cell(temperature,{...series([1,null,3]),begin:times[2]}),'');
  assert.match(cell(wind,series([0.2,null,0.4]),1),/^<span class="mg-between">- 0\.3<i class="mg-star">\*<\/i></);
});

test('wind barbs of every row stand at the same hours',()=>{
  assert.deepEqual([20,8,7.3,4,2,1].map(width=>core.barbStep(width,17)),[1,3,3,6,12,24]);
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8');
  const source=page.slice(page.indexOf('function barbPanelSvg('),page.indexOf('function panelSvg('));
  const start=core.cycleTime('2026122900'),hours=(from,every)=>Array.from({length:Math.ceil((73-from)/every)},(_,k)=>start+(from+k*every)*core.HOUR_MS);
  const drawn=(hourWidth,times)=>{
    const xs=[],frame={start,end:start+72*core.HOUR_MS,left:0,right:0,width:72*hourWidth,x:time=>(time-start)/core.HOUR_MS*hourWidth};
    new Function('C','HOUR','BARB_HOUR_MIN','hasData','panelTitle','verticalGrid','windAt','barbSvg','escapeHtml','panelFit',source+'\nreturn barbPanelSvg;')(
      core,core.HOUR_MS,11,()=>true,()=>'',()=>'',()=>({speed:3,direction:90}),x=>{xs.push(Math.round(x/hourWidth));return '';},String,()=>'')(
      {id:'wind10',title:''},[{role:'current',times,info:{short:'',color:''}}],frame,false);
    return xs;
  };
  // Hourly observations that begin at 01 UTC, a 3-hourly and a 6-hourly model.
  const [obs,three,six]=[hours(1,1),hours(0,3),hours(0,6)].map(times=>drawn(7.3,times));
  assert.deepEqual(obs,three);
  assert.ok(obs.length>15 && obs.every(hour=>hour%3===0));
  assert.deepEqual(six,obs.filter(hour=>hour%6===0));
  assert.equal(drawn(12,hours(1,1)).length,71);  // one barb per hour where an hour is wide enough
});

test('running totals follow the data step; between two data times only model rain is interpolated',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8');
  const pick=(from,to)=>page.slice(page.indexOf(from),page.indexOf(to,page.indexOf(from)));
  const totalText=new Function('C','ownBars',pick('function noNegativeZero(','/* 해발고도')+pick('function starred(','function betweenText(')+pick('/* 강수와 적설 칸','function showTooltip(')+'\nreturn totalText;')(core,(element,s)=>s.bars);
  const start=core.cycleTime('2026122800'),at=h=>start+h*core.HOUR_MS;
  const model={bars:core.precipBars('2026122800',[0,1,2,3,6,9],[null,0.4,0,1.2,3,null])};
  const read=(bars,s,hours)=>hours.map(h=>totalText({bars},s,at(h)));
  assert.deepEqual(read('rain',model,[0,1,2,3,6,7,9,10]),['','0.4','0.4','1.6','4.6','','','']);
  assert.equal(read('rain',model,[4])[0],'<span class="mg-between">2.6<i class="mg-star">*</i></span>');
  assert.deepEqual(read('snow',model,[4,5]),['1.6','1.6']);
  assert.deepEqual(read('rain',{obs:true,bars:model.bars},[4]),['1.6']);
  // The line stops at a hole and goes on with the sum so far.
  const holed=core.accumulate([{start:at(0),end:at(1),value:1},{start:at(2),end:at(3),value:2}]);
  assert.deepEqual(holed.map(point=>point.value),[0,1,null,3]);
  // Winter ASOS: 3-hour amounts with zeros between them.
  const times=[1,2,3,4,5,6].map(at);
  assert.equal(core.obsRainStep(times,[0,0,1.5,0,0,2]),3);
  assert.equal(core.obsRainStep(times,[0,0.5,1,0,0,2]),1);
  assert.deepEqual(core.accumulate(core.obsPrecipBins(times,[0,0,1.5,0,0,2],3)).map(point=>point.value),[0,1.5,3.5]);
});

test('observed rain is the hourly step of the daily amount, which starts again after midnight KST',()=>{
  // Hours of 26 December KST: 00 KST still holds the day before.
  const midnight=core.cycleTime('2026122515'),at=h=>midnight+h*core.HOUR_MS;
  const steps=list=>core.obsRain(list.map(([h])=>at(h)),list.map(([,value])=>value)).map(bar=>[(bar.start-midnight)/core.HOUR_MS,(bar.end-midnight)/core.HOUR_MS,bar.value]);
  // Ulleungdo: 9.8, 12.9, 15.6 | 1.8, 2.2
  assert.deepEqual(steps([[-2,9.8],[-1,12.9],[0,15.6],[1,1.8],[2,2.2],[3,2.2]]),[[-2,-1,3.1],[-1,0,2.7],[0,1,1.8],[1,2,0.4],[2,3,0]]);
  // A day that already has more at 01 KST than the whole day before.
  assert.deepEqual(steps([[-1,0.2],[0,0.2],[1,3]]).at(-1),[0,1,3]);
  // A missing hour joins the next one; over midnight only the new day is known.
  assert.deepEqual(steps([[1,1],[2,null],[3,4]]),[[1,3,3]]);
  assert.deepEqual(steps([[-1,5],[0,null],[1,null],[2,0.7]]),[[-1,0,null],[0,2,0.7]]);
  // Quality control took the amount back and gave it again.
  assert.deepEqual(steps([[1,0.3],[2,0],[3,0.5]]),[[1,2,0],[2,3,0.2]]);
  // 6 h bars (03, 09, 15, 21 KST): null where an hour is missing across an edge.
  const hours=Array.from({length:16},(_,h)=>h),bars=skip=>core.binBars(core.obsRain(hours.map(at),hours.map(h=>h===0?9:h===skip?null:h)),6).map(bar=>bar.value);
  assert.deepEqual(bars(null),[null,6,6]);
  assert.deepEqual(bars(5),[null,6,6]);
  assert.deepEqual(bars(9),[null,null,null]);
  const file=(date,columns,row)=>({date,columns,hours:{'00':{'115':row}}});
  assert.deepEqual(core.obsSeries([file('20261226',['rn','rnd'],[0,1.5])],115).rnd,[1.5]);
  assert.equal(core.obsSeries([file('20261225',['rn'],[0]),file('20261226',['rn','rnd'],[0,1.5])],115).rnd,null);
});

test('observed snow is every hourly rise of the snow depth',()=>{
  const start=core.cycleTime('2026122600'),at=h=>start+h*core.HOUR_MS;
  const steps=list=>core.obsSnow(list.map(([h])=>at(h)),list.map(([,value])=>value),list.map(([,,t=-1])=>t)).map(bar=>[(bar.start-start)/core.HOUR_MS,(bar.end-start)/core.HOUR_MS,bar.value]);
  // Rises count, settling does not; no depth with a temperature is bare ground.
  assert.deepEqual(steps([[0,null],[1,0.4],[2,3.1],[3,2.8],[4,3]]),[[0,1,0.4],[1,2,2.7],[2,3,0],[3,4,0.2]]);
  // The sensor stops with 30 cm on the ground and comes back: no new snow but what it adds.
  assert.deepEqual(steps([[0,30],[1,null],[2,null],[3,30.5]]),[[0,1,0],[1,2,0],[2,3,0.5]]);
  // A day and more without snow: the next one starts from bare ground.
  assert.deepEqual(steps([[0,1.2],[1,null],[26,null],[27,1.9]]).at(-1),[26,27,1.9]);
  // An hour without any report joins the next one.
  assert.deepEqual(steps([[0,5],[1,null,null],[2,7]]),[[0,2,2]]);
  const file=columns=>[{date:'20261226',columns,hours:{'00':{'100':columns.map(()=>1)}}}];
  assert.deepEqual([core.obsSeries(file(['ta','sdt']),100).sdt,core.obsSeries(file(['ta']),100).sdt],[[1],null]);
});

test('axis numbers keep the digits of their step',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8');
  const part=(from,to)=>page.slice(page.indexOf(from),page.indexOf(to,page.indexOf(from)));
  const source=part('function noNegativeZero(','/* 해발고도')+part('function formatTick(','/* 북반구 바람깃');
  const formatTick=new Function(source+'return formatTick;')();
  assert.deepEqual([[12.5,2.5],[10,5],[0.5,0.5],[0.75,0.25],[0.05,0.05],[-0,2]].map(([value,step])=>formatTick(value,step)),['12.5','10','0.5','0.75','0.05','0']);
});

test('snow is shared by the rain inside each chart window and keeps its sum',()=>{
  const cycle=core.KMA_SNOW_WINDOW_CUTOVER;
  const leads=[0,1,2,3,4,5,6,78,81,84,87,90,93,96,102,108],n=leads.length;
  const rain=leads.map((lead,k)=>lead?[1,0,2][k%3]:null),t=leads.map(()=>-2),td=leads.map(()=>-4),t850=leads.map(()=>-10);
  t[4]=8;td[4]=6;  // rain, not snow, at +4 h
  const snow=core.snowWindows(cycle,leads,rain,t,td,t850);
  assert.deepEqual(snow.own.leads,leads);
  snow.leads.forEach((end,w)=>{
    if(!w) return;
    const sum=snow.own.values.filter((value,k)=>leads[k]>snow.leads[w-1] && leads[k]<=end).reduce((a,b)=>a+b,0);
    assert.ok(Math.abs(sum-snow.values[w])<1e-9,`window to +${end} h`);
  });
  const depth=snow.values[1];
  assert.ok(depth>0);
  [0,2/3,1/3].forEach((share,k)=>assert.ok(Math.abs(snow.own.values[k+1]-depth*share)<1e-9));
  assert.equal(snow.own.values[4],0);
  assert.ok(snow.own.values[5]>0 || snow.own.values[6]>0);
  // No upper air: no snow at any lead.
  assert.ok(core.snowWindows(cycle,leads,rain,t,td,Array(n).fill(null)).own.values.slice(1).every(value=>value===null));
});

test('value table: time, note and units in the head',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8');
  const tip=page.slice(page.indexOf('function showTooltip'),page.indexOf('function hideTooltip'));
  assert.match(tip,/<th class="mg-tip-time">\$\{formatKst\(time\)\}<\/th>\$\{head\}.*<th class="mg-tip-note">.*placeName\(\).*\*선형보간.*\$\{units\}/);  // time, place and the note above the model names
  // Without a star in the table the note stays, dimmed, and its brightness changes slowly.
  assert.match(tip,/const bright=rows\.includes\('mg-star'\)\?1:NOTE_DIM;/);
  // The table is written anew at every move of the mouse: the fade goes on from where the clock says it is.
  const shadeNote=new Function(page.slice(page.indexOf('const NOTE_DIM='),page.indexOf('function showTooltip'))+'\nreturn shadeNote;')();
  const shade=(...args)=>Number(shadeNote(...args).toFixed(3));
  assert.equal(shade(1,1000,true),1);
  assert.equal(shade(0.3,1500,false),1);     // the star has just gone: still bright
  assert.equal(shade(0.3,1600,false),0.65);  // half way after 100 ms, moving or not
  assert.equal(shade(1,1650,false),0.475);
  assert.equal(shade(1,1700,false),0.65);    // back up from there
  assert.equal(shade(1,5000,false),1);
  assert.equal(shade(0.3,9000,true),0.3);    // a table that opens anew does not fade
  assert.doesNotMatch(tip,/mg-lead-between/);
  assert.match(tip,/mg-tip-unit mg-ext-min">℃.*mg-tip-unit mg-ext-max">℃/);
});

test('each model can have its own cycle; the shade needs one cycle for all',()=>{
  const picks=core.parsePicks('kim.2026122912,gfs.latest,bad,icon.2026,<b>.latest');
  assert.deepEqual([...picks],[['kim','2026122912'],['gfs','latest']]);
  assert.equal(core.formatPicks(picks),'kim.2026122912,gfs.latest');
  assert.equal(core.parsePicks(null).size,0);
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8').replace(/\r\n/g,'\n');
  const part=(from,to)=>page.slice(page.indexOf(from),page.indexOf(to,page.indexOf(from)));
  const state={target:'2026122900',picks};
  const calls=[];
  let past=false;
  const {targetOf,pickCycle,forecastStart}=new Function('C','state','fillCycles','reload','pastOn',part('function targetOf(','\n/* ---------- 위치')+part('function forecastStart(','\n/* 생산시각 앞')+'\nreturn {targetOf,pickCycle,forecastStart};')(core,state,()=>calls.push('fill'),()=>calls.push('load'),()=>past);
  assert.deepEqual(['kim','gfs','cmc'].map(targetOf),['2026122912','','2026122900']);
  pickCycle('kim','2026122900');  // back to the common cycle: no longer picked by hand
  pickCycle('cmc','2026122812');
  assert.deepEqual([...picks],[['gfs','latest'],['cmc','2026122812']]);
  assert.deepEqual(calls,['fill','load','fill','load']);
  const run=(cycle,role='current')=>({role,cycle,begin:core.cycleTime(cycle)}),obs={obs:true,role:'current'};
  assert.equal(forecastStart([obs,run('2026122900'),run('2026122818','previous')]),core.cycleTime('2026122900'));
  assert.deepEqual([[obs],[obs,run('2026122900'),run('2026122812')]].map(forecastStart),[null,null]);
  state.target='';
  assert.equal(forecastStart([obs,run('2026122900')]),null);
  // With the past three days on, the shade always ends where the earliest forecast starts.
  past=true;
  assert.equal(forecastStart([obs,run('2026122900'),run('2026122812')]),core.cycleTime('2026122812'));
});

test('analysis file: the point chosen in the cycle file, and only the cycles before the forecast',()=>{
  const cycles=['2026122500','2026122818','2026122900','2026122906'];
  const header={format:1,model:'kim',lat:[37.45833,37.54167],lon:[126.91667,127],cycles,missing:-32768,point_bytes:16,
    fields:[{name:'t2m',scale:0.01},{name:'z500',scale:1}]};
  const text=new TextEncoder().encode(JSON.stringify(header));
  const file=new Uint8Array(12+text.length);
  file.set(new TextEncoder().encode(core.GRID_MAGIC));
  new DataView(file.buffer).setUint32(8,text.length,true);
  file.set(text,12);
  const parsed=core.parseAnalysisHeader(file);
  assert.deepEqual(parsed.header.cycles,cycles);
  // The station pack rounds the axes to four decimals.
  const range=core.analysisRange(parsed.header,parsed.dataOffset,37.5417,126.9167);
  assert.deepEqual(range,{start:parsed.dataOffset+32,end:parsed.dataOffset+47});
  assert.equal(core.analysisRange(parsed.header,parsed.dataOffset,37.6,127),null);
  const record=new Int16Array([100,-250,-32768,50,5400,5410,5420,5430]);
  assert.deepEqual(core.analysesBefore(record,parsed.header,'2026122906',72),{leads:[-12,-6],values:{t2m:[-2.5,null],z500:[5410,5420]}});
  assert.deepEqual(core.analysesBefore(record,parsed.header,'2026122500',72).leads,[]);
});

test('analyses before the forecast stay out of rain, snow and the daily extremes, and carry their own cycle in the table',async()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8').replace(/\r\n/g,'\n');
  const part=(from,to)=>page.slice(page.indexOf(from),page.indexOf(to,page.indexOf(from)));
  const entry={key:'a'};
  const state={past:true,models:['kim'],index:{models:{kim:{analysis:entry}}},caches:{grid:new Map(),point:new Map()}};
  const before={leads:[-12,-6],values:{t2m:[-30,-20],td2m:[-31,-22],u10:[3,0],v10:[4,1],mslp:[1020,1021]}};
  const C={...core,analysisRange:()=>({start:0,end:1}),analysesBefore:()=>before};
  const {finish,withAnalyses,leadText}=new Function('C','HOUR','state','cached','readHeader','LONG_PAST_HOURS',
    part('async function withAnalyses(','async function loadSeries(')+part('function derive(','\n/* ---------- 고도 보정')+part('function rangeOf(','\n/* 아침최저·낮최고 칸')+part('function leadText(','\n/* 강수와 적설 칸')+
    '\nreturn {finish,withAnalyses,leadText};')(C,3600000,state,async()=>({}),null,72);
  const leads=[0,3,6,9,12,15,18,21,24];
  const flat=value=>leads.map(()=>value);
  const values={};
  core.FIELDS.forEach(field=>{values[field.name]=[];});
  Object.assign(values,{t2m:flat(1),td2m:flat(-1),u10:flat(1),v10:flat(1),mslp:flat(1015),precip:flat(1),t850:flat(-5)});
  const make=()=>finish({model:'kim',role:'current',cycle:'2026122900',leads,extremeStart:null,grid:{lat:37.5,lon:127,terrain_m:50},values:{...values}});
  const plain=make(),long=await withAnalyses(make());
  assert.equal(long.pastLost,undefined);
  assert.deepEqual(long.leads.slice(0,3),[-12,-6,0]);
  assert.deepEqual(long.values.t2m.slice(0,3),[-30,-20,1]);
  assert.deepEqual(long.values.precip.slice(0,3),[null,null,1]);
  assert.deepEqual(long.values.t700,[]);  // a model without the field still has none
  assert.equal(long.speed[0],5);
  ['speed','direction','rh','tw'].forEach(name=>assert.equal(long[name].length,11,name));
  for(const name of ['begin','rain','periodCache','snow','lastLead']) assert.deepEqual(long[name],plain[name],name);
  const at=hours=>leadText(long,long.times.indexOf(long.begin+hours*3600000),long.begin+hours*3600000).replace(/<[^>]+>/g,'');
  assert.deepEqual([-15,-12,-9,-6,0,3,4].map(at),['00Z','12Z +0h','00Z','18Z +0h','00Z +0h','00Z +3h','00Z +4h']);
  state.past=false;
  assert.deepEqual((await withAnalyses(make())).leads,leads);
});

test('analyses before the forecast are dots; the line starts with the forecast',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8').replace(/\r\n/g,'\n');
  const from=page.indexOf('const dashed=element.estimated'),to=page.indexOf('if(dots) out+=',from);
  const draw=new Function('s','frame','y','C',`const element={},compact=false,state={},right=1000,PREV_OPACITY=[1],LINE_GAP=${12*core.HOUR_MS},HOUR=${core.HOUR_MS},valueOf=(e,s,k)=>s.list[k];let out='';${page.slice(from,to)}return {out,dots};`);
  const hour=core.HOUR_MS,frame={left:0,x:time=>time/hour*10};
  const {out,dots}=draw({role:'current',info:{color:'red'},begin:12*hour,times:[0,6,12,15].map(h=>h*hour),list:[1,2,3,4]},frame,value=>value,core);
  assert.match(out,/ d="M120\.0 3\.0L150\.0 4\.0"/);
  assert.equal(dots.split('M').length-1,4);
});

test('past three days: observed 6-hour bars reach back, the running total still starts with the forecast',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8').replace(/\r\n/g,'\n');
  const part=(from,to)=>page.slice(page.indexOf(from),page.indexOf(to,page.indexOf(from)));
  const hour=core.HOUR_MS,begin=core.cycleTime('2026123000'),state={days:10};
  let past=false;
  const {timeDomain,barsFor,accFor}=new Function('C','HOUR','PRECIP_HOURS','state','pastOn','pastHours',
    part('function timeDomain(','\n/* OBS만 켠 경우')+part('function barKind(','function hasData(')+'\nreturn {timeDomain,barsFor,accFor};')(
    core,hour,6,state,()=>past,()=>past?72:3);
  // 1 mm every hour for the 72 hours before the forecast and 12 hours after it.
  const times=Array.from({length:85},(_,k)=>begin+(k-72)*hour),obs={obs:true,role:'current',times,rn:times.map(()=>1),values:{t2m:times.map(()=>-1)}};
  const list=[obs,{role:'current',begin,times:[begin,begin+240*hour]}],rain={bars:'rain',acc:true};
  const look=()=>{Object.assign(state,timeDomain(list));
    const bars=barsFor(rain,obs).filter(bar=>bar.value!==null),total=accFor(rain,obs);
    return [(bars[0].start-begin)/hour,bars[0].value,(total[0].time-begin)/hour,Math.max(...total.map(point=>point.value))];};
  assert.deepEqual(look(),[0,6,0,12]);
  past=true;
  assert.deepEqual(look(),[-72,6,0,12]);
  past=false;
  assert.deepEqual(look(),[0,6,0,12]);
});

test('minimap zoom keeps the place under the cursor, stays inside the map and ends at its limits',()=>{
  const map=require('../meteogram-map.js');
  const base=map.projection(core.BOX,400),whole=map.zoomed(base,1,0,0);
  assert.equal(whole.x(127),base.x(127));
  const x=base.x(127),y=base.y(37),near=map.zoomAt(base,whole,4,x,y);
  assert.ok(Math.abs(near.lon(x)-127)<1e-9 && Math.abs(near.lat(y)-37)<1e-9);
  assert.ok(Math.abs(near.x(127)-x)<1e-9 && Math.abs(near.y(37)-y)<1e-9);
  const corner=map.zoomed(base,4,-50,1e6);
  assert.equal(corner.x(core.BOX.west),base.x(core.BOX.west));
  assert.ok(Math.abs(corner.lat(base.height)-base.lat(base.height))<1e-9);
  assert.equal(map.zoomAt(base,near,100,x,y).k,map.ZOOM_MAX);
  const back=map.zoomAt(base,near,.01,x,y);
  assert.deepEqual([back.k,back.ox,back.oy],[1,0,0]);
});

test('names of the shade sit once, inside the first plot, and the observed side only where it fits',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8').replace(/\r\n/g,'\n');
  let past=false;
  const names=new Function('pastOn',page.slice(page.indexOf('function issuedNames('),page.indexOf('function verticalGrid('))+'return issuedNames;')(()=>past);
  const frame={issued:10,start:0,end:100,left:50,x:time=>50+time*3,issuedPanel:'t2m'};
  const text=(...args)=>names(...args).replace(/<[^>]+>/g,'|').split('|').filter(Boolean);
  assert.deepEqual(text({id:'t2m'},frame,90),['관측','예측']);
  assert.deepEqual(text({id:'t2m'},{...frame,issued:5},90),['예측']);
  assert.deepEqual(text({id:'rh'},frame,90),[]);
  assert.deepEqual(text({id:'t2m'},{...frame,issued:null},90),[]);
  past=true;
  assert.deepEqual(text({id:'t2m'},{...frame,issued:30},90),['관측·초기장','예측']);
});

test('WeatherNext 3 card: height of the 0.1 degree grid, and what each grid holds in the tip',()=>{
  const page=fs.readFileSync(path.join(__dirname,'..','meteogram.js'),'utf8').replace(/\r\n/g,'\n');
  const coarseGrid=new Function(page.slice(page.indexOf('function coarseGrid('),page.indexOf('/* 모델마다 생산시각과 받은'))+'return coarseGrid;')();
  const place=(lat,lon)=>`${lat}N ${lon}E`;
  assert.deepEqual(coarseGrid(undefined,place),{});
  const card=coarseGrid({lat:37.6,lon:127,terrain_m:84.7},place);
  assert.equal(card.height,'85 m (0.1°)');
  assert.match(card.tip,/0\.05°.*\n.*0\.1° 격자 37\.6N 127E, 85 m.*\n.*0\.25°/);
});

test('station groups carry the office names and the list order',()=>{
  const groups=core.stationGroups([{id:'47108',stn:108,name:'서울',group:'47108'},{id:'47098',stn:98,name:'동두천',group:'47108'},{id:'47184',stn:184,name:'제주',group:'47184'}]);
  assert.deepEqual(groups,[{label:'수도권청',options:[{value:'47108',text:'108 서울'},{value:'47098',text:'098 동두천'}]},{label:'제주청',options:[{value:'47184',text:'184 제주'}]}]);
});

// 전 지점 관측(12-31 사용자)
function obsFile(stations,rows){
  const fields=['ta','hm','ps','ws','wd','rnd','sd'],hours=rows[0][0].length;
  const header={format:1,start:'2026123000',hours,stations,fields:fields.map(name=>({name,scale:0.1})),missing:-32768,withheld:-3000,withheld_below:-2000,station_bytes:fields.length*hours*2};
  const text=new TextEncoder().encode(JSON.stringify(header)),offset=Math.ceil((12+text.length)/8)*8;
  const file=new Uint8Array(offset+stations.length*header.station_bytes),view=new DataView(file.buffer);
  file.set(new TextEncoder().encode('CDSMOBS1'));
  view.setUint32(8,text.length,true);
  file.set(text,12);
  rows.flat(2).forEach((value,k)=>view.setInt16(offset+k*2,value,true));
  return file.buffer;
}

test('station observations: one station is read, withheld values are blank, 0 cm stays 0',()=>{
  const none=-32768,empty=Array.from({length:7},()=>[none,none,none]);
  const file=obsFile([108,419],[empty,[[-35,-20,none],[550,-3550,none],[10213,10210,none],[0,50,none],[none,900,none],[15,-3015,none],[0,-3120,none]]]);
  const {header,dataOffset}=core.parseObsHeader(file);
  assert.equal(core.obsRange(header,dataOffset,999),null);
  const {start,end}=core.obsRange(header,dataOffset,419);
  assert.equal(end-start+1,42);
  const obs=core.decodeObs(file.slice(start,end+1),header,core.cycleTime('2026123000'));
  assert.deepEqual(obs.times,[core.cycleTime('2026123000'),core.cycleTime('2026123001')]);
  assert.deepEqual([obs.t2m,obs.rh,obs.mslp,obs.rnd,obs.sdt],[[-3.5,-2],[55,null],[1021.3,1021],[1.5,null],[0,null]]);
  assert.deepEqual([obs.u10[0],obs.v10[0],Math.round(obs.u10[1]*10)/10],[0,0,-5]);   // 풍향이 없어도 풍속 0은 정온
  assert.ok(Math.abs(core.relativeHumidity(-3.5,obs.td2m[0])-55)<1e-6);
  assert.equal(obs.td2m[1],null);
  assert.deepEqual(core.decodeObs(file.slice(start,end+1),header,core.cycleTime('2027010100')).times,[]);
});

test('snow depth with real zeros: a withheld hour is unknown, never melted snow that falls again',()=>{
  const start=core.cycleTime('2026123000'),times=[...Array(6).keys()].map(k=>start+k*core.HOUR_MS);
  const rise=depth=>core.obsSnow(times,depth).map(item=>[(item.start-start)/core.HOUR_MS,(item.end-start)/core.HOUR_MS,item.value]);
  assert.deepEqual(rise([0,0,2,null,null,2.5]),[[0,1,0],[1,2,2],[2,5,0.5]]);
  const late=times.map((time,k)=>time+(k>2?40*core.HOUR_MS:0));
  assert.equal(core.obsSnow(late,[10,10,null,null,10,10]).reduce((sum,item)=>sum+item.value,0),0);
});

test('radiosondes join the hourly observations of their station; values found wrong stay out',()=>{
  const hour=3600000,start=core.cycleTime('2026123011'),obs={times:[start,start+2*hour],t2m:[1,3],rn:null,snowKnown:true};
  const level=(t,z)=>[t,z,5,-5];
  const file={stations:{186:{2026122900:{850:level(9,1)},2026123012:{925:level(-1,780),850:level(-3,1500),500:level(-20,5600)},2026123018:{850:level(-4,1480)}}},faults:{2026123018:{186:['mass']}}};
  const out=core.withSondes(obs,file,885,start);
  assert.deepEqual(out.times,[start,start+hour,start+2*hour,start+7*hour]);
  assert.deepEqual([out.t2m,out.rn,out.snowKnown],[[1,null,3,null],null,true]);
  assert.deepEqual([out.aloft.t925,out.aloft.t850,out.aloft.z500,out.aloft.u850],[[null,-1,null,null],[null,-3,null,null],[null,5600,null,null],[null,5,null,5]]);
  assert.equal(core.withSondes(obs,file,108,start),obs);
  assert.equal(core.withSondes(obs,null,885,start),obs);
});

test('station list: surface stations, then AWS ones inside each office; search by name, number and address',()=>{
  const {mergeStations,search}=require('../meteogram-stations.js');
  const surface=[{id:'47108',stn:108,name:'서울',group:'47108'},{id:'47112',stn:112,name:'인천',group:'47108'},{id:'47143',stn:143,name:'대구',group:'47143'},{id:'47098',stn:98,name:'동두천',group:'47108'}];
  const every=[{id:'98',stn:98,name:'동두천',group:'47108',address:'경기도 동두천시 생연동'},{id:'846',stn:846,name:'신암',group:'47143',address:'대구광역시 동구 신암동'},
    {id:'419',stn:419,name:'중구',group:'47108',address:'서울특별시 중구 예장동'},{id:'642',stn:642,name:'오월드',group:'47143',address:'대전광역시 중구 사정동'}];
  const airport=mergeStations(surface,[...every,{id:'110',stn:110,name:'김포(공)',group:'47108',address:'서울특별시 강서구 공항동'}]).find(item=>item.stn===110);
  assert.deepEqual([airport.name,require('../meteogram-stations.js').kindOf(airport),airport.aws],['김포공항','항공',true]);
  const all=mergeStations(surface,every);
  assert.deepEqual(all.map(item=>item.id),['47108','47098','47112','419','47143','642','846']);
  assert.deepEqual(all.map(item=>Boolean(item.aws)),[false,false,false,true,false,true,true]);
  assert.equal(all[1].address,'경기도 동두천시 생연동');
  const names=query=>search(all,query).map(item=>item.name);
  assert.deepEqual(names('중구'),['중구','오월드']);
  assert.deepEqual([names('098'),names('4'),names('서울 중구'),names('없는곳')],[['동두천'],['중구'],['중구'],[]]);
  assert.equal(names(' ').length,7);
  const {inKind}=require('../meteogram-stations.js');
  assert.deepEqual(['지상','방재','항공','고층'].map(kind=>inKind({stn:885,aws:true,aloft:true},kind)),[false,true,false,true]);
  assert.deepEqual([607,267.05,undefined].map(elevation_m=>require('../meteogram-stations.js').heightOf({elevation_m})),['607m','267m','']);
  assert.deepEqual(all.map(require('../meteogram-stations.js').kindOf).filter(kind=>kind==='방재').length,3);
});

test('minimap: the names of the 16 provinces lie inside the map and apart from each other',()=>{
  const map=require('../meteogram-map.js'),view=map.projection(core.BOX,400);
  assert.equal(new Set(map.REGIONS.map(([name])=>name)).size,16);
  const at=map.REGIONS.map(([,lat,lon])=>{assert.ok(core.insideBox(lat,lon));return [view.x(lon),view.y(lat)];});
  at.forEach(([x,y],k)=>at.slice(k+1).forEach(([x2,y2],n)=>assert.ok(Math.abs(x-x2)>=24 || Math.abs(y-y2)>=13,`${map.REGIONS[k][0]} ${map.REGIONS[k+1+n][0]}`)));
});

test('6H cell: the last six hours up to the time, never more than the total',()=>{
  const H=3600000,hourly=[0,1,2,0,0,5,4,0,3].map((value,k)=>({start:k*H,end:(k+1)*H,value}));
  const last=(bars,h,mix)=>{const sum=core.lastSum(bars,h*H,6,mix);return sum&&[sum.value,sum.mixed];};
  assert.deepEqual([1,3,6,8,9].map(h=>last(hourly,h,true)),[[0,false],[3,false],[8,false],[11,false],[12,false]]);
  // 3시간 자료: 강수는 사이 시각을 나누고, 적설과 관측은 바로 앞 자료까지로 센다.
  const three=[3,6,0].map((value,k)=>({start:k*3*H,end:(k+1)*3*H,value}));
  assert.deepEqual([1,3,4,7,8].map(h=>last(three,h,true)),[[1,true],[3,false],[5,true],[8,true],[7,true]]);
  assert.deepEqual([1,4,8].map(h=>last(three,h,false)),[[0,false],[3,false],[9,false]]);
  for(let h=1;h<=9;h++) assert.ok(last(three,h,true)[0]<=(total=>total.value===undefined?core.mix(total.before,total.after,total.ratio):total.value)(core.totalAt(three,h*H))+1e-6);
  const holed=hourly.map((bar,k)=>k===1?{...bar,value:null}:bar);
  assert.deepEqual([1,2,7,8,10].map(h=>last(holed,h,true)),[[0,false],null,null,[11,false],null]);
});

test('station 262 is written 고흥 on this page',()=>{
  const {mergeStations}=require('../meteogram-stations.js');
  const list=mergeStations([{id:'47262',stn:262,name:'나로도',group:'47156'}],[{id:'262',stn:262,name:'고흥',group:'47156',address:'고흥읍'},{id:'790',stn:790,name:'나로도',group:'47156'}]);
  assert.deepEqual(list.map(station=>[station.id,station.name,Boolean(station.aws)]),[['47262','고흥',false],['790','나로도',true]]);
});

test('minimap: a written name picks its station',()=>{
  const {named}=require('../meteogram-map.js');
  const names=[{item:'a',box:{x:10,y:0,width:30,height:12}},{item:'b',box:{x:35,y:0,width:30,height:12}}];
  assert.deepEqual([[12,5],[38,5],[60,11],[80,5],[12,20]].map(([x,y])=>named(names,x,y)),['a','b','b',null,null]);
});

test('minimap: AWS stations come with the zoom and take a shorter reach',()=>{
  const {shownAt,nearest}=require('../meteogram-map.js');
  const places=[{lon:0,lat:0},{lon:20,lat:0,aws:true}],view={x:lon=>lon,y:lat=>lat};
  assert.deepEqual([1,3].map(k=>shownAt(places,k).length),[1,2]);
  assert.equal(nearest(places,view,27,0,9),null);
  assert.equal(nearest(places,view,25,0,9),places[1]);
  assert.equal(nearest(places,view,-8,0,9),places[0]);
});

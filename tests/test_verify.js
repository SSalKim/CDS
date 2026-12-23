// node --test tests/test_verify.js
// 검증 페이지 계산 규칙(verify-core.js). 합계 형식은 생산 저장소 public_charts/verify/scores.py와 같다.
const assert=require('node:assert/strict');
const test=require('node:test');
const core=require('../verify-core.js');

test('scores from sums and contingency tables',()=>{
  const cell=[4,-2,8,6];
  assert.equal(core.stat(cell,'bias'),-0.5);
  assert.equal(core.stat(cell,'rmse'),Math.sqrt(2));
  assert.equal(core.stat(cell,'mae'),1.5);
  assert.equal(core.stat([0,0,0,0],'rmse'),null);
  // hits 50, false alarms 20, misses 10, correct negatives 920
  const table=[50,20,10,920];
  const random=70*60/1000;
  assert.ok(Math.abs(core.categorical(table,'ets')-(50-random)/(80-random))<1e-12);
  assert.equal(core.categorical(table,'pod'),50/60);
  assert.equal(core.categorical(table,'far'),20/70);
  assert.equal(core.categorical(table,'fbi'),70/60);
});

test('daily ranks use only ranked days and the corrected temperature by default',()=>{
  const days=[
    {date:'20261210',ranked:['t2m','t2m_raw'],sums:{t2m:{gfs:[10,0,10,8],ecmwf:[10,0,40,15]},t2m_raw:{gfs:[10,0,90,20],ecmwf:[10,0,40,15]}}},
    {date:'20261211',ranked:[],sums:{t2m:{gfs:[10,0,10,5],ecmwf:[10,0,10,1]}}},
    {date:'20261212',ranked:['t2m'],sums:{t2m:{gfs:[10,0,10,5],ecmwf:[10,0,10,5]}}}
  ];
  const metric=core.METRICS.find(m=>m.id==='t2m_mae');
  const history=core.rankHistory(days,metric,true);
  assert.deepEqual(history.map(item=>item.date),['20261210','20261212']);
  assert.deepEqual(history[0].ranks,{gfs:1,ecmwf:2});
  assert.deepEqual(history[1].ranks,{gfs:1,ecmwf:1});
  assert.deepEqual(core.winCounts(history),{gfs:2,ecmwf:1});
  const raw=core.rankHistory(days,metric,false);
  assert.deepEqual(raw.map(item=>item.ranks),[{ecmwf:1,gfs:2}]);
});

test('ETS ranks higher values first and streaks count back from the last day',()=>{
  const metric=core.METRICS.find(m=>m.id==='precip6_ets1');
  const day=(date,a,b)=>({date,ranked:['precip6'],sums:{},contingency:{precip6_1:{gfs:a,cmc:b}}});
  const history=core.rankHistory([day('20261201',[10,5,5,80],[5,5,10,80]),day('20261202',[10,5,5,80],[5,5,10,80]),
    day('20261203',[5,5,10,80],[10,5,5,80])],metric,true);
  assert.equal(history[2].ranks.cmc,1);
  assert.deepEqual(core.currentStreak(history),{model:'cmc',days:1});
  assert.deepEqual(core.currentStreak(history.slice(0,2)),{model:'gfs',days:2});
});

test('period table sums only common-sample days and lead curves sort leads',()=>{
  const days=[
    {date:'20261210',ranked:['mslp'],sums:{mslp:{gfs:[2,2,2,2]}}},
    {date:'20261211',ranked:['mslp'],sums:{mslp:{gfs:[2,-2,8,4]}}},
    {date:'20261212',ranked:[],sums:{mslp:{gfs:[100,100,100,100]}}}
  ];
  const table=core.periodTable(days,['mslp'],true);
  assert.deepEqual(table.mslp.sums.gfs,[4,0,10,6]);
  const curves=core.leadCurve({sums:{mslp:{gfs:{'24':[1,1,1,1],'6':[1,2,4,2]}}}},'mslp','rmse');
  assert.deepEqual(curves.gfs.map(point=>point.lead),[6,24]);
  assert.equal(curves.gfs[0].value,2);
});

test('filterDays keeps the last N calendar days',()=>{
  const days=['20261201','20261205','20261207','20261208'].map(date=>({date}));
  assert.deepEqual(core.filterDays(days,7).map(day=>day.date),['20261205','20261207','20261208']);
});

test('sample summary has every metric ranked and leads to each model\'s last lead',()=>{
  const sample=core.buildSample(Date.UTC(2026,11,18));
  assert.equal(sample.days.length,90);
  core.METRICS.forEach(metric=>{
    const history=core.rankHistory(sample.days,metric,true);
    assert.ok(history.length>80,metric.id);
    const models=Object.keys(history[0].ranks);
    assert.equal(models.length,8,metric.id);
  });
  const curve=core.leadCurve(sample.leads,'z500','rmse');
  assert.equal(curve.ecmwf[curve.ecmwf.length-1].lead,240);
  assert.equal(curve.icon[curve.icon.length-1].lead,180);
  assert.equal(sample.rules.day_leads[1],168);
  assert.equal(curve.ukmo[curve.ukmo.length-1].lead,168);
});

test('the empty ranking says when the first one comes',()=>{
  const days=[{date:'20261219',ranked:[],missing:[]},{date:'20261217',ranked:[],missing:['icon']},{date:'20261218',ranked:[],missing:[]}];
  assert.equal(core.firstRankDate(days,7),'20261225');
  assert.equal(core.firstRankDate([...days,{date:'20261220',ranked:['t2m'],missing:[]}],7),null);
  assert.equal(core.firstRankDate([days[1]],7),null);
});

test('models that end before the others are named with their last lead',()=>{
  const ends=core.earlyEnds(core.buildSample(Date.UTC(2026,11,18)).rules.max_leads);
  assert.deepEqual(ends,[{model:'ukmo',lead:168},{model:'icon',lead:180}]);
  assert.deepEqual(core.earlyEnds(undefined),[]);
});

test('WeatherNext 3 changes the sample only while it is on',()=>{
  const metric=id=>core.METRICS.find(m=>m.id===id);
  const cell=value=>[1,value,value*value,Math.abs(value)];
  const summary={models:['gfs','cmc'],
    days:[{date:'20261221',ranked:['t2m','z500'],missing:[],sums:{t2m:{gfs:cell(1),cmc:cell(2)},z500:{gfs:cell(9),cmc:cell(8)}},contingency:{}},
      {date:'20261222',ranked:['t2m'],missing:[],sums:{t2m:{gfs:cell(1),cmc:cell(2)}},contingency:{precip6_1:{gfs:[9,0,0,0]}},
        guests:{weathernext:{ranked:['t2m'],sums:{t2m:{gfs:cell(3),cmc:cell(2),weathernext:cell(1)}},contingency:{precip6_1:{gfs:[1,0,0,0],weathernext:[1,0,0,0]}}}}}],
    leads:{days:30,sums:{t2m:{gfs:{24:cell(1)}},z500:{gfs:{24:cell(9)}}},contingency:{}},
    guests:{weathernext:{from:'20261222',leads:{sums:{t2m:{gfs:{24:cell(3)},weathernext:{24:cell(1)}}},contingency:{}}}}};
  const before=JSON.stringify(summary);
  const on=core.withGuest(summary,'weathernext');
  assert.equal(JSON.stringify(summary),before);
  assert.deepEqual(on.models,['gfs','cmc','weathernext']);
  // Surface: only the day that has it, with every model on the shared cases. Upper air: as before until it has a ranked day.
  assert.deepEqual(core.rankHistory(on.days,metric('t2m_mae'),true).map(item=>[item.date,item.ranks]),[['20261222',{weathernext:1,cmc:2,gfs:3}]]);
  assert.deepEqual(core.rankHistory(on.days,metric('z500_rmse'),true).map(item=>item.ranks),[{cmc:1,gfs:2}]);
  assert.deepEqual(on.days[1].contingency.precip6_1.gfs,[1,0,0,0]);
  assert.deepEqual(Object.keys(core.leadCurve(on.leads,'t2m','rmse')),['gfs','weathernext']);
  assert.equal(core.leadCurve(on.leads,'z500','rmse').gfs[0].value,9);
  assert.equal(core.guestRankedDays(summary,'weathernext'),1);
  // Without the guest's data nothing changes.
  assert.equal(core.withGuest({days:[]},'weathernext').models,undefined);
  assert.deepEqual(core.orderModels(['weathernext','icon','kim']),['kim','icon','weathernext']);
});

test('upper air is compared with WeatherNext 3 from its first ranked day, variable by variable',()=>{
  const cell=value=>[1,value,value*value,Math.abs(value)];
  const both={z500:{gfs:cell(9),cmc:cell(8)},t850:{gfs:cell(1),cmc:cell(2)}};
  const summary={models:['gfs','cmc'],
    days:[{date:'20261221',ranked:['z500','t850'],sums:both},
      {date:'20261223',ranked:['z500','t850'],sums:both,guests:{weathernext:{ranked:['z500'],contingency:{},
        sums:{z500:{gfs:cell(7),cmc:cell(6),weathernext:cell(5)},t850:{gfs:cell(1),cmc:cell(2)}}}}}],
    leads:{sums:{z500:{gfs:{24:cell(9)}},t850:{gfs:{24:cell(1)}}}},
    guests:{weathernext:{from:'20261221',leads:{sums:{z500:{gfs:{24:cell(7)},weathernext:{24:cell(5)}},t850:{gfs:{24:cell(3)}}}}}}};
  const on=core.withGuest(summary,'weathernext');
  const ranks=id=>core.rankHistory(on.days,core.METRICS.find(m=>m.id===id),true).map(item=>[item.date,item.ranks]);
  assert.deepEqual(ranks('z500_rmse'),[['20261223',{weathernext:1,cmc:2,gfs:3}]]);
  assert.deepEqual(ranks('t850_rmse').map(([date])=>date),['20261221','20261223']);
  assert.equal(core.leadCurve(on.leads,'z500','rmse').weathernext[0].value,5);
  assert.equal(core.leadCurve(on.leads,'t850','rmse').gfs[0].value,1);
});

test('the lead curve has WeatherNext 3 aloft from its first scores, before any ranked day',()=>{
  const cell=value=>[1,value,value*value,Math.abs(value)];
  const summary={models:['gfs'],
    days:[{date:'20261221',ranked:['z500'],sums:{z500:{gfs:cell(9)}}},
      {date:'20261222',ranked:[],sums:{z500:{gfs:cell(9)}},guests:{weathernext:{ranked:[],contingency:{},sums:{z500:{gfs:cell(7),weathernext:cell(5)}}}}}],
    leads:{sums:{z500:{gfs:{12:cell(9),24:cell(9)}},t850:{gfs:{12:cell(1)}}}},
    guests:{weathernext:{from:'20261221',leads:{sums:{z500:{gfs:{12:cell(7)},weathernext:{12:cell(5)}}}}}}};
  const on=core.withGuest(summary,'weathernext');
  const curve=core.leadCurve(on.leads,'z500','rmse');
  assert.deepEqual([curve.weathernext.map(p=>p.value),curve.gfs.map(p=>p.value)],[[5],[7]]);
  assert.equal(core.leadCurve(on.leads,'t850','rmse').gfs[0].value,1);
  // Ranks and period sums still wait.
  assert.deepEqual(on.days[1].sums.z500,{gfs:cell(9)});
  assert.equal(core.guestUpperStart(summary,'weathernext','z500'),'20261222');
  assert.equal(core.guestUpperStart(summary,'weathernext','t850'),null);
  assert.equal(core.guestUpperStart(summary,'weathernext','t2m'),null);
  summary.days[1].guests.weathernext.ranked=['z500'];
  assert.equal(core.guestUpperStart(summary,'weathernext','z500'),null);
});

test('its first rank waits for its own first day, not for the other ranks',()=>{
  const day=(date,found)=>({date,ranked:['t2m'],missing:[],sums:{},...(found?{guests:{weathernext:{ranked:[],sums:{},contingency:{}}}}:{})});
  const on=core.withGuest({models:['gfs'],days:[day('20261221'),day('20261222',true)],guests:{weathernext:{}}},'weathernext');
  assert.equal(core.firstRankDate(on.days,7,'t2m'),'20261229');
});

test('the sample has WeatherNext 3 aloft for fewer days',()=>{
  const sample=core.buildSample(Date.UTC(2026,11,18));
  assert.equal(core.guestRankedDays(sample,core.GUEST),20);
  const on=core.withGuest(sample,core.GUEST);
  core.METRICS.forEach(metric=>{
    const history=core.rankHistory(on.days,metric,true);
    assert.equal(history.length,core.isUpper(metric.v)?10:20,metric.id);
    assert.ok('weathernext' in history[0].ranks,metric.id);
  });
});

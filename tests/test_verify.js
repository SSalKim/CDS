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

// node --test tests/test_verify.js
// 검증 페이지 계산 규칙(verify-core.js). 합계 형식은 생산 저장소 public_charts/verify/scores.py와 같다.
const assert=require('node:assert/strict');
const test=require('node:test');
const core=require('../verify-core.js');
// 화면이 고르는 것과 같은 요소와 지표
const METRICS=Object.entries(core.VARIABLES).filter(([v])=>v!=='t2m_raw').flatMap(([v,info])=>info.precip
?['ets','csi'].map(stat=>({id:`${v}_${stat}1`,v,stat,threshold:1})):['rmse','mae'].map(stat=>({id:`${v}_${stat}`,v,stat})));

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
  assert.equal(core.categorical(table,'csi'),50/80);
  assert.equal(core.leadCurve({contingency:{precip6_1:{gfs:{6:table}}}},'precip6','csi',1).gfs[0].value,50/80);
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
  const metric=METRICS.find(m=>m.id==='t2m_mae');
  const history=core.rankHistory(days,metric,true);
  assert.deepEqual(history.map(item=>item.date),['20261210','20261212']);
  assert.deepEqual(history[0].ranks,{gfs:1,ecmwf:2});
  assert.deepEqual(history[1].ranks,{gfs:1,ecmwf:1});
  assert.deepEqual(core.winCounts(history),{gfs:2,ecmwf:1});
  const raw=core.rankHistory(days,metric,false);
  assert.deepEqual(raw.map(item=>item.ranks),[{ecmwf:1,gfs:2}]);
});

test('ETS ranks higher values first',()=>{
  const metric=METRICS.find(m=>m.id==='precip6_ets1');
  const day=(date,a,b)=>({date,ranked:['precip6'],sums:{},contingency:{precip6_1:{gfs:a,cmc:b}}});
  const history=core.rankHistory([day('20261201',[10,5,5,80],[5,5,10,80]),day('20261202',[10,5,5,80],[5,5,10,80]),
    day('20261203',[5,5,10,80],[10,5,5,80])],metric,true);
  assert.equal(history[2].ranks.cmc,1);
  assert.deepEqual(core.winCounts(history),{gfs:2,cmc:1});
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

test('the period counts back from the last ranked day, not from days still being verified',()=>{
  const days=Array.from({length:50},(_,k)=>({date:new Date(Date.UTC(2027,0,1+k)).toISOString().slice(0,10).replace(/-/g,''),ranked:k<42?['t2m']:[]}));
  const period=core.rankedPeriod(days,30);
  assert.deepEqual([period.length,period[0].date,period[29].date],[30,'20270113','20270211']);
  assert.ok(period.every(day=>day.ranked.length));
  assert.equal(core.rankedPeriod(days.slice(42),7).length,7);
});

test('one day has the same ranks and scores as its point in the daily rank chart',()=>{
  const cell=sq=>[10,0,sq,5],date=k=>new Date(Date.UTC(2027,0,1+k)).toISOString().slice(0,10).replace(/-/g,'');
  // The guest is aloft for the last 30 days only and on the surface every day.
  const summary={guests:{weathernext:{leads:{}}},days:Array.from({length:40},(_,k)=>({date:date(k),ranked:k<36?['z500','t2m']:[],
    sums:{z500:{gfs:cell(9),icon:cell(8)},t2m:{gfs:cell(1+k),icon:cell(20)}},
    guests:{weathernext:{ranked:k<36?(k>=6?['z500','t2m']:['t2m']):[],contingency:{},sums:{...(k>=6?{z500:{gfs:cell(9),icon:cell(8),weathernext:cell(5)}}:{}),
      t2m:{gfs:cell(1+k),icon:cell(20),weathernext:cell(2)}}}}}))};
  const choices=core.dayChoices(summary,'weathernext');
  assert.deepEqual([choices.length,choices[0],choices[5].span,choices[6],choices[35]],
    [36,{date:date(0),span:90},90,{date:date(6),span:30},{date:date(35),span:30}]);
  choices.forEach(({date,span})=>['z500','t2m'].forEach(v=>{
    const metric={v,stat:'rmse'},shown=core.withGuest(summary,'weathernext',span);
    const point=core.rankHistory(core.rankedPeriod(shown.days,span),metric,true).find(item=>item.date===date);
    const rows=core.standing(shown.days.filter(day=>day.date===date),metric,true,shown.models).filter(row=>row.rank);
    assert.deepEqual(Object.fromEntries(rows.map(row=>[row.model,row.rank])),point.ranks);
    assert.deepEqual(Object.fromEntries(rows.map(row=>[row.model,row.value])),point.values);
    assert.equal('weathernext' in point.ranks,v==='t2m' || span===30);
  }));
  assert.deepEqual(core.dayChoices({days:[]},'weathernext'),[]);
});

test('sample summary has every metric ranked and leads to each model\'s last lead',()=>{
  const sample=core.buildSample(Date.UTC(2026,11,18));
  assert.equal(sample.days.length,90);
  METRICS.forEach(metric=>{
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

test('WeatherNext 3 brings its own sample',()=>{
  const metric=id=>METRICS.find(m=>m.id===id);
  const cell=value=>[1,value,value*value,Math.abs(value)];
  const summary={models:['gfs','cmc'],
    days:[{date:'20261221',ranked:['t2m','z500'],missing:[],sums:{t2m:{gfs:cell(1),cmc:cell(2)},z500:{gfs:cell(9),cmc:cell(8)}},contingency:{}},
      {date:'20261222',ranked:['t2m'],missing:[],sums:{t2m:{gfs:cell(1),cmc:cell(2)}},contingency:{precip6_1:{gfs:[9,0,0,0]}},
        guests:{weathernext:{ranked:['t2m','precip6'],sums:{t2m:{gfs:cell(3),cmc:cell(2),weathernext:cell(1)}},contingency:{precip6_1:{gfs:[1,0,0,0],weathernext:[1,0,0,0]}}}}}],
    leads:{days:30,sums:{t2m:{gfs:{24:cell(1)}},z500:{gfs:{24:cell(9)}}},contingency:{}},
    guests:{weathernext:{from:'20261222',leads:{sums:{t2m:{gfs:{24:cell(3)},weathernext:{24:cell(1)}}},contingency:{}}}}};
  const before=JSON.stringify(summary);
  const on=core.withGuest(summary,'weathernext');
  assert.equal(JSON.stringify(summary),before);
  assert.deepEqual(on.models,['gfs','cmc','weathernext']);
  // An element it has a ranked day for: only its days, every model on the shared cases. The others: as before.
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
  const ranks=id=>core.rankHistory(on.days,METRICS.find(m=>m.id===id),true).map(item=>[item.date,item.ranks]);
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
  // At a lead it has, every model is on the shared cases; the other leads stay as they were.
  assert.deepEqual([curve.weathernext.map(p=>p.value),curve.gfs.map(p=>p.value)],[[5],[7,9]]);
  assert.equal(core.leadCurve(on.leads,'t850','rmse').gfs[0].value,1);
  // Ranks and period sums still wait.
  assert.deepEqual(on.days[1].sums.z500,{gfs:cell(9)});
  assert.equal(core.guestUpperStart(summary,'weathernext','z500'),'20261222');
  assert.equal(core.guestUpperStart(summary,'weathernext','t850'),null);
  assert.equal(core.guestUpperStart(summary,'weathernext','t2m'),null);
  summary.days[1].guests.weathernext.ranked=['z500'];
  assert.equal(core.guestUpperStart(summary,'weathernext','z500'),null);
});

test('aloft WeatherNext 3 joins a period once its ranked days fill it, and the earlier days stay until then',()=>{
  const cell=value=>[1,value,value*value,Math.abs(value)];
  const date=n=>new Date(Date.UTC(2026,10,18+n)).toISOString().slice(0,10).replace(/-/g,'');
  const summary=guestDays=>({models:['gfs'],guests:{weathernext:{leads:{}}},days:Array.from({length:40+guestDays},(_,n)=>({date:date(n),
    ranked:['z500','t2m'],sums:{z500:{gfs:cell(9)},t2m:{gfs:cell(1)}},...(n>=40?{guests:{weathernext:{ranked:['z500','t2m'],contingency:{},
      sums:{z500:{gfs:cell(7),weathernext:cell(5)},t2m:{gfs:cell(1),weathernext:cell(1)}}}}}:{})}))});
  const shown=(days,count,name)=>core.rankedPeriod(core.withGuest(summary(days),'weathernext',count).days,count).filter(day=>day.ranked.includes(name));
  assert.equal(shown(1,30,'z500').length,30);
  assert.equal('weathernext' in shown(1,30,'z500')[29].sums.z500,false);
  assert.equal(shown(6,7,'z500').length,7);
  assert.equal(core.guestJoins(summary(6),'weathernext','z500',7),false);
  assert.equal(core.guestJoins(summary(7),'weathernext','z500',7),true);
  assert.equal(core.guestJoins(summary(7),'weathernext','z500',30),false);
  assert.equal(core.guestJoins(summary(30),'weathernext','z500',30),true);
  assert.equal(shown(7,7,'z500').length,7);
  assert.equal('weathernext' in shown(7,7,'z500')[0].sums.z500,true);
  // The surface is ranked with it from its first day, as before.
  assert.equal(core.guestJoins(summary(1),'weathernext','t2m',30),true);
  // The note under the lead time chart stays while the chart holds fewer days than the others have.
  assert.equal(core.guestUpperStart(summary(7),'weathernext','z500',30),date(40));
  assert.equal(core.guestUpperStart(summary(30),'weathernext','z500',30),null);
});

test('without a ranked day of WeatherNext 3 the ranks of the other models stay',()=>{
  const day=(date,found)=>({date,ranked:['t2m'],missing:[],sums:{t2m:{gfs:[1,1,1,1]}},contingency:{precip6_1:{gfs:[4,0,0,0]}},...(found?{guests:{weathernext:{ranked:[],sums:{},contingency:{}}}}:{})});
  const on=core.withGuest({models:['gfs'],days:[day('20261221'),day('20261222',true)],guests:{weathernext:{}}},'weathernext');
  assert.deepEqual(on.days.map(item=>[item.ranked,item.sums.t2m.gfs[0],item.contingency.precip6_1.gfs[0]]),[[['t2m'],1,4],[['t2m'],1,4]]);
  assert.equal(on.models.length,2);
});

test('the sample has WeatherNext 3 on every day',()=>{
  const sample=core.buildSample(Date.UTC(2026,11,18));
  assert.equal(core.guestRankedDays(sample,core.GUEST),90);
  const on=core.withGuest(sample,core.GUEST);
  METRICS.forEach(metric=>{
    const history=core.rankHistory(on.days,metric,true);
    assert.ok(history.length>80,metric.id);
    assert.ok('weathernext' in history[0].ranks,metric.id);
  });
  assert.equal(core.monthTrend(on.months,120).models.weathernext.length,core.monthTrend(on.months,120).months.length);
});

test('a station file takes the place of the national scores and keeps the rest',()=>{
  const cell=value=>[1,value,value*value,Math.abs(value)];
  const summary={models:['gfs'],rules:{x:1},days:[{date:'20261218',ranked:['t2m','z500'],sums:{t2m:{gfs:cell(9)}}}],leads:{sums:{t2m:{gfs:{24:cell(9)}}}},
    guests:{weathernext:{from:'20261218',leads:{sums:{t2m:{gfs:{24:cell(8)}}}}}}};
  const file={station:'47108',days:[{date:'20261218',ranked:['t2m'],sums:{t2m:{gfs:cell(2)}}}],leads:{sums:{t2m:{gfs:{24:cell(2)}}}}};
  const one=core.withStation(summary,file);
  assert.deepEqual([one.rules,one.models,one.station],[{x:1},['gfs'],'47108']);
  assert.equal(core.leadCurve(one.leads,'t2m','rmse').gfs[0].value,2);
  assert.deepEqual(one.guests.weathernext,{from:'20261218',leads:{sums:{},contingency:{}}}); // never the national curve
  assert.equal(summary.leads.sums.t2m.gfs[24][1],9);
  const {guests,...rest}=summary;
  assert.ok(!('guests' in core.withStation(rest,{...file,guests:{weathernext:{leads:{}}}}))); // not signed in
});

test('the surface and the upper-air file of a station become one, day by day',()=>{
  const cell=value=>[1,value,value*value,Math.abs(value)];
  const file=(name,dates,value)=>({station:'47102',updated_at:name,days:dates.map(date=>({date,missing:[],ranked:[name],sums:{[name]:{gfs:cell(value)}},contingency:{},
    guests:{weathernext:{sums:{[name]:{weathernext:cell(value)}},ranked:[name]}}})),leads:{days:30,sums:{[name]:{gfs:{24:cell(value)}}},contingency:{}},
    guests:{weathernext:{leads:{sums:{[name]:{weathernext:{24:cell(value)}}}}}}});
  const surface=file('t2m',['20261218','20261219'],2),sonde=file('z500',['20261217','20261218'],9);
  const one=core.joinStation(surface,sonde);
  assert.deepEqual(one.days.map(day=>[day.date,day.ranked]),[['20261217',['z500']],['20261218',['t2m','z500']],['20261219',['t2m']]]);
  assert.deepEqual([Object.keys(one.days[1].sums),one.days[1].guests.weathernext.ranked],[['t2m','z500'],['t2m','z500']]);
  assert.deepEqual([Object.keys(one.leads.sums),one.leads.days,Object.keys(one.guests.weathernext.leads.sums)],[['t2m','z500'],30,['t2m','z500']]);
  assert.deepEqual([core.joinStation(null,sonde),core.joinStation(surface,null),core.joinStation(null,null)],[sonde,surface,null]);
  assert.equal(surface.days[0].ranked.length,1); // the files stay as they were read
  assert.ok(core.SONDES.length===9 && core.SONDES.every(({id})=>/^47\d{3}$/.test(id)));
});

test('the lead curve leaves out leads and a guest with too few cases',()=>{
  const cell=(n,value)=>[n,n*value,n*value*value,n*Math.abs(value)];
  const base={gfs:{24:cell(30,1),48:cell(24,1),180:cell(7,9)}};
  const summary=n=>({models:['gfs'],days:[],leads:{sums:{z500:base},contingency:{precip6_1:{gfs:{24:[1,1,1,27],180:[9,0,0,0]}}}},
    guests:{weathernext:{leads:{sums:{z500:{gfs:{24:cell(n,2)},weathernext:{24:cell(n,3)}}}}}}});
  const curve=n=>core.leadCurve(core.withGuest(summary(n),'weathernext').leads,'z500','rmse');
  assert.deepEqual([curve(23).gfs.map(p=>[p.lead,p.value]),curve(23).weathernext],[[[24,1],[48,1]],undefined]);
  assert.deepEqual([curve(24).gfs.map(p=>[p.lead,p.value]),curve(24).weathernext.map(p=>p.value)],[[[24,2],[48,1]],[3]]);
  assert.deepEqual(core.leadCurve(summary(1).leads,'precip6','csi',1).gfs.map(p=>p.lead),[24]);
  assert.deepEqual(core.dayBias({sums:{z500:base}},'z500').gfs.map(bar=>bar.day),[1,2]);
});

test('the composite is the geometric mean of each element against the mean of the models',()=>{
  const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} ${b}`);
  const both=core.composite({z500:{gfs:20,cmc:5},t850:{gfs:2,cmc:2}});
  near(both.values.cmc,Math.SQRT1_2); near(both.values.gfs,Math.SQRT2); near(both.parts.cmc.z500,0.5); near(both.parts.cmc.t850,1);
  // the unit does not matter, a model without one element is left out, an element without errors too
  near(core.composite({z500:{gfs:200,cmc:50},t850:{gfs:2,cmc:2}}).values.cmc,both.values.cmc);
  assert.deepEqual(Object.keys(core.composite({z500:{gfs:20,cmc:5,icon:9},t850:{gfs:2,cmc:2}}).values),['gfs','cmc']);
  near(core.composite({z500:{gfs:20,cmc:5},t850:{gfs:0,cmc:0}}).values.cmc,0.5);
  assert.deepEqual(core.composite({z500:{gfs:20}}).values,{});
});

test('the composite of days: one element may be missing, rain needs events at a station',()=>{
  const cell=value=>[1,value,value*value,Math.abs(value)];
  const sums=(names,extra)=>Object.fromEntries(names.map(name=>[name,{gfs:cell(2),cmc:cell(1),...extra}]));
  const upper=core.partsOf('all_upper'),metric={v:'all_upper',stat:'rmse'};
  const day=(date,names)=>({date,ranked:names,sums:sums(names)});
  const days=[day('20261218',upper),day('20261219',upper.slice(0,4)),day('20261220',upper.slice(0,3))];
  assert.deepEqual(core.rankHistory(days,metric,true).map(item=>[item.date,item.ranks]),[['20261218',{cmc:1,gfs:2}],['20261219',{cmc:1,gfs:2}]]);
  assert.deepEqual(core.standing(days,metric,true,['gfs','cmc','weathernext']).map(row=>[row.model,row.rank]),[['cmc',1],['gfs',2],['weathernext',0]]);
  const surface=core.partsOf('all_surface'),rain={v:'all_surface',stat:'rmse'};
  const wet=hits=>[{date:'20261218',ranked:['t2m_raw',...surface],sums:{...sums([...surface,'t2m_raw']),precip6:{gfs:cell(1),cmc:cell(9)}},contingency:{precip6_1:{gfs:[hits,0,0,9]}}}];
  assert.ok(!('precip6' in core.compositeOf(wet(2),rain,false,3).parts.gfs) && 'precip6' in core.compositeOf(wet(3),rain,false,3).parts.gfs);
  assert.ok('t2m_raw' in core.compositeOf(wet(3),rain,false,3).parts.gfs && 't2m' in core.compositeOf(wet(3),rain,true,3).parts.gfs);
});

test('the composite orders the models, its lead curve keeps to shared leads',()=>{
  const names=core.partsOf('all_upper'),cell=value=>[10,0,10*value*value,10*value];
  const day={date:'20261218',ranked:names,sums:Object.fromEntries(names.map(name=>[name,{aifs:cell(1),icon:cell(1.02),gfs:cell(2)}]))};
  assert.deepEqual(core.standing([day],{v:'all_upper',stat:'rmse'},true,['gfs','icon','aifs']).map(row=>[row.model,row.rank]),[['aifs',1],['icon',2],['gfs',3]]);
  const leads={sums:Object.fromEntries(names.map((name,k)=>[name,{aifs:{12:cell(1),24:cell(1),36:cell(1)},gfs:{12:cell(2),24:cell(2),...(k?{36:cell(2)}:{})}}]))};
  const curve=core.compositeCurve(leads,{v:'all_upper',stat:'rmse'},true);
  assert.deepEqual([curve.aifs.map(point=>point.lead),Object.keys(curve)],[[12,24],['aifs','gfs']]);
  assert.ok(Math.abs(curve.aifs[0].value-Math.SQRT1_2)<1e-9);
  assert.deepEqual(core.compositeCurve({},{v:'all_upper',stat:'rmse'},true),{});
});

test('one station is ranked on rain only when it rained there',()=>{
  const metric=METRICS.find(item=>item.id==='precip6_ets1');
  const day=(date,hits,misses)=>({date,ranked:['precip6'],contingency:{precip6_1:{gfs:[hits,2,misses,20],cmc:[0,1,hits+misses,21]}}});
  const days=[day('20261218',0,0),day('20261219',2,0),day('20261220',2,1)];
  assert.equal(core.rankHistory(days,metric,true).length,3);
  assert.deepEqual(core.rankHistory(days,metric,true,core.STATION_MIN_EVENTS).map(item=>item.date),['20261220']);
});

test('the sample stations have surface scores that differ from each other',()=>{
  const sample=core.buildSample(Date.UTC(2026,11,18));
  const [a,b]=['47108','47184'].map(id=>core.withStation(sample,core.buildStationSample(sample,id)));
  const metric=METRICS[0];
  assert.equal(core.rankHistory(a.days,metric,true).length,sample.days.length);
  assert.notDeepEqual(core.rankHistory(a.days,metric,true)[0].values,core.rankHistory(b.days,metric,true)[0].values);
  assert.ok(!('z500' in a.leads.sums) && !a.days[0].ranked.includes('z500'));
  assert.ok('weathernext' in core.withGuest(a,core.GUEST).leads.sums.t2m);
  const aloft=core.buildStationSample(sample,'47102',true);
  assert.ok('z500' in aloft.leads.sums && !('t2m' in aloft.leads.sums) && !aloft.days[0].ranked.includes('t2m'));
});

test('names join the number and its unit, and the rank chart has short model names',()=>{
const names=Object.values(core.VARIABLES).map(info=>info.name);
assert.ok(names.every(name=>!/\d (m|hPa|mm)\b/.test(name)),names.join());
assert.deepEqual([core.VARIABLES.wind10.name,core.VARIABLES.wind850.name,core.VARIABLES.q700.name],['10m 바람','850hPa 바람','700hPa 비습']);
assert.deepEqual(['kim','weathernext','ecmwf','new'].map(model=>core.modelLabel(model).short),['KIM','WN3','ECMWF','new']);
// Only the 2 m temperature and dewpoint of WeatherNext 3 are its station head.
assert.deepEqual(Object.keys(core.VARIABLES).filter(name=>core.modelLabel('weathernext',name).title==='WeatherNext3 Station Head').sort(),['t2m','t2m_raw','td2m']);
assert.ok(Object.keys(core.VARIABLES).every(name=>core.modelLabel('weathernext',name).short==='WN3')); // 상자 글자는 하나로(12-26 사용자)
assert.equal(core.modelLabel('weathernext','td2m').title,'WeatherNext3 Station Head');
assert.equal(core.modelLabel('gfs','t2m').short,'GFS');
assert.equal(core.MODEL_INFO.weathernext.name,'WN3');
});

test('the standing is by the score of the whole period, models without one last',()=>{
const days=[{date:'20261218',ranked:['mslp','precip6'],sums:{mslp:{gfs:[2,0,8,4],cmc:[2,0,2,2]}},contingency:{precip6_1:{gfs:[5,0,5,9],cmc:[1,0,9,9]}}},
{date:'20261219',ranked:[],sums:{mslp:{gfs:[2,0,0,0]}}}];
const names=['cmc','gfs','weathernext'];
assert.deepEqual(core.standing(days,{v:'mslp',stat:'rmse'},false,names),
[{model:'cmc',value:1,rank:1},{model:'gfs',value:2,rank:2},{model:'weathernext',value:null,rank:0}]);
assert.deepEqual(core.standing(days,{v:'precip6',stat:'csi',threshold:1},false,names).map(item=>item.model),['gfs','cmc','weathernext']);
Object.values(core.MODEL_INFO).forEach(info=>assert.ok(info.title && info.org,info.name));
});

test('the page has ten elements and a composite of each group',()=>{
assert.deepEqual([core.partsOf('all_surface'),core.partsOf('all_upper'),core.partsOf('t2m')],[['t2m','td2m','wind10','mslp','precip6'],['z500','q700','t850','wind850','wind_top'],null]);
assert.deepEqual([core.isUpper('all_surface'),core.isUpper('all_upper')],[false,true]);
const names=Object.keys(core.VARIABLES).filter(name=>name!=='t2m_raw' && !core.partsOf(name));
assert.deepEqual(names,['t2m','td2m','wind10','mslp','precip6','z500','q700','t850','wind850','wind_top']);
});

test('the daily bias pools the leads of a day and leaves out a model\'s part of a day',()=>{
const leads={sums:{t2m:{
gfs:{6:[1,2,4,2],12:[1,0,0,0],18:[1,0,0,0],24:[1,2,4,2],30:[1,-1,1,1],36:[1,-1,1,1],42:[1,-1,1,1],48:[1,-1,1,1],54:[1,9,81,9]},
icon:{6:[1,1,1,1],12:[1,1,1,1],18:[1,1,1,1],24:[1,1,1,1],30:[1,5,25,5]}}},
contingency:{precip6_1:{gfs:{6:[4,2,0,10],12:[0,4,1,10],30:[1,9,1,10],36:[0,0,0,10]}}}};
assert.deepEqual(core.dayBias(leads,'t2m',1),{gfs:[{day:1,value:1,n:4},{day:2,value:-1,n:4}],icon:[{day:1,value:1,n:4}]});
assert.deepEqual(core.dayBias(leads,'precip6',1),{gfs:[{day:1,value:2,n:5}]}); // two events on day 2 are too few
assert.deepEqual(core.dayBias({},'z500',1),{});
});

test('the monthly height error has a point per month and lead, and WeatherNext 3 only once it has the long leads',()=>{
const cell=value=>[1,value,value*value,Math.abs(value)];
const months={202701:{gfs:{72:cell(12)}},202612:{gfs:{72:cell(10),120:cell(20),168:cell(30)},cmc:{120:cell(22)}}};
assert.deepEqual(core.monthTrend(months,120),{months:['202612'],models:{gfs:[{month:'202612',value:20,n:1}],cmc:[{month:'202612',value:22,n:1}]}});
assert.deepEqual(core.monthTrend(months,72).months,['202612','202701']);
assert.deepEqual(core.monthTrend(undefined,72),{months:[],models:{}});
const own={202612:{gfs:{72:cell(1)},weathernext:{72:cell(1)}},202701:{gfs:{168:cell(2)},weathernext:{168:cell(3)}}};
const on=core.withGuest({days:[],months,guests:{weathernext:{months:own,leads:{}}}},'weathernext');
assert.deepEqual([on.months[202612],on.months[202701]],[months[202612],own[202701]]);
});

test('names at the end of the rank lines do not overlap on ties',()=>{
  const y=rank=>(rank-0.5)*29, ends=ranks=>ranks.map((rank,k)=>({model:'m'+k,y:y(rank)}));
  assert.deepEqual(core.spreadNames(ends([1,2,3]),12,7),{m0:y(1),m1:y(2),m2:y(3)});
  for(const ranks of [[1,1,1,1,1,6,6,8,9],[1,2,2,2,2,2,2,2,9],[1,1,1,1,1,1,1,1,1],[1,2,3,4,5,6,7,8,8]]){
    const at=Object.values(core.spreadNames(ends(ranks),12,7)).sort((a,b)=>a-b);
    at.slice(1).forEach((value,k)=>assert.ok(value-at[k]>=11.99,ranks+' '+at));
    assert.ok(at[0]>=7 && at[at.length-1]<=9*29);
  }
});

// 매일 만드는 일기도 장수. 생산 저장소(CDS-Public-Charts) public_charts/policy.py의 리드·사이클·산출물 목록을 옮긴 것이다.
// 산출물 하나를 하루에 만드는 장수를 [00/12Z, 06/18Z]로 적는다. 기상청이 만드는 그림(KIM_GDAPS 전부, UKUM과 ECMWF 아시아의 00/12Z 앞쪽)은 넣지 않는다.
// 리드 수가 뷰어(public-charts.js)와 어긋나면 tests/report.test.js가 알려 준다.
globalThis.CDSProduction=(()=>{
const MODELS=[
  {id:'kim_gdps',name:'KIM_GDAPS',short:'KIM',color:'#f97316'},
  {id:'ukmo',name:'UKUM',short:'UKUM',color:'#2563eb'},
  {id:'ecmwf',name:'ECMWF',short:'EC',color:'#e11d2e'},
  {id:'aifs',name:'AIFS',short:'AIFS',color:'#f472b6'},
  {id:'gfs',name:'GFS',short:'GFS',color:'#16a34a'},
  {id:'aigfs',name:'AIGFS',short:'AIGFS',color:'#84cc16'},
  {id:'cmc',name:'CMC',short:'CMC',color:'#0891b2'},
  {id:'icon',name:'ICON',short:'ICON',color:'#9333ea'}
];
const COMMON=[['gph200','200/300 고도'],['gph500','500 고도'],['gph700','700 고도'],['ept850','850 상당온위'],['ept925','925 상당온위'],
  ['wnd850','850 유선'],['wnd925','925 유선'],['anltpw','가강수량'],['anlsfc','지상 습수']];
const REGIONS=[
  {id:'asia',name:'아시아',products:[...COMMON,['surfce','해면기압, 강수']]},
  {id:'hkor',name:'한반도',products:[...COMMON,['acptot','시간별 누적강수'],['acrain','총누적강수']]}
];
// ECMWF 한반도는 0.1도(00/12Z 0~360h, 06/18Z 0~144h)와 06/18Z 0.25도를 함께 만든다.
const DAILY={
  kim_gdps:{asia:[0,0],hkor:[0,0]},ukmo:{asia:[4,48],hkor:[4,48]},ecmwf:{asia:[20,70],hkor:[106,140]},
  aifs:{asia:[106,106],hkor:[106,106]},gfs:{asia:[106,106],hkor:[106,106]},aigfs:{asia:[106,106],hkor:[106,106]},
  cmc:{asia:[86,0],hkor:[86,0]},icon:{asia:[76,66],hkor:[76,66]}
};
// UKUM 00/12Z 한반도 강수는 겨울철(10~4월)에만 합성도로 다시 만든다.
const WINTER={ukmo:{hkor:{acptot:[74,48],acrain:[74,48]}}};
// 240시간보다 먼 예보로 산출물 하나당 하루에 만드는 장수.
const FAR={ecmwf:20,aifs:40,gfs:40,aigfs:40};
const isWinter=day=>{const month=Number(day.slice(5,7));return month>=10||month<=4;};
const daily=(model,region,product,day)=>(isWinter(day)&&WINTER[model]?.[region]?.[product])||DAILY[model]?.[region]||[0,0];
return {MODELS,REGIONS,DAILY,FAR,daily,isWinter};
})();

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const listeners={};
class Element{
  constructor(tag){this.tag=tag;this.style={};this.hidden=false;this.attributes={};this.children=[];this.isConnected=true;
    const classes=new Set();this.classList={add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c),
      toggle:(c,on)=>{(on===undefined?!classes.has(c):on)?classes.add(c):classes.delete(c);}};}
  setAttribute(k,v){this.attributes[k]=String(v);}
  append(...items){this.children.push(...items);}
  appendChild(item){this.children.push(item);return item;}
  remove(){this.isConnected=false;}
  closest(selector){return selector==='img'&&this.tag==='img'?this:null;}
}
function image(left,top,width,height,src,naturalWidth=width*2,naturalHeight=height*2){
  const img=new Element('img');img.complete=true;img.naturalWidth=naturalWidth;img.naturalHeight=naturalHeight;img.currentSrc=src;
  img.getBoundingClientRect=()=>({left,top,width,height});return img;
}
let imgs=[image(0,0,400,300,'https://a.example/1.webp'),image(420,0,400,300,'https://a.example/2.webp')];
const root=new Element('div');root.querySelectorAll=()=>imgs;root.contains=node=>imgs.includes(node);
const dispatch=(type,event)=>listeners[type](Object.assign({preventDefault(){}},event));
const body=new Element('body');
const store=new Map();
const context={
  console,Element,
  document:{getElementById:id=>id==='chartImages'?root:null,createElement:tag=>new Element(tag),body,
    documentElement:new Element('html'),addEventListener:(type,fn)=>{listeners[type]=fn;}},
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
  getComputedStyle:()=>({visibility:'visible'}),
  CDSViewerIcons:name=>({icon:name}),
  addEventListener:()=>{}
};
context.window=context;context.globalThis=context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname,'..','chart-magnifier.js'),'utf8'),context);
const magnifier=context.CDSChartMagnifier;
const lenses=()=>body.children.filter(lens=>lens.isConnected&&!lens.hidden);

const button=magnifier.button();
assert.equal(button.attributes['aria-pressed'],'false');
assert.equal(button.children[0].icon,'ZoomIn');
listeners.pointermove({target:imgs[0],clientX:100,clientY:150,pointerType:'mouse'});
assert.equal(lenses().length,0,'Inactive magnifier draws nothing');

button.onclick();
assert.equal(button.attributes['aria-pressed'],'true');
listeners.pointermove({target:imgs[0],clientX:100,clientY:150,pointerType:'mouse'});
assert.equal(lenses().length,1,'Single view shows one loupe');
const lens=lenses()[0];
assert.equal(lens.style.left,(100-95)+'px');
assert.equal(lens.style.top,(150-95)+'px');
assert.equal(lens.style.backgroundSize,'1000px 750px','2.5x zoom of the displayed size');
assert.equal(lens.style.backgroundPosition,`${95-0.25*1000}px ${95-0.5*750}px`,'Loupe centre shows the pointed spot');
assert.match(lens.style.backgroundImage,/1\.webp/);

root.classList.add('compare-images');
listeners.pointermove({target:imgs[0],clientX:100,clientY:150,pointerType:'mouse'});
const shown=lenses();
assert.equal(shown.length,2,'Comparison shows a loupe on every chart');
const second=shown.find(item=>/2\.webp/.test(item.style.backgroundImage));
assert.equal(second.style.left,(420+100-95)+'px','Same relative position on the other chart');
assert.equal(second.style.backgroundPosition,lens.style.backgroundPosition);

let prevented=false;
for(let i=0;i<30;i++) listeners.wheel({target:imgs[0],deltaY:-1,preventDefault:()=>{prevented=true;}});
assert(prevented);
assert.equal(magnifier.zoom,6,'Zoom is capped');
assert.equal(store.get('cds.viewer.magnifier-zoom'),'6');
for(let i=0;i<30;i++) listeners.wheel({target:imgs[0],deltaY:1,preventDefault:()=>{}});
assert.equal(magnifier.zoom,1.5,'Zoom has a floor');

listeners.pointermove({target:new Element('div'),clientX:0,clientY:0,pointerType:'mouse'});
assert.equal(lenses().length,0,'Leaving the charts hides the loupes');

listeners.pointermove({target:imgs[0],clientX:100,clientY:280,pointerType:'touch'});
const touched=lenses().find(item=>/1\.webp/.test(item.style.backgroundImage));
assert(parseFloat(touched.style.top)<280-190,'On touch the loupe sits above the finger');
listeners.pointermove({target:imgs[0],clientX:100,clientY:150,pointerType:'touch'});
assert(parseFloat(touched.style.top)>150,'Near the top edge the loupe moves below the finger');
listeners.pointerup({pointerType:'touch'});
assert.equal(parseFloat(touched.style.top),150-95,'Lifting the finger centres the loupe on the spot');

listeners.keydown({key:'Escape'});
assert.equal(magnifier.active,false);
assert.equal(button.attributes['aria-pressed'],'false');
assert.equal(lenses().length,0,'Escape removes every loupe');

// 겨울철 3패널 합성도: 한 장 안의 패널 3개에 같은 위치로 돋보기를 띄운다.
const vertical=image(0,0,200,684,'https://cds.example/202612/gfs_hkor_acptot1_s024_2026120900_abc.webp',584,1998);
const horizontal=image(300,0,876,333,'https://data.example/kim_gdps_erly_hkor_acptot_s024_2026120900.png',1752,666);
const ecmwf=image(600,0,200,661,'https://data.example/ecmw_lc20_hkor_acrain1_s024_2026120900.gif',601,1986);
const onePanel=image(900,0,300,342,'https://data.example/ukum_erly_hkor_acptot_s024_2026120600.png',600,685);
const summer=image(0,0,400,300,'https://data.example/kim_gdps_erly_asia_acptot_ft06_pa4_s024_2026070100.png',800,600);
assert.deepEqual({...magnifier._layoutFor(vertical)},{count:3,vertical:true},'acptot1 stacks three panels');
assert.deepEqual({...magnifier._layoutFor(horizontal)},{count:3,vertical:false},'Single-view winter composite is a horizontal triptych');
assert.deepEqual({...magnifier._layoutFor(ecmwf)},{count:3,vertical:true},'ECMWF 601x1986 is also three panels');
const stacked=image(0,0,200,684,'blob:https://cds.example/1',584,1998);
stacked.dataset={chartUrl:'https://cds.example/202612/gfs_hkor_acptot_s024_2026122212_abc.webp?_cds_refresh=1#stack3'};
assert.deepEqual({...magnifier._layoutFor(stacked)},{count:3,vertical:true},'A composite stacked in the browser is known by its chart address');
assert.deepEqual({...magnifier._layoutFor(onePanel)},{count:1,vertical:false},'KMA one-panel fallback after 48 h is not split');
assert.deepEqual({...magnifier._layoutFor(summer)},{count:1,vertical:false},'Ordinary charts are not split');

const centre=(l,edge)=>parseFloat(l.style[edge])+parseFloat(l.style.width)/2;
imgs=[vertical];root.classList.remove('compare-images');
magnifier.setActive(true);
// 두 번째 패널(228~456px) 안, 패널 기준 (0.25, 0.5) 위치
dispatch('pointermove',{target:vertical,clientX:50,clientY:228+114,pointerType:'mouse'});
let shownLenses=lenses();
assert.equal(shownLenses.length,3,'Every winter panel gets a loupe');
assert.deepEqual(shownLenses.map(l=>centre(l,'top')).sort((a,b)=>a-b),[114,342,570],'Same position in each panel');
assert(shownLenses.every(l=>centre(l,'left')===50));

imgs=[horizontal];
dispatch('pointermove',{target:horizontal,clientX:300+292*2+73,clientY:100,pointerType:'mouse'});
shownLenses=lenses();
assert.equal(shownLenses.length,3);
assert.deepEqual(shownLenses.map(l=>centre(l,'left')-300).sort((a,b)=>a-b),[73,365,657],'Horizontal panels share the spot');

// 비교 모드: 3패널 + 1패널 섞여도 패널 기준 같은 위치
imgs=[vertical,onePanel];root.classList.add('compare-images');
dispatch('pointermove',{target:vertical,clientX:100,clientY:114,pointerType:'mouse'});
assert.equal(lenses().length,4,'Three panels plus the one-panel fallback');

// 클릭 고정: 마우스가 차트를 벗어나도 남고, 캡처용 정보를 내준다.
dispatch('click',{target:vertical,clientX:100,clientY:114,pointerType:'mouse'});
assert.equal(magnifier.pinned,true);
assert(lenses().every(l=>l.classList.contains('pinned')));
dispatch('pointermove',{target:new Element('div'),clientX:0,clientY:0,pointerType:'mouse'});
assert.equal(lenses().length,4,'Pinned loupes stay when the pointer leaves');
dispatch('pointermove',{target:vertical,clientX:10,clientY:10,pointerType:'mouse'});
assert.equal(centre(lenses()[0],'left'),100,'Pinned loupes ignore mouse movement');
const pinnedZoom=magnifier.zoom;
let wheelPrevented=false;
dispatch('wheel',{target:vertical,deltaY:-1,preventDefault:()=>{wheelPrevented=true;}});
assert.equal(magnifier.zoom,pinnedZoom,'Pinned loupes keep their zoom');
assert.equal(wheelPrevented,false,'The wheel scrolls the page while pinned');
const specs=magnifier.lensSpecs(vertical);
assert.equal(specs.length,3);
assert.deepEqual([...specs.map(spec=>+spec.fy.toFixed(4))],[0.1667,0.5,0.8333]);
assert(specs.every(spec=>spec.fx===0.5&&spec.diameter===130/200&&spec.zoom===magnifier.zoom));
assert.equal(magnifier.lensSpecs(onePanel).length,1);
dispatch('click',{target:vertical,clientX:150,clientY:114,pointerType:'mouse'});
assert.equal(magnifier.pinned,false,'Clicking again releases the pin');
dispatch('click',{target:vertical,clientX:150,clientY:114,pointerType:'mouse'});
assert.equal(magnifier.pinned,true);
listeners.keydown({key:'Escape'});
assert.equal(magnifier.active,true,'First Escape only releases the pin');
assert.equal(magnifier.pinned,false);
assert.equal(magnifier.lensSpecs(vertical).length,0,'Unpinned loupes are not captured');
listeners.keydown({key:'Escape'});
assert.equal(magnifier.active,false);
console.log('Chart magnifier: loupe placement, comparison sync, zoom limits, touch offset, Escape, winter panels and pinning passed');

// 지름: 큰 화면과 휴대폰의 PC 버전에서는 키우고, 비교 모드의 작은 그림에서는 그림을 다 가리지 않게 줄인다.
const diameter=(img,view)=>{
  Object.assign(context,view);imgs=[img];magnifier.setActive(false);magnifier.setActive(true);
  dispatch('pointermove',{target:img,clientX:100,clientY:100,pointerType:'mouse'});
  return parseFloat(lenses()[0].style.width);
};
const large=image(0,0,1200,900,'https://a.example/3.webp');
assert.equal(diameter(large,{innerWidth:1366,innerHeight:680}),190);
assert.equal(diameter(large,{innerWidth:1920,innerHeight:1080}),254);
assert.equal(diameter(image(0,0,180,150,'https://a.example/4.webp'),{innerWidth:375,innerHeight:812}),110);
context.document.documentElement.style.getPropertyValue=()=>'2.133px';
assert.equal(diameter(large,{innerWidth:800,innerHeight:1732}),360,'The PC version on a phone is shown at half size');

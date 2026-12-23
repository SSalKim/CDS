const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const view=require('../phone-view.js');

test('the PC version is offered to phones only, not tablets, PCs or a phone asking for the desktop site',()=>{
  const phone=agent=>view.isPhone({userAgent:agent});
  assert.equal(phone('Mozilla/5.0 (Linux; Android 15; SM-S931N) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36'),true);
  assert.equal(phone('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1'),true);
  assert.equal(phone('Mozilla/5.0 (Linux; Android 15; SM-X910) AppleWebKit/537.36 Chrome/143.0 Safari/537.36'),false);
  assert.equal(phone('Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'),false);
  assert.equal(phone('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36'),false);
  assert.equal(phone('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36'),false);
});

test('the choice: PC stays, mobile rests for the day, never stays quiet',()=>{
  const today=view.dayKey(new Date(2026,11,23)),tomorrow=view.dayKey(new Date(2026,11,24));
  assert.equal(view.decide(null,today),'ask');
  assert.equal(view.decide(today,today),'mobile');
  assert.equal(view.decide(today,tomorrow),'ask');
  assert.equal(view.decide('never',tomorrow),'mobile');
  assert.equal(view.decide('pc',tomorrow),'pc');
  assert.ok(view.PC_WIDTH>760); // the widest phone layout is 760 px
});

test('the PC version fits the screen width of the current direction, also on an iPhone that keeps its portrait width',()=>{
  const width=(w,h,type,angle)=>view.screenWidth({screen:{width:w,height:h,orientation:type&&{type}},orientation:angle});
  assert.equal(width(360,800,'portrait-primary',0),360);
  assert.equal(width(800,360,'landscape-primary',90),800);
  assert.equal(width(390,844,'landscape-primary',90),844);
  assert.equal(width(390,844,undefined,-90),844);
});

test('every viewer page reads the choice right after its viewport line',()=>{
  ['index','radar','typhoon','meteogram','verify'].forEach(page=>
    assert.match(fs.readFileSync(path.join(__dirname,'..',`${page}.html`),'utf8'),
      /<meta name="viewport"[^>]*>\s*<script src="phone-view\.js\?v=\d+"><\/script>/,page));
});

test('only a phone showing the PC version tells the viewer to start fitted to the screen',()=>{
  const vm=require('node:vm');
  const source=fs.readFileSync(path.join(__dirname,'..','phone-view.js'),'utf8');
  const load=(userAgent,stored)=>{
    const meta={getAttribute:()=>'',setAttribute(){}};
    const window={navigator:{userAgent},localStorage:{getItem:()=>stored},addEventListener(){},
      screen:{width:390,height:844},orientation:0};
    vm.runInNewContext(source,{window,document:{addEventListener(){},querySelector:()=>meta,
      documentElement:{style:{setProperty(){}}}}});
    return window.CDSPhoneView?.pc===true;
  };
  const phone='Mozilla/5.0 (iPhone) Mobile/15E148';
  assert.equal(load(phone,'pc'),true);
  assert.equal(load(phone,'never'),false);
  assert.equal(load(phone,null),false);
  assert.equal(load('Mozilla/5.0 (Windows NT 10.0)','pc'),false);
});

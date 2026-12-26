/* 사이드바의 주간예보가이던스(Meteogram)와 수치모델종합검증 페이지 실행 버튼. */

function pageLauncher(page,name,lines,kind){
let section=document.createElement('div');
section.className='model-section meteogram-section'+(kind?` ${kind}-section`:'');

let button=document.createElement('button');
button.type='button';
button.className='meteogram-launcher'+(kind?` ${kind}-launcher`:'');
button.title=`${name} 페이지 열기`;
button.innerHTML=`<span class="meteogram-launcher-icon">↗</span><span class="meteogram-launcher-text"><span>${lines[0]}</span><span>${lines[1]}</span><small>(EXP)</small></span>`;
button.onclick=()=>window.open(page,'_blank','noopener');

section.appendChild(button);
return section;
}

function renderMeteogramLauncher(){
return pageLauncher('meteogram.html','주간예보가이던스(Meteogram)',['주간예보','가이던스']);
}

function renderVerifyLauncher(){
return pageLauncher('verify.html','수치모델종합검증(Forecast Verification)',['수치모델','종합검증'],'verify');
}

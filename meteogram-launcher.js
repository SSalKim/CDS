/* 사이드바의 주간예보가이던스(Meteogram) 페이지 실행 버튼. */

function openMeteogramPage(){
window.open('meteogram.html','_blank','noopener');
}

function renderMeteogramLauncher(){
let section=document.createElement('div');
section.className='model-section meteogram-section';

let button=document.createElement('button');
button.type='button';
button.className='meteogram-launcher';
button.title='주간예보가이던스(Meteogram) 페이지 열기';
button.innerHTML='<span class="meteogram-launcher-icon">↗</span><span class="meteogram-launcher-text"><span>주간예보</span><span>가이던스</span><small>(EXP)</small></span>';
button.onclick=openMeteogramPage;

section.appendChild(button);
return section;
}

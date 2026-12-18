/* 사이드바의 지점 예보 그래프(Meteogram)·수치모델 검증 페이지 실행 버튼. */

function openMeteogramPage(){
window.open('meteogram.html','_blank','noopener');
}

function renderMeteogramLauncher(){
let section=document.createElement('div');
section.className='model-section meteogram-section';

let button=document.createElement('button');
button.type='button';
button.className='meteogram-launcher';
button.title='지점 예보 그래프(Meteogram) 페이지 열기';
button.innerHTML='<span class="meteogram-launcher-icon">↗</span><span class="meteogram-launcher-text"><span>지점</span><span>예보 그래프</span></span>';
button.onclick=openMeteogramPage;

section.appendChild(button);

let verify=document.createElement('button');
verify.type='button';
verify.className='meteogram-launcher';
verify.title='수치모델 검증(ASOS·레윈존데 기준 모델 순위와 점수) 페이지 열기';
verify.innerHTML='<span class="meteogram-launcher-icon">↗</span><span class="meteogram-launcher-text"><span>수치모델</span><span>검증</span></span>';
verify.onclick=()=>window.open('verify.html','_blank','noopener');
section.appendChild(verify);
return section;
}

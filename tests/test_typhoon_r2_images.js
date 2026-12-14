const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const context={
  URLSearchParams,
  console,
  clearTimeout,
  document:{addEventListener(){}},
  setTimeout,
  window:{location:{search:''}}
};
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(path.join(__dirname,'..','typhoon-guidance.js'),'utf8'),
  context
);
const run=code=>vm.runInContext(code,context);

const image='data/2026/TYP_2629_KOGUMA/images/TYP_2629_KOGUMA_202610050000_120h.png';
const sha='a'.repeat(64);

assert.equal(
  run("typhoonR2IndexPathForArchivePath('data/2026/TYP_2629_KOGUMA/drive_archive.json')"),
  'data/2026/TYP_2629_KOGUMA/images_r2.json'
);

context.payload={images:{
  [image]:{sha256:sha,size:5},
  'data/2026/TYP_2629_KOGUMA/images/bad.png':{sha256:'short'},
  'data/2026/TYP_2629_KOGUMA/metadata/x.png':{sha256:sha}
}};
const images=JSON.parse(run('JSON.stringify([...normalizeTyphoonR2Images(payload)])'));
assert.deepEqual(images,[[image,`https://cds.uzo1o1.party/vtg/${image}?v=${'a'.repeat(16)}`]]);
assert.equal(run('normalizeTyphoonR2Images({images:[]}).size'),0);

// An image listed in R2 is shown from R2 first, whether its storm is active or archived to Drive.
context.imagePath=image;
run(`typhoonState.r2Images.set(imagePath,'https://cds.uzo1o1.party/vtg/'+imagePath+'?v=aaaa');
typhoonState.driveArchiveImages.set(imagePath,'https://lh3.googleusercontent.com/d/abcdefghijkl');`);
const urls=JSON.parse(run(`JSON.stringify(getTyphoonImageUrls({imagePath,generatedAt:'20261005010000'}))`));
assert.equal(urls[0],`https://cds.uzo1o1.party/vtg/${image}?v=aaaa`);
assert.ok(urls.some(url=>url.includes('lh3.googleusercontent.com')),'Drive stays a fallback');
assert.ok(urls[1].startsWith('https://raw.githubusercontent.com/SSalKim/CDS/main/'+image),'then the Git copy');

// Images that only Git or Drive hold keep their previous URLs.
const other='data/2026/TYP_2629_KOGUMA/images/TYP_2629_KOGUMA_202610050000_240h.png';
context.other=other;
const legacy=run(`getTyphoonImageUrl({imagePath:other,generatedAt:'20261005010000'})`);
assert.ok(legacy.startsWith('https://raw.githubusercontent.com/SSalKim/CDS/main/'+other),legacy);

console.log('typhoon R2 image tests passed');

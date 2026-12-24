'use strict';

const test=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const W=require('./core.js');
const designs=require('./designs.js');

// Artificial rectangles, a hole and diagonally touching squares.
// No vehicle data or third-party fixtures are required.
const N=W.N;
const sheet=new Uint8ClampedArray(N*N*4);
function block(x,y,w,h,color) {
  for(let j=y;j<y+h;j++) for(let i=x;i<x+w;i++) sheet.set(color,(j*N+i)*4);
}
const bg=[236,237,241,255], white=[255,255,255,255];
block(0,0,N,N,bg);
block(64,64,400,400,white);
block(160,160,64,64,bg);
block(464,464,100,100,white);
block(614,200,120,200,white);
block(614,200,120,1,[246,246,248,255]);
const model=W.decode(sheet);
test.equal(model.parts.length,3);
test.equal(model.parts[0].count,400*400-64*64);
test.equal(model.parts[0].d.split('M').length-1,2);
test(model.parts.every(p=>p.d.endsWith('Z')));
test(model.coverage[200*N+650]>=127 && model.coverage[200*N+650]<=135);
const art=new Uint8ClampedArray(sheet.length);
const ink=[8,91,183,255];
for(let i=0;i<art.length;i+=4) art.set(ink,i);
const painted=W.composite(model,art), clear=W.composite(model,art,true);
function at(a,x,y) {return Array.from(a.subarray((y*N+x)*4,(y*N+x)*4+4));}
test.deepEqual(at(painted,120,120),ink);
test.deepEqual(at(painted,170,170),bg);
test.deepEqual(at(clear,170,170),[0,0,0,0]);
test.deepEqual(at(clear,464,464),ink);
test.equal(at(clear,650,200)[3],model.coverage[200*N+650]);
test.deepEqual(W.composite(model,new Uint8ClampedArray(sheet.length)),sheet);
test.throws(()=>W.decode([0,0,0,0]));
test.throws(()=>W.decode(art));
test.throws(()=>W.composite(model,[]));
test.throws(()=>designs.makeArt('custom',model,'<script>'));
for(const name of Object.keys(designs.headings)) {
  if(name==='custom') continue;
  const art=designs.makeArt(name,model);
  const svg=designs.layered(model,name,art);
  test.equal((svg.match(/inkscape:groupmode="layer"/g)||[]).length,3);
  test.match(svg,/id="guide" style="display:none"/);
  test.match(svg,/clip-rule="evenodd"/);
  test.doesNotMatch(svg,/<image|<script/i);
  if(designs.samples[name]) {
    const source=fs.readFileSync(path.join(__dirname,'examples',name+'.svg'),'utf8');
    test.equal(source.replace(/\r\n/g,'\n').trim(),designs.svg(art));
  }
}
block(0,0,1,1,white);
test.throws(()=>W.decode(sheet));
console.log('Passed · synthetic masks, holes, orientation sheets, PNG compositing and SVG sources');

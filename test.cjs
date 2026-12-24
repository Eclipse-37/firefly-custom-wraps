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

// Drive the over-budget paths without needing a graphical browser. Both
// encoders must preserve a 1024 px sheet and a clear, unpainted margin.
async function compressionTest() {
  const P=require('./export.js'),{inflateSync}=require('node:zlib');
  const canvas={width:N,height:N,toBlob:callback=>callback({size:P.target+1})};
  const unpack=async result=>{
    test(result.blob.size<=P.target);
    const data=Buffer.from(await result.blob.arrayBuffer());
    test.equal(data.toString('hex',0,8),'89504e470d0a1a0a');
    const chunks={};
    for(let i=8;i<data.length;){
      const size=data.readUInt32BE(i);
      chunks[data.toString('ascii',i+4,i+8)]=data.subarray(i+8,i+8+size);
      i+=size+12;
    }
    test.equal(chunks.IHDR.readUInt32BE(0),N);
    test.equal(chunks.IHDR.readUInt32BE(4),N);
    chunks.rows=inflateSync(chunks.IDAT);
    return chunks;
  };
  const lossless=await P.optimize(canvas,painted,()=>true);
  test(!lossless.reduced);
  const plain=await unpack(lossless);
  test.equal(plain.IHDR[9],6);
  test.equal(plain.rows.length,(N*4+1)*N);
  const noise=new Uint8ClampedArray(N*N*4);
  let seed=132;
  for(let i=0;i<noise.length;i+=4){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    noise.set([seed&255,(seed>>>8)&255,(seed>>>16)&255,255],i);
  }
  noise.set([0,0,0,0],0);
  noise.set(bg,4);
  const smaller=await P.optimize(canvas,noise,()=>true);
  test(smaller.reduced);
  const indexed=await unpack(smaller);
  test.equal(indexed.IHDR[9],3);
  test.equal(indexed.rows.length,(N+1)*N);
  test.equal(indexed.tRNS[indexed.rows[1]],0);
  const start=indexed.rows[2]*3;
  test.deepEqual([...indexed.PLTE.subarray(start,start+3)],bg.slice(0,3));
  test.equal(await P.optimize(canvas,noise,()=>false),undefined);
  console.log('Passed · lossless and indexed PNG, transparency, exact matte, byte limit and stale render');
}
compressionTest().catch(err=>{console.error(err);process.exitCode=1;});

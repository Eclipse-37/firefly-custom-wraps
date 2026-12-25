'use strict';

const test=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const W=require('./core.js');
const designs=require('./designs.js');
const layers=require('./layers.js');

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
test.equal(model.drawing,model.parts);
// Synthetic connected region with a thin enclosed slot and two short bridges.
const fixture=Array.from({length:25},(_,i)=>({...model.parts[1],id:i+1}));
const rim='M400,390 641.5,396.77 710,390 710,630 641.5,627.15 400,630Z';
const slit='M636.5,403.12 628,512 636.5,620.9 625,512Z';
fixture[7]={...fixture[7],count:97425,d:rim+slit};
const drawing=W.drawingParts(fixture);
test.equal(drawing.length,26);
test.deepEqual(drawing.slice(7,10).map(p=>p.id),['08A','08B',9]);
test.match(drawing[7].d,/400,390/);
test.doesNotMatch(drawing[7].d,/710,390/);
test.match(drawing[8].d,/710,390 710,630/);
test.doesNotMatch(drawing[8].d,/400,390/);
test.equal(fixture[7].d,rim+slit);
const work=designs.layered({parts:fixture,drawing},'custom','');
for(const id of ['08A','08B'])for(const kind of ['zone','paint'])
  test.equal(work.split('id="'+kind+'-'+id+'"').length,2);
test(work.includes(rim+slit));
fixture[7].d=rim;
test.equal(W.drawingParts(fixture),fixture);
fixture[7].d=rim+slit.replace('636.5,403.12','636.5,440');
test.equal(W.drawingParts(fixture),fixture);
// The two published drawings have identical, individually closed paths.
const guideFile=name=>fs.readFileSync(path.join(__dirname,'templates','firefly','Firefly-UV-'+name));
const pathsFor=name=>{
  const source=guideFile(name+'.svg').toString();
  test.doesNotMatch(source,/<image|<script|foreignObject|data:/i);
  const paths=[...source.matchAll(/<path id="zone-(\d\d[AB]?)"[^>]* d="(M[^MZ]+Z)"/g)];
  test.deepEqual(paths.map(m=>m[1]),drawing.map(p=>String(p.id).padStart(2,'0')));
  return paths.map(m=>m[2]);
};
test.deepEqual(pathsFor('Outline'),pathsFor('Numbered'));
const pngGuide=guideFile('Outline.png');
test.equal(pngGuide.readUInt32BE(16),1024);
test.equal(pngGuide.readUInt32BE(20),1024);
test.equal(pngGuide[25],6);
console.log('Passed · independent 08A/08B, original mask, fallback, and published UV guides');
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

// Project snapshots share photos but never mutate an older transform or order.
const blank={layers:[],index:-1},demo={mode:'orbit'};
const a={mode:'custom',name:'<script>'},b={mode:'custom'},c={mode:'custom'};
const preview=layers.sample(blank,demo);
const single=layers.add(preview,[a]);
test.deepEqual(single.layers,[{source:a,...layers.home}]);
const batch=layers.add(preview,[a,b]);
test.deepEqual(batch.layers.map(l=>l.source),[a,b]);
test(batch.layers[0].x<batch.layers[1].x);
const extra=layers.add(batch,[c]);
test.deepEqual(extra.layers.slice(0,2),batch.layers);
test.equal(layers.current(extra).source,c);
const edited=layers.change(layers.select(extra,0),{angle:90,mirror:true,x:110});
test.equal(edited.layers[1],extra.layers[1]);
test.equal(extra.layers[0].angle,0);
const moved=layers.move(edited,1);
test.deepEqual(moved.layers.map(l=>l.source),[b,a,c]);
test.equal(layers.current(moved),edited.layers[0]);
const replaced=layers.change(moved,{source:b});
test.deepEqual(layers.current(replaced),{...edited.layers[0],source:b});
test.deepEqual(layers.remove(replaced).layers.map(l=>l.source),[b,c]);
test.deepEqual(layers.remove(single),blank);
test.equal(layers.move(extra,1),extra);
test.equal(layers.move(edited,-1),edited);
test.equal(layers.change(single,layers.home),single);
const backdrop=layers.sample(edited,demo);
test.deepEqual(backdrop.layers.map(l=>l.source),[demo,a,b,c]);
const newBackdrop=layers.sample(backdrop,{mode:'shore'});
test.deepEqual(newBackdrop.layers.slice(1),edited.layers);
const stack=backdrop.layers.map(({source,...position},i)=>({
  ...position,mode:source.mode,name:source.name,image:'data:image/png;base64,AA'+i+'='
}));
const svg=designs.layered(model,'custom',designs.stackArtwork(stack));
test.equal((svg.match(/inkscape:groupmode="layer"/g)||[]).length,7);
test.equal((svg.match(/<image /g)||[]).length,3);
test.match(svg,/id="spark"/);
test.match(svg,/id="layer-02"[^>]+translate\(110 512\) rotate\(90\) scale\(-0.5 0.5\)/);
test(svg.indexOf('AA1=')<svg.indexOf('AA2='));
test.doesNotMatch(svg,/<script/i);
test.throws(()=>designs.stackArtwork([{...stack[1],image:'data:image/svg+xml,<svg/>'}]));
test.throws(()=>designs.stackArtwork([{...stack[1],angle:'"><script>'}]));
console.log('Passed · batches, append, selection, transforms, reorder, replace, remove, samples and layered SVG');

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

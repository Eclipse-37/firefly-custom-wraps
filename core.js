'use strict';

// Decoding happens outside this module. All public inputs are RGBA8 buffers.
const Wrap = (() => {
  const N = 1024;
  const TOTAL = N * N;
  const LIMIT = 1000000;

  function decode(data) {
    if (data.length !== TOTAL * 4) throw Error('需要 1024 × 1024 的原模板。');
    const coverage = new Uint8Array(TOTAL);
    let full = 0, empty = 0;
    for (let p = 0, i = 0; p < TOTAL; p++, i += 4) {
      // Project the near-white pixels onto the measured grey → white ramp.
      // An alpha mask would select the entire sheet, including its background.
      const r = data[i]-236, g = data[i+1]-237, b = data[i+2]-241;
      const f = (19*r + 18*g + 14*b) / 881;
      if (data[i+3] !== 255 || f < -0.05 || f > 1 ||
          Math.max(Math.abs(r-19*f), Math.abs(g-18*f), Math.abs(b-14*f)) > 2)
        throw Error('底色或透明度不符。请选 App 下载的原始灰底 PNG，不要使用截图或已上色的图片。');
      const c = coverage[p] = Math.max(0, Math.round(255*f));
      if (c === 255) full++;
      if (!c) empty++;
      if (c && (p < N || p >= TOTAL-N || p%N === 0 || p%N === N-1))
        throw Error('白色区域接触画布边缘，请检查模板是否裁切。');
    }
    if (full < TOTAL * 0.10 || empty < TOTAL * 0.10)
      throw Error('未识别到足够的灰底和白色区域。');
    const {labels, parts} = regions(coverage);
    outlines(coverage, labels, parts);
    return {data, coverage, parts, full, drawing:drawingParts(parts)};
  }

  // Keep the calibration chart and the paint mask intact. For the matching
  // Firefly sheet, split the joined roof and whole rear surround in the drawing
  // only. Unknown revisions keep their own measured outlines.
  function drawingParts(parts) {
    const p=parts[7];
    if(parts.length!==25||p?.id!==8||p.count!==97425)return parts;
    const rings=Array.from(p.d.matchAll(/M([^Z]+)Z/g),m=>m[1].split(' ').map(xy=>xy.split(',').map(Number)));
    if(rings.length!==2)return parts;
    const [rim,slit]=rings;
    // Follow the outside clockwise and the existing narrow opening back
    // in the opposite direction. Never replace either edge by a centreline.
    function orient(points,clockwise) {
      const area=points.reduce((a,[x,y],i)=>{
        const [u,v]=points[(i+1)%points.length];
        return a+x*v-y*u;
      },0);
      if((area>0)!==clockwise)points.reverse();
    }
    orient(rim,true);
    orient(slit,false);
    function anchor(points,x,y) {
      let index=-1, distance=4;
      for(let i=0;i<points.length;i++){
        const d=Math.hypot(points[i][0]-x,points[i][1]-y);
        if(d<distance){distance=d;index=i;}
      }
      return index;
    }
    const top=anchor(rim,641.5,396.77), bottom=anchor(rim,641.5,627.15);
    const a=anchor(slit,636.5,403.12), b=anchor(slit,636.5,620.9);
    if([top,bottom,a,b].includes(-1)||top===bottom||a===b)return parts;
    const walk=(ring,i,j)=>i<=j?ring.slice(i,j+1):ring.slice(i).concat(ring.slice(0,j+1));
    // Close the two short bridges at the tips of the opening. Keep the
    // upper and lower rear pillars in the same selectable path as the band.
    const piece=(id,name,x,points)=>({id,name,x,y:512,radius:18,d:'M'+points.join(' ')+'Z'});
    return [...parts.slice(0,7),
      piece('08A','车顶',512,[...walk(rim,bottom,top),...walk(slit,a,b)]),
      piece('08B','灵动尾环',659,[...walk(rim,top,bottom),...walk(slit,b,a)]),
      ...parts.slice(8)];
  }

  function regions(mask) {
    const labels = new Uint16Array(TOTAL);
    const queue = new Uint32Array(TOTAL);
    const depth = new Uint16Array(TOTAL);
    const parts = [];
    // Four neighbours keep islands that only touch diagonally separate.
    // The unpainted margin checked above makes every neighbour address valid.
    for (let i=0; i<TOTAL; i++) {
      if (mask[i] < 128 || labels[i]) continue;
      const id = parts.length + 1;
      if (id > 99) throw Error('白区过于零碎，请检查原文件。');
      let count=1, xx=0, yy=0;
      queue[0]=i;
      labels[i]=id;
      for (let k=0; k<count; k++) {
        const p=queue[k];
        xx += p%N; yy += Math.floor(p/N);
        for (const j of [p-1,p+1,p-N,p+N]) {
          if (mask[j] < 128 || labels[j]) continue;
          queue[count++]=j;
          labels[j]=id;
        }
      }
      parts.push({id, count, cx:xx/count, cy:yy/count, d:'', radius:0, repeats:[]});
    }
    // Distance to the nearest edge. Keep the label away from narrow strips.
    for (let i=N; i<TOTAL-N; i++) {
      if (labels[i]) depth[i]=1+Math.min(depth[i-1],depth[i-N],depth[i-N-1],depth[i-N+1]);
    }
    for (let i=TOTAL-N-1; i>=N; i--) {
      if (!labels[i]) continue;
      const r = depth[i] = Math.min(depth[i],1+Math.min(depth[i+1],depth[i+N],depth[i+N-1],depth[i+N+1]));
      const part=parts[labels[i]-1];
      const x=i%N, y=Math.floor(i/N);
      if (r > part.radius || (r===part.radius && Math.hypot(x-part.cx,y-part.cy) < Math.hypot(part.x-part.cx,part.y-part.cy)))
        Object.assign(part,{x,y,radius:r});
    }
    // A single island can span multiple sides. Repeat the ID where there is
    // enough room so an oblique close-up can still be identified.
    for (let y=64;y<N;y+=112) for(let x=84;x<N;x+=112) {
      const i=y*N+x;
      if (depth[i]<14) continue;
      const part=parts[labels[i]-1];
      if (Math.hypot(x-part.x,y-part.y)>98)
        part.repeats.push({id:part.id,x,y,radius:12});
    }
    return {labels, parts};
  }

  // Marching squares. Each crossing belongs to exactly two adjacent cells.
  // Each edge ID encodes the row-major start pixel and its axis (0 right, 1 down).
  function outlines(mask, labels, parts) {
    const graph=new Map();
    function join(a,b) {
      for (const [u,v] of [[a,b],[b,a]]) {
        if (!graph.has(u)) graph.set(u,[]);
        graph.get(u).push(v);
      }
    }
    for (let y=0; y<N-1; y++) {
      for (let x=0; x<N-1; x++) {
        const p=y*N+x;
        const a=mask[p]>=128, b=mask[p+1]>=128, c=mask[p+N+1]>=128, d=mask[p+N]>=128;
        if (a===b && b===c && c===d) continue;
        const top=2*p, right=top+3, bottom=top+2*N, left=top+1;
        const edges=[];
        if (a!==b) edges.push(top);
        if (b!==c) edges.push(right);
        if (c!==d) edges.push(bottom);
        if (d!==a) edges.push(left);
        if (edges.length===2) join(edges[0],edges[1]);
        else if (a) {join(top,left); join(bottom,right);}
        else {join(top,right); join(bottom,left);}
      }
      if (graph.size>100000) throw Error('轮廓过于复杂，请检查原文件。');
    }
    for (const start of graph.keys()) {
      let e=start;
      const points=[];
      do {
        const p=e>>1, down=e&1, q=p+(down?N:1);
        const f=(127.5-mask[p])/(mask[q]-mask[p]);
        points.push([p%N+0.5+(down?0:f), Math.floor(p/N)+0.5+(down?f:0)]);
        const [a,b]=graph.get(e);
        graph.delete(e);
        // The previous edge has already been removed. At the last vertex the
        // start edge is the only valid continuation, even though also removed.
        e=graph.has(a)?a:graph.has(b)?b:start;
      } while (e!==start);
      const p=start>>1, q=p+((start&1)?N:1);
      const part=parts[(labels[p]||labels[q])-1];
      part.d+=simplify(points);
    }
  }

  // Keep the polygon editable, with a maximum 0.28 px simplification tolerance.
  function simplify(points) {
    points.push(points[0]);
    const end=points.length-1, keep=new Uint8Array(end+1);
    keep[0]=1;
    const stack=[[0,end]];
    while (stack.length) {
      const [a,b]=stack.pop(), [x,y]=points[a];
      const u=points[b][0]-x, v=points[b][1]-y, len=u*u+v*v;
      let limit=0.28*0.28, split=-1;
      for (let i=a+1; i<b; i++) {
        const dx=points[i][0]-x, dy=points[i][1]-y;
        const t=len?Math.max(0,Math.min(1,(dx*u+dy*v)/len)):0;
        const err=(dx-u*t)**2+(dy-v*t)**2;
        if (err>limit) {limit=err; split=i;}
      }
      if (split>=0) {keep[split]=1; stack.push([a,split],[split,b]);}
    }
    return 'M'+points.filter((_,i)=>keep[i]).map(([x,y])=>`${+x.toFixed(2)},${+y.toFixed(2)}`).join(' ')+'Z';
  }

  // Preserve the supplied raster, including its original matte outside the
  // white mask. Vector path approximation never enters the PNG export path.
  function composite(sheet, artwork, clear=false) {
    if (artwork.length!==TOTAL*4) throw Error('图案尺寸不符。');
    const out=new Uint8ClampedArray(TOTAL*4);
    for (let p=0,i=0; p<TOTAL; p++,i+=4) {
      const coverage=sheet.coverage[p]/255;
      const alpha=artwork[i+3]/255;
      if (clear) {
        out[i+3]=Math.round(255*alpha*coverage);
        if (out[i+3]) for(let c=0;c<3;c++) out[i+c]=artwork[i+c];
      } else {
        for(let c=0;c<3;c++) out[i+c]=sheet.data[i+c]+(artwork[i+c]-255)*coverage*alpha;
        out[i+3]=255;
      }
    }
    return out;
  }
  return {N, LIMIT, decode, composite, drawingParts};
})();
if (typeof module !== 'undefined') module.exports=Wrap;

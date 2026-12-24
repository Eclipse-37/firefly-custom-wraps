'use strict';

// Optimize the finished sheet, never the user's working image. A byte target
// avoids ambiguous MB / MiB limits in the two versions of the App help.
const WrapPNG = (() => {
  const target = 950000;
  const crcTable = Uint32Array.from({length:256},(_,c)=>{
    for(let i=0;i<8;i++) c=c&1 ? 0xedb88320^(c>>>1) : c>>>1;
    return c;
  });
  function chunk(name,data=new Uint8Array()) {
    const bytes=new Uint8Array(data.length+12);
    const view=new DataView(bytes.buffer);
    view.setUint32(0,data.length);
    bytes.set(new TextEncoder().encode(name),4);
    bytes.set(data,8);
    let crc=0xffffffff;
    for(let i=4;i<bytes.length-4;i++) crc=(crc>>>8)^crcTable[(crc^bytes[i])&255];
    view.setUint32(bytes.length-4,crc^0xffffffff);
    return bytes;
  }

  async function png(rows,width,height,palette) {
    const header=new Uint8Array(13);
    const dims=new DataView(header.buffer);
    dims.setUint32(0,width);
    dims.setUint32(4,height);
    header[8]=8;
    header[9]=palette?3:6;
    const chunks=[new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',header)];
    if(palette){
      chunks.push(chunk('PLTE',Uint8Array.from(palette.flatMap(p=>p.slice(0,3)))));
      if(palette.some(p=>p[3]!==255))
        chunks.push(chunk('tRNS',Uint8Array.from(palette,p=>p[3])));
    }
    const stream=new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'));
    const data=new Uint8Array(await new Response(stream).arrayBuffer());
    return new Blob([...chunks,chunk('IDAT',data),chunk('IEND')],{type:'image/png'});
  }

  function filtered(data,w,h) {
    const rows=new Uint8Array(data.length+h);
    // PNG Sub, except for lines which are cheaper to copy from the row above.
    for(let y=0,i=0,k=0;y<h;y++) {
      let dx=0,dy=0;
      for(let j=0;j<w*4;j+=16) {
        dx+=Math.abs(data[i+j]-(j?data[i+j-4]:0));
        dy+=Math.abs(data[i+j]-(y?data[i+j-w*4]:0));
      }
      const up=dy<dx;
      rows[k++]=up?2:1;
      for(let j=0;j<w*4;j++,i++)
        rows[k++]=data[i]-(up?(y?data[i-w*4]:0):(j<4?0:data[i-4]));
    }
    return rows;
  }

  // Median cut of occupied RGB555 + alpha bins. Keep the original matte,
  // unpainted white and fully transparent pixels outside the color reduction.
  function histogram(data) {
    const bins=new Map();
    const ids=new Uint32Array(data.length/4);
    const colors=[];
    for(let p=0,i=0;p<ids.length;p++,i+=4) {
      const r=data[i],g=data[i+1],b=data[i+2],a=data[i+3];
      if(!a){ids[p]=0;continue;}
      if(a===255 && r===236 && g===237 && b===241){ids[p]=1;continue;}
      if(a===255 && r===255 && g===255 && b===255){ids[p]=2;continue;}
      const key=((r>>3)<<14)|((g>>3)<<9)|((b>>3)<<4)|(a>>4);
      let color=bins.get(key);
      if(!color) {
        color=[0,0,0,0,0,colors.length+3];
        bins.set(key,color);
        colors.push(color);
      }
      color[0]+=r;color[1]+=g;color[2]+=b;color[3]+=a;color[4]++;
      ids[p]=color[5];
    }
    for(const c of colors) for(let i=0;i<4;i++)c[i]/=c[4];
    return {ids,colors,transparent:ids.includes(0)};
  }

  function box(list) {
    const lo=[255,255,255,255], hi=[0,0,0,0];
    let count=0;
    for(const c of list) {
      count+=c[4];
      for(let i=0;i<4;i++) {
        if(c[i]<lo[i])lo[i]=c[i];
        if(c[i]>hi[i])hi[i]=c[i];
      }
    }
    const spans=hi.map((v,i)=>(v-lo[i])*[.88,1,.78,1.1][i]);
    const axis=spans.indexOf(Math.max(...spans));
    return {list,count,axis,score:list.length>1?spans[axis]*Math.sqrt(count):0};
  }

  function indexed({ids,colors,transparent},w,h,limit) {
    const palette=[[0,0,0,transparent?0:255],[236,237,241,255],[255,255,255,255]];
    const groups=colors.length?[box(colors)]:[];
    while(groups.length<limit-palette.length) {
      let pick=0;
      for(let j=1;j<groups.length;j++) if(groups[j].score>groups[pick].score)pick=j;
      if(!groups[pick]?.score) break;
      const {list,count,axis}=groups[pick];
      list.sort((a,b)=>a[axis]-b[axis]);
      let middle=0,acc=0;
      while(middle<list.length-1 && acc<count/2)acc+=list[middle++][4];
      groups[pick]=box(list.slice(0,middle));
      groups.push(box(list.slice(middle)));
    }
    const lookup=new Uint8Array(colors.length+3);
    lookup.set([0,1,2]);
    for(const {list,count} of groups) {
      const val=[0,0,0,0];
      for(const c of list) {
        for(let i=0;i<4;i++)val[i]+=c[i]*c[4];
        lookup[c[5]]=palette.length;
      }
      palette.push(val.map(v=>Math.round(v/count)));
    }
    const rows=new Uint8Array((w+1)*h);
    for(let y=0,j=0;y<h;y++)for(let x=1;x<=w;x++)rows[y*(w+1)+x]=lookup[ids[j++]];
    return {rows,palette};
  }

  const native=canvas=>new Promise((resolve,reject)=>canvas.toBlob(blob=>
    blob?resolve(blob):reject(Error('PNG 编码失败。请重新导出。')),'image/png'));

  async function optimize(canvas,data,current) {
    const {width:w,height:h}=canvas;
    const original=await native(canvas);
    if(!current())return;
    if(original.size<=target)return {blob:original,reduced:false};
    if(typeof CompressionStream!=='undefined'){
      const lossless=await png(filtered(data,w,h),w,h);
      if(!current())return;
      if(lossless.size<=target)return {blob:lossless,reduced:false};
    }
    const hist=histogram(data);
    for(const n of [256,128,64,32,16]) {
      if(!current())return;
      const {rows,palette}=indexed(hist,w,h,n);
      let blob;
      if(typeof CompressionStream!=='undefined') {
        blob=await png(rows,w,h,palette);
      } else {
        const copy=document.createElement('canvas');
        copy.width=w;copy.height=h;
        const ctx=copy.getContext('2d');
        const img=ctx.createImageData(w,h);
        for(let y=0,k=0;y<h;y++)for(let x=1;x<=w;x++,k+=4)
          img.data.set(palette[rows[y*(w+1)+x]],k);
        ctx.putImageData(img,0,0);
        blob=await native(copy);
      }
      if(blob.size<=target)return {blob,reduced:true};
    }
    throw Error('未能压缩至 950 KB，请尝试减少图案细节或改用新版浏览器。');
  }
  return {optimize,target};
})();
if(typeof module!=='undefined')module.exports=WrapPNG;

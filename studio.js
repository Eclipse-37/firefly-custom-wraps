'use strict';

(async()=>{
  const $=id=>document.getElementById(id);
  const N=Wrap.N;
  const canvas=$('preview'),stage=canvas.getContext('2d');
  const modes=Object.keys(Designs.samples);
  const def=()=>({mode:modes[demo],x:N/2,y:N/2,angle:0,zoom:1,mirror:false});
  const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
  const kb=n=>(Math.ceil(n/100)/10).toLocaleString('zh-CN',{maximumFractionDigits:1})+' KB';
  const mime='image/svg+xml';
  const photos=new Map(),history=[],future=[];
  const pointers=new Map();
  let demo=0,sheet,settings=def(),chart=null,gesture,rangeStart;
  let loading=0,version=0,delay,frame,notice,customName='',stored=false;
  const active=()=>chart||settings.mode;
  const equal=(a,b)=>Object.keys(a).every(k=>a[k]===b[k]);
  function tell(text) {
    clearTimeout(notice);
    $('notice').textContent=text;
    $('notice').hidden=false;
    notice=setTimeout(()=>$('notice').hidden=true,4900);
  }
  function message(text,bad=false) {
    $('status').textContent=text;
    $('status').classList.toggle('bad',bad);
  }
  for(const [btn,id] of [['where','guide'],['help','guide'],['manage','storage'],['advanced','options']])
    $(btn).onclick=()=>$(id).showModal();
  for(const btn of document.querySelectorAll('.exit'))btn.onclick=()=>btn.closest('dialog').close();
  for(const dlg of document.querySelectorAll('dialog'))dlg.onclick=e=>{
    if(e.target!==dlg)return;
    const r=dlg.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close();
  };
  function slide(step) {
    demo=(demo+step+modes.length)%modes.length;
    const key=modes[demo],name=Designs.samples[key].title;
    document.querySelector('.hero').dataset.theme=key;
    $('demoName').textContent=name;
    $('illustration').setAttribute('aria-label',name+'拉花示意');
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      $('illustration').animate([{opacity:.62,transform:'translateX('+step*8+'px)'},{opacity:1,transform:'none'}],{duration:260});
  }
  $('back').onclick=()=>slide(-1);
  $('forward').onclick=()=>slide(1);

  // Keep just one validated original. A failed replacement never clears the previous template.
  function cache(method,value) {
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('firefly-wraps',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('local');
      req.onblocked=req.onerror=()=>reject(Error('本机存储不可用'));
      req.onsuccess=()=>{
        const db=req.result;
        try {
          const tx=db.transaction('local',method==='get'?'readonly':'readwrite');
          const store=tx.objectStore('local');
          const op=method==='put'?store.put(value,'template'):store[method]('template');
          tx.oncomplete=()=>resolve(op.result);
          tx.onabort=tx.onerror=()=>reject(tx.error);
        } catch(err) {reject(err);}
        finally{db.close();}
      };
    });
  }

  function workCanvas(w=N,h=N) {
    const c=document.createElement('canvas');
    c.width=w;c.height=h;
    return c;
  }
  // SVG inputs stay in an image decoding context. Never insert their markup
  // into the page or copy their external references into exported SVG.
  async function imageOf(blob) {
    const url=URL.createObjectURL(blob);
    try{
      const img=new Image();
      img.src=url;
      await img.decode();
      if(!img.naturalWidth||!img.naturalHeight)throw Error();
      return img;
    }catch{throw Error('无法读取图片，请检查文件格式或尝试较小的副本。');}
    finally{URL.revokeObjectURL(url);}
  }
  async function readTemplate(file) {
    const signature=new Uint8Array(await file.slice(0,8).arrayBuffer());
    if(signature.join(',')!=='137,80,78,71,13,10,26,10') throw Error('请选择萤火虫 App 导出的原始 PNG 模板。');
    const img=await imageOf(file);
    if(img.naturalWidth!==N||img.naturalHeight!==N)
      throw Error('车模模板需要 1024 × 1024 的原始 PNG。自己的图案可以在下一步自由导入。');
    const ctx=workCanvas().getContext('2d');
    ctx.drawImage(img,0,0);
    const model=Wrap.decode(ctx.getImageData(0,0,N,N).data);
    const mask=workCanvas(),mc=mask.getContext('2d');
    const pixels=mc.createImageData(N,N);
    for(let j=0;j<model.coverage.length;j++)pixels.data[4*j+3]=model.coverage[j];
    mc.putImageData(pixels,0,0);
    return {...model,mask};
  }
  const vectorImage=body=>imageOf(new Blob([Designs.svg(body)],{type:mime}));
  function display() {
    $('restore').hidden=true;
    $('start').hidden=!!sheet;
    $('editor').hidden=!sheet;
    if(!sheet)return;
    $('local').textContent=stored?'本机模板':'临时模板';
    $('detail').textContent='1024 × 1024 px · '+sheet.parts.length+' 个相连白区。'+
      (stored?'已记住此模板。':'本次无法记住模板，下次打开请重新导入。');
    update();
  }
  async function loadTemplate(file,restore=false) {
    const ticket=++loading;
    try {
      const model=await readTemplate(file);
      const zones=await vectorImage(Designs.makeArt('zones',model));
      if(ticket!==loading)return;
      stored=restore;
      if(!restore) {
        try{await cache('put',file.slice(0,file.size,'image/png'));stored=true;}
        catch{tell('浏览器未允许保存模板。本次可以编辑，重新打开时需再次选择。');}
      }
      if(ticket!==loading)return;
      if(!sheet)settings=def();
      sheet=model;
      photos.set('zones',zones);
      chart=null;
      finishGesture();
      display();
    }catch(err) {
      if(ticket!==loading)return;
      tell(restore?'未能恢复缓存的模板，请重新导入。':err.message);
      display();
    }
  }
  $('forget').onclick=async()=>{
    $('storage').close();
    if(!confirm('忘记本机模板并离开编辑器？未下载的图案也会清除。'))return;
    loading++;
    try{await cache('delete');}
    catch{if(stored){tell('无法清除本机模板，请在浏览器中清除此站点的数据。');return;}}
    invalidate();
    finishGesture();
    sheet=null;stored=false;chart=null;
    photos.delete('custom');photos.delete('zones');
    $('clear').checked=false;
    $('thumb').removeAttribute('src');
    $('filename').textContent=customName='';
    history.length=future.length=0;
    stage.clearRect(0,0,N,N);
    display();
  };
  $('change').onclick=()=>{$('storage').close();$('template').click();};
  $('open').onclick=()=>$('template').click();
  $('custom').onclick=$('replace').onclick=()=>$('art').click();

  async function loadArt(file) {
    const ticket=++loading;
    try {
      if(!/\.(png|jpe?g|webp|svg)$/i.test(file.name)&&!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type))
        throw Error('请使用 PNG、JPG、JPEG、WebP 或 SVG 图案。');
      const img=await imageOf(/\.svg$/i.test(file.name)?file.slice(0,file.size,mime):file);
      if(ticket!==loading||!sheet)return;
      finishGesture();
      photos.set('custom',img);
      const ratio=Math.min(1,160/Math.max(img.naturalWidth,img.naturalHeight));
      const thumb=workCanvas(Math.max(1,Math.round(ratio*img.naturalWidth)),Math.max(1,Math.round(ratio*img.naturalHeight)));
      thumb.getContext('2d').drawImage(img,0,0,thumb.width,thumb.height);
      $('thumb').src=thumb.toDataURL();
      customName=file.name;
      $('filename').textContent=file.name;
      $('mine').title=file.name+' · '+img.naturalWidth+' × '+img.naturalHeight+' px';
      chart=null;
      // Discard stale history referring to the previous file, so a big photo
      // can be released immediately. The browser never persists user artwork.
      history.length=future.length=0;
      settings={...def(),mode:'custom'};
      update();
    }catch(err){if(ticket===loading)tell(err.message);}
  }
  for(const [id,load] of [['template',loadTemplate],['art',loadArt]])$(id).onchange=e=>{
    const file=e.target.files[0];e.target.value='';
    if(file)load(file);
  };
  window.addEventListener('dragover',e=>{
    if(!e.dataTransfer.types.includes('Files'))return;
    e.preventDefault();document.body.classList.add('drag');
  });
  window.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('drag');});
  window.addEventListener('drop',e=>{
    e.preventDefault();document.body.classList.remove('drag');
    const file=e.dataTransfer.files[0];
    if(file&&!document.querySelector('dialog[open]'))(sheet?loadArt:loadTemplate)(file);
  });

  function shape(s=settings) {
    const img=photos.get(s.mode);
    const ratio=N/Math.max(img.naturalWidth,img.naturalHeight)*s.zoom;
    const w=img.naturalWidth*ratio,h=img.naturalHeight*ratio;
    const a=s.angle*Math.PI/180;
    return {img,w,h,a};
  }
  const artwork=workCanvas();
  const art=artwork.getContext('2d',{willReadFrequently:true});
  function paint() {
    if(chart) {
      art.clearRect(0,0,N,N);
      art.drawImage(photos.get(chart),0,0,N,N);
      return;
    }
    const {w,h,a,img}=shape();
    art.clearRect(0,0,N,N);
    art.save();
    art.translate(settings.x,settings.y);
    art.rotate(a);
    if(settings.mirror)art.scale(-1,1);
    art.imageSmoothingQuality=pointers.size||rangeStart?'medium':'high';
    art.drawImage(img,-w/2,-h/2,w,h);
    art.restore();
  }
  function showPreview(){
    frame=0;
    if(!sheet)return;
    paint();
    art.globalCompositeOperation='destination-in';
    art.drawImage(sheet.mask,0,0);
    art.globalCompositeOperation='source-over';
    if($('clear').checked)stage.clearRect(0,0,N,N);
    else stage.putImageData(new ImageData(sheet.data,N),0,0);
    stage.drawImage(artwork,0,0);
  }
  function invalidate() {
    version++;
    clearTimeout(delay);
    cancelAnimationFrame(frame);frame=0;
    for(const id of ['png','svg']){
      const link=$(id);
      if(link.hasAttribute('href'))URL.revokeObjectURL(link.href);
      link.removeAttribute('href');
      link.removeAttribute('download');
      link.setAttribute('aria-disabled','true');
    }
  }
  function provide(id,blob) {
    const link=$(id);
    link.href=URL.createObjectURL(blob);
    link.download='wrap-'+active()+($('clear').checked?'-alpha':'')+'.'+id;
    link.setAttribute('aria-disabled','false');
  }
  function layeredArtwork() {
    if(chart)return Designs.makeArt(chart,sheet);
    if(settings.mode==='custom')return Designs.makeArt('custom',sheet,artwork.toDataURL('image/png'));
    const {x,y,zoom,angle,mirror,mode}=settings;
    const transform=['translate('+x+' '+y+')','rotate('+angle+')',
      'scale('+(mirror?-zoom:zoom)+' '+zoom+')','translate(-512 -512)'].join(' ');
    return '<g transform="'+transform+'">'+Designs.makeArt(mode,sheet)+'</g>';
  }
  async function encode(rev){
    if(!sheet||rev!==version)return;
    cancelAnimationFrame(frame);frame=0;
    try {
      paint();
      const rgba=art.getImageData(0,0,N,N).data,clear=$('clear').checked;
      let visible=false;
      for(let j=0;j<N*N;j++)if(sheet.coverage[j] && rgba[4*j+3]){visible=true;break;}
      const data=Wrap.composite(sheet,rgba,clear);
      stage.putImageData(new ImageData(data,N),0,0);
      if(!visible) {
        $('measure').textContent='图案未覆盖白区';
        message('移回图案或选择「完整」重新居中。',true);
        return;
      }
      const svg=Designs.layered(sheet,active(),layeredArtwork(),clear);
      provide('svg',new Blob([svg],{type:mime}));
      const out=await WrapPNG.optimize(canvas,data,()=>version===rev);
      if(rev!==version)return;
      if(!out||out.blob.size>WrapPNG.target)throw Error('车机 PNG 超出 950 KB，请重新调整。');
      if(out.reduced) {
        // Show exactly what the optimized PNG looks like before download.
        const result=await imageOf(out.blob);
        if(rev!==version)return;
        stage.clearRect(0,0,N,N);
        stage.drawImage(result,0,0);
      }
      provide('png',out.blob);
      $('measure').textContent='PNG · '+kb(out.blob.size);
      message(out.reduced?'已自动精简色彩以控制大小，SVG 工作稿保留原有色彩。':
        clear?'透明背景为试验选项，请在车机确认效果。':'下载后请在萤火虫 App 上传原文件。');
    }catch(err){
      if(rev!==version)return;
      $('measure').textContent='导出失败';
      message(err.message||'无法生成文件，请重试。',true);
    }
  }

  function controls() {
    const s=settings;
    $('undo').disabled=!!chart||!history.length;
    $('redo').disabled=!!chart||!future.length;
    $('reset').disabled=!!chart||equal(s,{...def(),mode:s.mode});
    $('flip').setAttribute('aria-pressed',String(s.mirror));
    $('percent').textContent=Math.round(s.zoom*100)+'%';
    $('degrees').textContent=s.angle+'°';
    $('scale').max=Math.ceil(Math.log2(zoomMax())*100);
    $('scale').value=Math.round(100*Math.log2(s.zoom));
    $('scale').setAttribute('aria-valuetext',$('percent').textContent);
    $('angle').value=s.angle;
    $('angle').setAttribute('aria-valuetext',$('degrees').textContent);
    for(const range of [$('scale'),$('angle')]){
      const progress=(range.valueAsNumber-Number(range.min))/(Number(range.max)-Number(range.min));
      range.style.setProperty('--progress',(progress*100)+'%');
    }
    $('customRow').hidden=!customName;
    $('custom').hidden=!!customName;
    $('mine').setAttribute('aria-pressed',String(active()==='custom'));
    for(const b of document.querySelectorAll('button[data-mode]'))
      b.setAttribute('aria-pressed',String(b.dataset.mode===active()));
    $('tune').hidden=!!chart;
    $('calibration').hidden=!chart;
    $('chartName').textContent=chart?Designs.headings[chart]:'';
    $('chartHelp').textContent=chart==='zones'?'观察编号、白箭头和黄点，确认区域与方向。':'记录接缝两侧的格号，核对错位与拉伸。';
    canvas.classList.toggle('locked',!!chart);
    $('frame').classList.toggle('alpha',$('clear').checked);
    $('hint').textContent=chart?'校准图保持原始坐标':'拖动图案，滚轮或双指缩放';
  }
  function update(){
    if(!sheet)return;
    invalidate();
    controls();
    $('measure').textContent='正在生成…';
    message('');
    frame=requestAnimationFrame(showPreview);
    const rev=version;
    if(!pointers.size&&!rangeStart)delay=setTimeout(()=>encode(rev),140);
  }
  function remember(start) {
    if(!start||equal(start,settings))return;
    history.push(start);
    if(history.length>72)history.shift();
    future.length=0;
  }
  function edit(change) {
    const previous=settings;
    settings={...settings,...change};
    remember(previous);update();
  }
  function travel(source,target) {
    if(!source.length||chart||pointers.size||rangeStart)return;
    target.push(settings);settings=source.pop();update();
  }
  $('undo').onclick=()=>travel(history,future);
  $('redo').onclick=()=>travel(future,history);
  $('reset').onclick=()=>edit({...def(),mode:settings.mode});
  function choose(id) {
    finishGesture();
    if(id==='zones'||id==='grid'){
      $('options').close();chart=id;
    }else{
      chart=null;
      if(settings.mode!==id){edit({...def(),mode:id});return;}
    }
    update();
  }
  for(const b of document.querySelectorAll('button[data-mode]'))b.onclick=()=>choose(b.dataset.mode);
  $('mine').onclick=$('exitChart').onclick=e=>choose(e.currentTarget.id==='mine'?'custom':settings.mode);
  $('clear').onchange=update;

  function size(fill) {
    const {a,w,h}=shape({...settings,zoom:1});
    const f=Math.abs(Math.cos(a))+Math.abs(Math.sin(a));
    return fill?N*f/Math.min(w,h):N/Math.max(w*Math.abs(Math.cos(a))+h*Math.abs(Math.sin(a)),
      h*Math.abs(Math.cos(a))+w*Math.abs(Math.sin(a)));
  }
  const zoomMax=()=>Math.max(16,size(true));
  const zoomLimit=z=>clamp(z,Math.pow(2,-2.5),zoomMax());
  $('fit').onclick=()=>edit({x:N/2,y:N/2,zoom:size(false)});
  $('fill').onclick=()=>edit({x:N/2,y:N/2,zoom:size(true)});
  $('flip').onclick=()=>edit({mirror:!settings.mirror,angle:-settings.angle});
  $('rotate').onclick=()=>{
    const a=settings.angle+90;
    edit({angle:a>180?a-360:a});
  };
  for(const key of ['scale','angle']){
    $(key).oninput=e=>{
      rangeStart??=settings;
      const n=+e.target.value;
      settings=key==='scale'?{...settings,zoom:2**(n/100)}:{...settings,angle:n};
      update();
    };
    $(key).onchange=$(key).onblur=()=>{
      if(!rangeStart)return;
      remember(rangeStart);rangeStart=null;update();
    };
  }

  const point=e=>{
    const rect=canvas.getBoundingClientRect();
    return {x:(e.clientX-rect.x)*N/rect.width,y:(e.clientY-rect.y)*N/rect.height};
  };
  function grip() {
    const [p,q=p]=pointers.values();
    return {x:(p.x+q.x)/2,y:(p.y+q.y)/2,d:Math.max(1,Math.hypot(q.x-p.x,q.y-p.y))};
  }
  // Keep the point under the cursor / pinch centre fixed while zooming.
  function anchored(from,to,start,z) {
    const zoom=zoomLimit(z);
    const center=(p,a,b)=>clamp(b+(p-a)*zoom/start.zoom,-N*zoom,N*(1+zoom));
    return {...start,zoom,x:center(start.x,from.x,to.x),y:center(start.y,from.y,to.y)};
  }
  function finishGesture() {
    if(gesture)remember(gesture.initial);
    gesture=null;pointers.clear();
    if(rangeStart)remember(rangeStart);
    rangeStart=null;
  }
  canvas.onpointerdown=e=>{
    if(chart||e.button!==0||pointers.size===2)return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,point(e));
    gesture={initial:gesture?.initial||settings,start:settings,grip:grip()};
  };
  canvas.onpointermove=e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,point(e));
    const cur=grip(),{start,grip:prev}=gesture;
    settings=anchored(prev,cur,start,start.zoom*cur.d/prev.d);
    update();
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(!pointers.delete(e.pointerId))return;
    if(pointers.size) {gesture.start=settings;gesture.grip=grip();}
    else {finishGesture();update();}
  };
  let lastWheel=0;
  canvas.addEventListener('wheel',e=>{
    if(chart||pointers.size)return;
    e.preventDefault();
    const p=point(e),old=settings;
    const delta=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?480:1);
    settings=anchored(p,p,old,old.zoom*Math.exp(-delta*.0016));
    const t=performance.now();
    if(t-lastWheel>260||!history.length||future.length)remember(old);
    lastWheel=t;
    update();
  },{passive:false});
  document.addEventListener('keydown',e=>{
    if(!sheet||chart||document.querySelector('dialog[open]')||e.target.tagName==='INPUT'||pointers.size)return;
    const cmd=e.ctrlKey||e.metaKey;
    if(cmd&&['z','y'].includes(e.key.toLowerCase())){
      e.preventDefault();
      if(e.shiftKey||e.key.toLowerCase()==='y')travel(future,history);
      else travel(history,future);
      return;
    }
    if(e.target!==canvas)return;
    const d=e.shiftKey?10:1;
    const dir={ArrowUp:[0,-d],ArrowDown:[0,d],ArrowRight:[d,0],ArrowLeft:[-d,0]}[e.key];
    if(dir){e.preventDefault();edit({x:settings.x+dir[0],y:settings.y+dir[1]});}
  });

  try{
    const saved=cache('get').catch(()=>null);
    await Promise.all([...modes,'grid'].map(async id=>{
      photos.set(id,await vectorImage(Designs.makeArt(id)));
    }));
    const last=await saved;
    if(last)await loadTemplate(last,true);
    else display();
  }catch(err){
    $('restore').textContent='图案未能载入。请重新加载网页或检查离线文件是否完整。';
    console.error(err);
  }
})();

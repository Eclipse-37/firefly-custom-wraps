'use strict';

(async()=>{
  const $=id=>document.getElementById(id);
  const N=Wrap.N;
  const canvas=$('preview'),stage=canvas.getContext('2d');
  const modes=Object.keys(Designs.samples);
  const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
  const kb=n=>(Math.ceil(n/100)/10).toLocaleString('zh-CN',{maximumFractionDigits:1})+' KB';
  const mime='image/svg+xml';
  const photos=new Map(),history=[],future=[];
  const pointers=new Map();
  let demo=0,sheet,project={layers:[],index:-1},chart=null,gesture,rangeStart;
  let loading=0,version=0,delay,frame,notice,stored=false;
  let pending=Promise.resolve(),imports=0,openSamples=false,hideSelection,lastWheel=0;
  const current=()=>Layers.current(project);
  const active=()=>chart||(Layers.hasPhotos(project)?'custom':current()?.source.mode);
  const sample=mode=>({mode,img:photos.get(mode),name:Designs.headings[mode],thumb:'examples/'+mode+'.svg'});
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
      if(!sheet)project=Layers.sample(project,sample(modes[demo]));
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
    project={layers:[],index:-1};openSamples=false;
    photos.delete('zones');
    $('clear').checked=false;
    $('stack').replaceChildren();
    history.length=future.length=0;
    stage.clearRect(0,0,N,N);
    display();
  };
  $('change').onclick=()=>{$('storage').close();$('template').click();};
  $('open').onclick=()=>$('template').click();
  $('custom').onclick=()=>$('art').click();
  $('replace').onclick=()=>$('replacement').click();
  $('showSamples').onclick=()=>{openSamples=!openSamples;controls();};

  function raster(img,limit) {
    const ratio=Math.min(1,limit/Math.max(img.naturalWidth,img.naturalHeight));
    const c=workCanvas(Math.max(1,Math.round(ratio*img.naturalWidth)),Math.max(1,Math.round(ratio*img.naturalHeight)));
    const ctx=c.getContext('2d');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(img,0,0,c.width,c.height);
    return c.toDataURL('image/png');
  }
  async function readArt(file) {
    if(!/\.(png|jpe?g|webp|svg)$/i.test(file.name)&&!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type))
      throw Error('请使用 PNG、JPG、JPEG、WebP 或 SVG 图案。');
    const img=await imageOf(/\.svg$/i.test(file.name)?file.slice(0,file.size,mime):file);
    return {mode:'custom',img,name:file.name,thumb:raster(img,128)};
  }
  // Decode sequentially in file order, even when two drops arrive rapidly.
  // A batch is a single undo step. Never let a late result replace another layer.
  function loadArt(files,replace) {
    const target=sheet;
    imports++;
    invalidate();
    $('importHint').textContent='读取中…';
    $('measure').textContent='正在读取图片…';
    message('');
    pending=pending.then(async()=>{
      const sources=[];
      let issue='';
      for(const file of files){
        if(!target||target!==sheet)return;
        try{sources.push(await readArt(file));}
        catch(err){issue=err.message;}
      }
      if(target!==sheet)return;
      if(!sources.length){tell(issue);return;}
      finishGesture();
      const index=project.layers.findIndex(l=>l.source===replace);
      if(replace&&index<0){tell('待替换的图层已移除。');return;}
      chart=null;openSamples=false;
      commit(replace?Layers.change(Layers.select(project,index),{source:sources[0]}):Layers.add(project,sources));
      if(issue)tell('已添加 '+sources.length+' 张，另有 '+(files.length-sources.length)+' 张无法读取。');
    }).catch(err=>tell(err.message)).finally(()=>{
      if(!--imports){$('importHint').textContent='可多选';update();}
    });
  }
  for(const id of ['template','art','replacement'])$(id).onchange=e=>{
    const files=[...e.target.files];e.target.value='';
    if(!files.length)return;
    if(id==='template')loadTemplate(files[0]);
    else loadArt(files,id==='replacement'?current()?.source:null);
  };
  window.addEventListener('dragover',e=>{
    if(!e.dataTransfer.types.includes('Files'))return;
    e.preventDefault();document.body.classList.add('drag');
  });
  window.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('drag');});
  window.addEventListener('drop',e=>{
    e.preventDefault();document.body.classList.remove('drag');
    const files=[...e.dataTransfer.files];
    if(!files.length||document.querySelector('dialog[open]'))return;
    if(sheet)loadArt(files);
    else loadTemplate(files[0]);
  });

  function shape(s) {
    const img=s.source.img;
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
    art.clearRect(0,0,N,N);
    art.imageSmoothingQuality=pointers.size||rangeStart?'medium':'high';
    for(const layer of project.layers) {
      const {w,h,a,img}=shape(layer);
      art.save();
      art.translate(layer.x,layer.y);
      art.rotate(a);
      if(layer.mirror)art.scale(-1,1);
      art.drawImage(img,-w/2,-h/2,w,h);
      art.restore();
    }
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
    return Designs.stackArtwork(project.layers.map(({source,...position})=>{
      // Cache just the portable working copy. PNG rendering always uses the
      // decoded original; arbitrary SVG text and filenames never enter markup.
      if(source.mode==='custom')source.png??=raster(source.img,2048);
      return {...position,mode:source.mode,image:source.png};
    }));
  }
  async function encode(rev){
    if(!sheet||rev!==version)return;
    cancelAnimationFrame(frame);frame=0;
    try {
      if(!chart&&!current()){
        showPreview();
        $('measure').textContent='等待添加图片';
        message('添加图片或选择示例后即可下载。');
        return;
      }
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
      try{
        const svg=Designs.layered(sheet,active(),layeredArtwork(),clear);
        provide('svg',new Blob([svg],{type:mime}));
      }catch{
        message('已生成 PNG，分层 SVG 生成失败，请尝试较小的图片。',true);
      }
    }catch(err){
      if(rev!==version)return;
      $('measure').textContent='导出失败';
      message(err.message||'无法生成文件，请重试。',true);
    }
  }

  function layerControls() {
    const {layers,index}=project,s=current(),custom=Layers.hasPhotos(project);
    $('panelTitle').textContent=chart?'车身校准':custom?'图层 · '+layers.length:'选择图案';
    $('custom').parentElement.hidden=!!chart;
    $('showSamples').hidden=!custom;
    $('showSamples').setAttribute('aria-expanded',String(openSamples));
    $('samples').hidden=!!chart||(custom&&!openSamples);
    $('customRow').hidden=!!chart||!custom;
    $('raise').disabled=index===layers.length-1;
    $('lower').disabled=index<=0;
    $('hint').textContent=chart?'校准图保持原始坐标':!s?'添加图片或选择示例':
      (layers.length>1?'点选图层，':'')+'拖动图案，滚轮或双指缩放';
    $('selection').hidden=!!chart||layers.length<2;
    canvas.classList.toggle('locked',!!chart||!s);
    const stack=$('stack');
    if(!custom){stack.replaceChildren();return;}
    // The DOM reads top to bottom. Do not rebuild thumbnails on every drag.
    const rows=stack.children;
    if(rows.length!==layers.length||layers.some((l,i)=>rows[layers.length-1-i].source!==l.source)){
      stack.replaceChildren(...layers.map(({source},i)=>{
        const row=$('layerRow').content.firstElementChild.cloneNode(true);
        row.source=source;
        row.dataset.layer=i;
        row.querySelector('img').src=source.thumb;
        row.querySelector('span').textContent=source.name;
        row.title=source.name+' · '+source.img.naturalWidth+' × '+source.img.naturalHeight+' px';
        row.setAttribute('aria-label','第 '+(i+1)+' 层，'+source.name);
        row.onclick=()=>selectLayer(i);
        return row;
      }).reverse());
    }
    const selected=rows[layers.length-1-index];
    if(selected.id==='mine')return;
    for(const row of rows){
      const picked=row===selected;
      row.setAttribute('aria-pressed',String(picked));
      row.id=picked?'mine':'';
      row.querySelector('span').id=picked?'filename':'';
    }
    const top=selected.offsetTop-stack.offsetTop;
    if(top<stack.scrollTop)stack.scrollTop=top;
    else if(top+selected.offsetHeight>stack.scrollTop+stack.clientHeight)
      stack.scrollTop=top+selected.offsetHeight-stack.clientHeight;
  }
  function showSelection() {
    const box=$('selection');
    if(box.hidden)return;
    const s=current(),{w,h}=shape(s);
    const pct=n=>n*100/N+'%';
    Object.assign(box.style,{width:pct(w),height:pct(h),left:pct(s.x),top:pct(s.y),
      transform:'translate(-50%, -50%) rotate('+s.angle+'deg)'});
    clearTimeout(hideSelection);
    box.classList.add('active');
    hideSelection=setTimeout(()=>box.classList.remove('active'),1100);
  }
  function controls() {
    const s=current();
    $('undo').disabled=!!chart||!history.length;
    $('redo').disabled=!!chart||!future.length;
    $('reset').disabled=!!chart||!s||Layers.change(project,Layers.home)===project;
    $('reset').title=project.layers.length>1?'重置当前图层':'重置构图';
    $('reset').setAttribute('aria-label',$('reset').title);
    layerControls();
    for(const b of document.querySelectorAll('button[data-mode]'))
      b.setAttribute('aria-pressed',String(b.dataset.mode===(chart||s?.source.mode)));
    $('tune').hidden=!!chart||!s;
    $('calibration').hidden=!chart;
    $('chartName').textContent=chart?Designs.headings[chart]:'';
    $('chartHelp').textContent=chart==='zones'?'观察编号、白箭头和黄点，确认区域与方向。':'记录接缝两侧的格号，核对错位与拉伸。';
    $('frame').classList.toggle('alpha',$('clear').checked);
    if(!s||chart)return;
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
  }
  function update(){
    if(!sheet)return;
    invalidate();
    controls();
    showSelection();
    $('measure').textContent=imports?'正在读取图片…':'正在生成…';
    message('');
    frame=requestAnimationFrame(showPreview);
    const rev=version;
    if(!imports&&!pointers.size&&!rangeStart)delay=setTimeout(()=>encode(rev),140);
  }
  function remember(start) {
    if(!start||start===project)return;
    history.push(start);
    if(history.length>72)history.shift();
    future.length=0;
    // Bound history's detached decoded images as well as the step count.
    // The current work and the most recent undo are always retained.
    const seen=new Set(project.layers.map(l=>l.source));
    let pixels=0;
    for(let i=history.length-1;i>=0;i--){
      for(const {source} of history[i].layers){
        if(seen.has(source))continue;
        seen.add(source);
        pixels+=source.img.naturalWidth*source.img.naturalHeight;
      }
      if(pixels>32000000&&i<history.length-1){history.splice(0,i+1);break;}
    }
  }
  function selectLayer(index) {
    const changed=gesture&&!gesture.tap||rangeStart;
    finishGesture();
    project=Layers.select(project,index);
    if(changed)update();
    else{controls();showSelection();}
  }
  function commit(next) {
    finishGesture();
    const previous=project;
    project=next;
    remember(previous);update();
  }
  const edit=patch=>commit(Layers.change(project,patch));
  function travel(source,target) {
    if(!source.length||chart||pointers.size||rangeStart)return;
    target.push(project);project=source.pop();lastWheel=0;update();
  }
  $('undo').onclick=()=>travel(history,future);
  $('redo').onclick=()=>travel(future,history);
  $('reset').onclick=()=>edit(Layers.home);
  $('raise').onclick=()=>commit(Layers.move(project,1));
  $('lower').onclick=()=>commit(Layers.move(project,-1));
  $('remove').onclick=()=>commit(Layers.remove(project));
  function choose(id) {
    finishGesture();
    if(id==='zones'||id==='grid'){
      $('options').close();chart=id;
    }else{
      chart=null;openSamples=false;
      if(id&&current()?.source.mode!==id){commit(Layers.sample(project,sample(id)));return;}
    }
    update();
  }
  for(const b of document.querySelectorAll('button[data-mode]'))b.onclick=()=>choose(b.dataset.mode);
  $('exitChart').onclick=()=>choose();
  $('clear').onchange=update;

  function size(fill) {
    const {a,w,h}=shape({...current(),zoom:1});
    const f=Math.abs(Math.cos(a))+Math.abs(Math.sin(a));
    return fill?N*f/Math.min(w,h):N/Math.max(w*Math.abs(Math.cos(a))+h*Math.abs(Math.sin(a)),
      h*Math.abs(Math.cos(a))+w*Math.abs(Math.sin(a)));
  }
  const zoomMax=()=>Math.max(16,size(true),current().zoom);
  const zoomLimit=z=>clamp(z,2**(+$('scale').min/100),zoomMax());
  $('fit').onclick=()=>edit({x:N/2,y:N/2,zoom:size(false)});
  $('fill').onclick=()=>edit({x:N/2,y:N/2,zoom:size(true)});
  $('flip').onclick=()=>edit({mirror:!current().mirror,angle:-current().angle});
  $('rotate').onclick=()=>{
    const a=current().angle+90;
    edit({angle:a>180?a-360:a});
  };
  for(const key of ['scale','angle']){
    $(key).oninput=e=>{
      rangeStart??=project;
      const n=+e.target.value;
      project=Layers.change(project,key==='scale'?{zoom:2**(n/100)}:{angle:n});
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
  // A tap selects the uppermost visible pixel. Drag always acts on the
  // chosen layer, including when another layer completely covers it.
  const probe=workCanvas(1,1).getContext('2d',{willReadFrequently:true});
  function hit(p) {
    if(p.x<0||p.y<0||p.x>=N||p.y>=N||!sheet.coverage[Math.floor(p.y)*N+Math.floor(p.x)])return -1;
    for(let i=project.layers.length-1;i>=0;i--){
      const layer=project.layers[i],{w,h,a,img}=shape(layer);
      const x=p.x-layer.x,y=p.y-layer.y;
      const u=.5+(x*Math.cos(a)+y*Math.sin(a))*(layer.mirror?-1:1)/w;
      const v=.5+(y*Math.cos(a)-x*Math.sin(a))/h;
      if(u<0||v<0||u>=1||v>=1)continue;
      probe.clearRect(0,0,1,1);
      probe.drawImage(img,Math.floor(u*img.naturalWidth),Math.floor(v*img.naturalHeight),1,1,0,0,1,1);
      if(probe.getImageData(0,0,1,1).data[3])return i;
    }
    return -1;
  }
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
    lastWheel=0;
  }
  canvas.onpointerdown=e=>{
    if(chart||!current()||e.button!==0||pointers.size===2||rangeStart)return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,point(e));
    gesture={initial:gesture?.initial||project,start:current(),grip:grip(),tap:pointers.size===1};
  };
  canvas.onpointermove=e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,point(e));
    const cur=grip(),{start,grip:prev}=gesture;
    if(gesture.tap&&Math.hypot(cur.x-prev.x,cur.y-prev.y)*canvas.clientWidth/N<2)return;
    gesture.tap=false;
    project=Layers.change(project,anchored(prev,cur,start,start.zoom*cur.d/prev.d));
    update();
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(!pointers.delete(e.pointerId))return;
    if(pointers.size) {gesture.start=current();gesture.grip=grip();}
    else if(gesture.tap&&e.type==='pointerup')selectLayer(project.layers.length>1?hit(point(e)):project.index);
    else {finishGesture();update();}
  };
  canvas.addEventListener('wheel',e=>{
    if(chart||!current()||pointers.size||rangeStart)return;
    e.preventDefault();
    const p=point(e),old=project,s=current();
    const delta=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?480:1);
    project=Layers.change(old,anchored(p,p,s,s.zoom*Math.exp(-delta*.0016)));
    const t=performance.now();
    if(!lastWheel||t-lastWheel>260||!history.length||future.length)remember(old);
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
    if(e.target!==canvas||!current())return;
    const d=e.shiftKey?10:1;
    const dir={ArrowUp:[0,-d],ArrowDown:[0,d],ArrowRight:[d,0],ArrowLeft:[-d,0]}[e.key];
    if(dir){e.preventDefault();edit({x:current().x+dir[0],y:current().y+dir[1]});}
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

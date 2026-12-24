'use strict';

(() => {
  const $=id=>document.getElementById(id);
  const stage=$('preview').getContext('2d');
  const buttons=[...document.querySelectorAll('[data-mode]')];
  const mime='image/svg+xml';
  const hints={
    zones:'白箭头指向图纸右侧，黄点在上。数字是本机识别的连通区编号，未对应具体车身部位。',
    grid:'每个小格宽 32 px。列 A–P 自左向右，行 01–16 自上向下。观察门缝两侧的格子是否连续。',
    custom:'自有图案会转成 1024 × 1024 像素层。请另存自己的可编辑原稿。',
    blank:'保存分层 SVG 后，在第 02 层添加图案。第 03 层可查看轮廓和编号。'
  };
  let mode='shore', sheet=null, customURL='', revision=0;
  const requests={template:0, art:0};
  const waiting=new Set();

  function message(text, fail=false) {
    $('status').textContent=text;
    $('status').classList.toggle('bad',fail);
  }
  function resetLinks() {
    for(const id of ['png','svg']) {
      const a=$(id);
      if(a.href) URL.revokeObjectURL(a.href);
      a.removeAttribute('href');
      a.removeAttribute('download');
      a.setAttribute('aria-disabled','true');
    }
    $('measure').classList.remove('bad');
    $('measure').textContent='导入模板后显示文件大小';
  }
  function provide(id, blob, clear) {
    const a=$(id);
    a.href=URL.createObjectURL(blob);
    a.download=`wrap-${mode}${clear?'-alpha':''}.${id}`;
    a.removeAttribute('aria-disabled');
  }

  // Decode files as images in an isolated resource context, never in the page DOM.
  async function bitmap(blob) {
    const url=URL.createObjectURL(blob);
    try {
      const image=new Image();
      image.src=url;
      try {await image.decode();}
      catch {throw Error('图片无法解码，请检查原文件格式。');}
      if(image.naturalWidth!==Wrap.N || image.naturalHeight!==Wrap.N)
        throw Error(`选中的图片为 ${image.naturalWidth} × ${image.naturalHeight}，请使用 1024 × 1024 px 的文件。`);
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=Wrap.N;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,0,0);
      return canvas;
    } finally { URL.revokeObjectURL(url); }
  }
  function pixels(canvas) {
    return canvas.getContext('2d').getImageData(0,0,Wrap.N,Wrap.N).data;
  }
  async function render() {
    const current=++revision;
    resetLinks();
    buttons.forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===mode));
    $('custom').setAttribute('aria-pressed',mode==='custom');
    $('name').textContent=Designs.headings[mode];
    $('hint').textContent=hints[mode]||'示例可导出为可编辑的矢量工作稿。';
    $('clear').disabled=mode==='blank';
    const clear=$('clear').checked && mode!=='blank';
    if(waiting.size) return;
    stage.clearRect(0,0,Wrap.N,Wrap.N);
    $('state').textContent=sheet?(clear?'透明底':'模板灰底'):'原图预览';
    if(!sheet && (mode==='zones'||mode==='blank')) {
      $('state').textContent='等待模板';
      message('请先选择原模板。');
      return;
    }
    try {
      const content=Designs.makeArt(mode,sheet,customURL);
      const artwork=await bitmap(new Blob([Designs.svg(content)],{type:mime}));
      if(current!==revision) return;
      if(!sheet) {
        stage.drawImage(artwork,0,0);
        message('请选择原模板以生成白区内的图案。');
        return;
      }
      const out=Wrap.composite(sheet,pixels(artwork),clear);
      stage.putImageData(new ImageData(out,Wrap.N,Wrap.N),0,0);
      if(clear && !out.some((v,i)=>i%4===3 && v)) throw Error('白区内没有可见内容，请检查图案。');
      const png=await new Promise(resolve=>$('preview').toBlob(resolve,'image/png'));
      if(current!==revision) return;
      if(!png) throw Error('PNG 编码失败，请重新选择图案。');
      const vector=Designs.layered(sheet,mode,content,clear);
      provide('png',png,clear);
      provide('svg',new Blob([vector],{type:mime}),clear);
      const large=png.size>=Wrap.LIMIT;
      $('measure').textContent=`PNG · ${png.size.toLocaleString('en-US')} B`;
      $('measure').classList.toggle('bad',large);
      message(large?'PNG 已达到 1 MB，建议简化图案或压缩后再上传。':'可保存到本机。请在 App 内核对审核和显示效果。',large);
    } catch(e) {
      if(current===revision) message(e.message,true);
    }
  }

  async function read(kind,file) {
    if(!file) return;
    const seq=++requests[kind];
    const isTemplate=kind==='template';
    waiting.add(kind);
    revision++;
    resetLinks();
    message('正在读取本地文件…');
    if(isTemplate) {
      sheet=null;
      $('detail').textContent='正在检查原模板…';
      $('detail').classList.remove('bad');
    }
    try {
      if(isTemplate) {
        const signature=new Uint8Array(await file.slice(0,8).arrayBuffer());
        if(signature.join(',')!=='137,80,78,71,13,10,26,10') throw Error('请使用原始 PNG 模板。');
      } else if(!/\.(png|jpe?g|svg)$/i.test(file.name)) throw Error('图案支持 PNG、JPG、JPEG 或 SVG。');
      const canvas=await bitmap(file);
      if(requests[kind]!==seq) return;
      if(isTemplate) {
        sheet=Wrap.decode(pixels(canvas));
        $('detail').textContent=`检测到 ${sheet.parts.length} 个相连白区。请对照原模板检查边缘。`;
        $('open').textContent='更换模板 PNG';
      } else {
        customURL=canvas.toDataURL('image/png');
        mode='custom';
      }
    } catch(e) {
      if(requests[kind]!==seq) return;
      if(isTemplate) {
        $('detail').textContent=e.message;
        $('detail').classList.add('bad');
        $('open').textContent='选择模板 PNG';
        $('state').textContent='模板无效';
      }
      stage.clearRect(0,0,Wrap.N,Wrap.N);
      message(e.message,true);
      return;
    } finally {
      if(requests[kind]===seq) waiting.delete(kind);
    }
    render();
  }
  for(const b of buttons) {
    const item=Designs.samples[b.dataset.mode];
    if(item) b.querySelector('img').src='data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(Designs.svg(item.art));
    b.addEventListener('click',()=>{mode=b.dataset.mode; render();});
  }
  for(const [button,input] of [['open','template'],['custom','art']]) {
    $(button).addEventListener('click',()=>$(input).click());
    $(input).addEventListener('change',()=>{read(input,$(input).files[0]);$(input).value='';});
  }
  $('clear').addEventListener('change',render);
  $('source').addEventListener('dragover',e=>{e.preventDefault();$('source').classList.add('drag');});
  $('source').addEventListener('dragleave',()=>$('source').classList.remove('drag'));
  $('source').addEventListener('drop',e=>{
    e.preventDefault();
    $('source').classList.remove('drag');
    read('template',e.dataTransfer.files[0]);
  });
  render();
})();

'use strict';

// Artwork lives in square canvas coordinates. No vehicle layout is included.
const Designs = (() => {
  const samples = {
    orbit: {
      title:'星轨漫游',
      art:`<rect width="1024" height="1024" fill="#B6ABF7"/>
<g fill="#9185DF"><circle cx="94" cy="245" r="194"/><circle cx="977" cy="638" r="258"/></g>
<path d="M-60 426C226 467 349 237 565 221S868 319 1090 64M-60 898C232 941 372 600 672 708S1024 552 1110 528" fill="none" stroke="#6A5ABC" stroke-width="89"/>
<path d="M-60 397C226 438 349 208 565 192S868 290 1090 35M-60 869C232 912 372 571 672 679S1024 523 1110 499" fill="none" stroke="#F5F3FF" stroke-width="34"/>
<path d="M-60 365C226 406 349 176 565 160S868 258 1090 3M-60 837C232 880 372 539 672 647S1024 491 1110 467" fill="none" stroke="#EAFE73" stroke-width="24"/>
<path fill="#FFFDF4" id="spark" d="M0 -100C12 -100 10 -20 90 -10Q110 0 90 10C10 20 12 100 0 100S-10 20-90 10Q-110 0-90-10C-10-20-12-100 0-100Z" transform="translate(509 495)"/>
<g fill="#FFFDF4"><path d="M355 206Q361 267 413 271Q361 277 355 334Q350 277 296 271Q350 267 355 206M715 630Q720 693 776 698Q720 704 715 765Q710 704 654 698Q710 693 715 630"/><circle cx="682" cy="399" r="20"/><circle cx="171" cy="737" r="30"/></g>
<g fill="#FFE28A"><circle cx="267" cy="580" r="56"/><circle cx="647" cy="288" r="33"/><circle cx="889" cy="431" r="44"/></g>`
    },
    shore: {
      title:'潮汐信号',
      art:`<rect width="1024" height="1024" fill="#203952"/>
<circle cx="990" cy="565" r="650" fill="#2D5274"/>
<circle cx="284" cy="683" r="295" fill="#437795"/>
<path fill="#8AE2D2" d="M0 0H1024V96C888 62 705 95 509 226S142 388 0 362Z"/>
<path fill="#D3F6E9" d="M0 0H1024V28C785 10 683 60 474 192S108 322 0 284Z"/>
<path fill="#69CEC5" d="M0 943C290 752 420 854 643 682S820 568 1024 540V1024H0Z"/>
<path fill="#D3F6E9" d="M0 1004C290 805 420 910 684 713S906 619 1024 600V1024H0Z"/>
<g fill="#FFCB77">
  <circle cx="747" cy="179" r="56"/>
  <circle cx="723" cy="721" r="51"/>
  <circle cx="184" cy="512" r="64"/>
</g>
<g fill="none" stroke-linecap="round" stroke="#FFFCED" stroke-width="10">
  <path d="M40 425Q230 456 386 366M686 592Q818 505 987 482"/>
  <path d="M500 317l62 -32 M595 269l12 -6 M405 716l-46 12 M326 739l-10 3"/>
</g>
<g transform="translate(517 506)" fill="#FFF6D2">
  <path d="M0 -99C14 -28 26 -17 91 0C26 17 14 30 0 99C-14 30 -26 17 -91 0C-26 -17 -14 -28 0 -99Z"/>
  <circle cx="65" cy="-74" r="9"/>
  <circle cx="95" cy="-55" r="6"/>
</g>`
    },
    grove: {
      title:'柑橘列车',
      art:`<rect width="1024" height="1024" fill="#FFE5C2"/>
<g fill="none" stroke="#E77C55" stroke-width="92">
  <path d="M-10 258H358C550 258 485 424 688 424H1034"/>
  <path d="M-10 766H358C550 766 485 600 688 600H1034"/>
</g>
<path fill="#635484" d="M0 0H1024V212H845C695 212 695 86 560 86H0Z"/>
<path fill="#635484" d="M0 1024H1024V812H845C695 812 695 938 560 938H0Z"/>
<g fill="#F9B855"><circle cx="221" cy="512" r="120"/><circle cx="579" cy="249" r="75"/><circle cx="579" cy="775" r="75"/></g>
<g fill="#2F766C">
  <path d="M153 391Q189 297 303 348Q254 453 153 391Z"/>
  <path d="M580 320Q638 348 686 279Q604 251 580 320ZM580 704Q638 676 686 745Q604 773 580 704Z"/>
</g>
<g fill="#FFF8EA">
  <circle cx="333" cy="258" r="31"/><circle cx="265" cy="258" r="18"/><circle cx="217" cy="258" r="11"/>
  <circle cx="333" cy="766" r="31"/><circle cx="265" cy="766" r="18"/><circle cx="217" cy="766" r="11"/>
</g>
<g fill="#635484"><circle cx="878" cy="512" r="52"/><circle cx="512" cy="512" r="64"/></g>
<path fill="#FFF8EA" d="M512 468C517 498 525 506 556 512C525 518 517 526 512 556C507 526 499 518 468 512C499 506 507 498 512 468Z"/>`
    }
  };

  const headings={...Object.fromEntries(Object.entries(samples).map(([id,s])=>[id,s.title])),
    blank:'空白图纸', zones:'分区定位', grid:'接缝标尺', custom:'我的图案'};
  const id2=n=>String(n).padStart(2,'0');
  const full=fill=>`<rect width="1024" height="1024" fill="${fill}"/>`;
  const open=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="1024" height="1024" viewBox="0 0 1024 1024">`;
  function svg(body) {return open+body+'</svg>';}
  function labels(parts) {
    return `<g font-family="Arial,sans-serif" font-weight="700" text-anchor="middle">\n`+
      parts.map(({x,y,id,radius})=>{
        const scale=Math.min(24,radius*0.96)/24;
        return `<g transform="translate(${x} ${y}) scale(${scale})">
<circle r="24" fill="#162542"/><text fill="#fff" font-size="${id2(id).length>2?21:27}" y="${id2(id).length>2?7:9}">${id2(id)}</text></g>`;
      }).join('\n')+'</g>';
  }

  // A white arrow points along +X. The yellow pip is on the -Y side of it.
  function zoneMap(parts) {
    const palette=['#3976C9','#D96150','#198873','#935AB9','#CB8241','#3E76B1',
      '#C15A86','#177E9D','#B97132','#705AAB','#2F927F','#DE6151','#495DBC',
      '#359075','#ED7061','#368A64','#A55BA1','#7978CD','#BD635B','#AF6A32',
      '#5C62B2','#229581','#AF5691','#8760AA','#3D74B8'];
    return parts.map(({d,id})=>`<path fill-rule="evenodd" fill="${palette[(id-1)%palette.length]}" d="${d}"/>`).join('\n')+
    `<defs><pattern id="direction" patternUnits="userSpaceOnUse" width="56" height="56">
<path fill="none" stroke="white" stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M15 31H40M32 23L40 31L32 39"/>
<circle cx="17" cy="21" r="4" fill="#FFF16B"/></pattern></defs>`+full('url(#direction)')+labels(parts.flatMap(p=>[p,...p.repeats]));
  }

  function grid() {
    let body=`<defs><pattern id="squares" patternUnits="userSpaceOnUse" width="64" height="64">
<rect fill="#F5F8FF" width="64" height="64"/>
<path fill="#748DC0" d="M32 0H64V32H32ZM0 32H32V64H0Z"/>
<path fill="#FF643B" d="M0 0H18V4H4V12H0Z"/>
<circle cx="53" cy="52" r="4" fill="#2E497E"/></pattern></defs>`+full('url(#squares)')+
    `<g fill="#13203D" font-family="Arial,sans-serif" font-size="13" font-weight="700" text-anchor="middle">`;
    for(let y=0;y<16;y++) for(let x=0;x<16;x++) {
      body+=`<text x="${x*64+16}" y="${y*64+23}">${String.fromCharCode(65+x)}${id2(y+1)}</text>`;
    }
    return body+'</g>';
  }

  function makeArt(mode, sheet, imageURL) {
    if (samples[mode]) return samples[mode].art;
    if (mode==='zones') return zoneMap(sheet.parts);
    if (mode==='grid') return grid();
    if (mode==='blank') return '';
    // Only ever embed a local canvas-generated PNG. Never splice uploaded SVG
    // markup, paths, or filenames into a document that could be reopened.
    if (mode==='custom' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(imageURL))
      return `<image width="1024" height="1024" xlink:href="${imageURL}"/>`;
    throw Error('尚未导入图案。');
  }

  function stackArtwork(layers) {
    // Keep the shared template clipping path on the parent. Each child stays
    // independently editable, including the portions outside the white zones.
    const boards='<defs><clipPath id="board">'+full('white')+'</clipPath></defs>';
    return boards+layers.map(({mode,x,y,angle,zoom,mirror,image},i)=>{
      if((mode!=='custom'&&!Object.hasOwn(samples,mode))||
        ![x,y,angle,zoom].every(Number.isFinite)||zoom<=0)throw Error('无效的图层。');
      const transform=`translate(${x} ${y}) rotate(${angle}) scale(${mirror?-zoom:zoom} ${zoom}) translate(-512 -512)`;
      const n=id2(i+1),body=makeArt(mode,null,image);
      return `<g id="layer-${n}" inkscape:groupmode="layer" inkscape:label="${n} · ${headings[mode]}" transform="${transform}">\n<g clip-path="url(#board)">${body}</g>\n</g>`;
    }).join('\n');
  }

  function layered(sheet, mode, art, clear=false) {
    const mask=sheet.parts.map(p=>p.d).join('');
    const layer=(name,body,attrs='')=>`<g inkscape:groupmode="layer" inkscape:label="${name}" ${attrs}>\n${body}\n</g>\n`;
    const guides=sheet.drawing||sheet.parts;
    const path=({id,d,name},prefix)=>`<path id="${prefix}-${id2(id)}" inkscape:label="${id2(id)}${name?' · '+name:''}" d="${d}"/>`;
    const outlines=guides.map(p=>path(p,'zone')).join('\n');
    const colors=guides===sheet.parts?'':layer('02b · 独立分色',
      guides.map(p=>path(p,'paint')).join('\n'),'id="panel-colors" fill="none"');
    const paper=clear?'':full('#ECEDF1')+`<path fill="white" fill-rule="evenodd" d="${mask}"/>`;
    return svg(`
<title>${headings[mode]} · 1024 × 1024</title>
<defs><clipPath id="paint"><path d="${mask}" clip-rule="evenodd"/></clipPath></defs>
${layer('01 · 底色',paper)}
${layer('02 · '+headings[mode],art,'id="artwork" clip-path="url(#paint)"')}${colors}
${layer('03 · 分区参考 · 导出前隐藏',`<g fill="none" stroke="#FF4A68" stroke-width="1">${outlines}</g>`+labels(guides),'id="guide" style="display:none"')}`);
  }
  return {svg, samples, headings, makeArt, stackArtwork, layered};
})();
if (typeof module !== 'undefined') module.exports=Designs;

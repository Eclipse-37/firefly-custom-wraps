'use strict';

// Layers are stored in paint order, back to front. History shares decoded
// sources and unchanged layers; each gesture replaces just one transform.
const Layers=(()=>{
  const home={x:512,y:512,angle:0,zoom:1,mirror:false};
  const current=state=>state.layers[state.index];
  const hasPhotos=state=>state.layers.some(l=>l.source.mode==='custom');
  function select(state,index) {
    return state.layers[index]&&index!==state.index?{...state,index}:state;
  }
  function change(state,patch) {
    const last=current(state);
    if(!last||Object.keys(patch).every(k=>last[k]===patch[k]))return state;
    const layers=state.layers.slice();
    layers[state.index]={...last,...patch};
    return {...state,layers};
  }
  function move(state,step) {
    const index=state.index+step;
    if(!current(state)||!state.layers[index])return state;
    const layers=state.layers.slice();
    layers.splice(index,0,...layers.splice(state.index,1));
    return {layers,index};
  }
  function remove(state) {
    if(!current(state))return state;
    const layers=state.layers.slice();
    layers.splice(state.index,1);
    return {layers,index:Math.min(state.index,layers.length-1)};
  }
  function sample(state,source) {
    const index=state.layers.findIndex(l=>l.source.mode!=='custom');
    if(index<0)return {layers:[{source,...home},...state.layers],index:0};
    const selected=select(state,index);
    return current(selected).source.mode===source.mode?selected:change(selected,{source,...home});
  }
  function add(state,sources) {
    if(!sources.length)return state;
    // The initial example is a preview. It can be added back as a backdrop.
    const layers=hasPhotos(state)?state.layers.slice():[];
    const count=sources.length;
    if(count===1){
      // Keep a first photo at full size. Stagger subsequent additions so
      // similar opaque pictures do not completely conceal one another.
      const offset=layers.length?(layers.length%3-1)*112:0;
      layers.push({source:sources[0],...home,x:512+offset,zoom:layers.length?0.4:1});
    }else{
      const cols=Math.ceil(Math.sqrt(count)),rows=Math.ceil(count/cols);
      sources.forEach((source,i)=>{
        const row=Math.floor(i/cols),used=Math.min(cols,count-row*cols);
        const x=512+1024*(i%cols-(used-1)/2)/cols,y=1024*(row+.5)/rows;
        layers.push({source,...home,x,y,zoom:1/cols});
      });
    }
    return {layers,index:layers.length-1};
  }
  return {home,current,hasPhotos,select,change,move,remove,sample,add};
})();
if(typeof module!=='undefined')module.exports=Layers;

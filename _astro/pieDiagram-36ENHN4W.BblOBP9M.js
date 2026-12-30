import{t as e}from"./chunk-JWPE2WC7.A3RzWITa.js";import{a as t}from"./mermaid.core.CmRDKUIt.js";import{i,m}from"./chunk-OWCVCYLK.D8A8uWSx.js";import{C,G as l,W as o,Y as s,_,a,b,c,f,v}from"./chunk-QDWOWVBQ.DRDx02xr.js";import{t as r}from"./ordinal.BAxfPAgN.js";import{m as h}from"./src.B7ZY9JvJ.js";import{n as g}from"./chunk-Y2CYZVJY.DsF7k-Jl.js";import{t as d}from"./arc.CeI48AOk.js";import{n}from"./mermaid-parser.core.BrgRL1uL.js";import{t as y}from"./array.CqbSg4U3.js";import{n as u}from"./path.Cwv-xXJx.js";import{m as x}from"./dist.-usCkNtH.js";function S(e,t){return t<e?-1:t>e?1:t>=e?0:NaN}function p(e){return e}var w=f.pie,T={sections:new Map,showData:!1,config:w},E=T.sections,D=T.showData,O=structuredClone(w),k={getConfig:g(()=>structuredClone(O),`getConfig`),clear:g(()=>{E=new Map,D=T.showData,a()},`clear`),setDiagramTitle:s,getDiagramTitle:C,setAccTitle:l,getAccTitle:v,setAccDescription:o,getAccDescription:_,addSection:g(({label:e,value:t})=>{if(t<0)throw Error(`"${e}" has invalid value: ${t}. Negative values are not allowed in pie charts. All slice values must be >= 0.`);E.has(e)||(E.set(e,t),h.debug(`added new section: ${e}, with value: ${t}`))},`addSection`),getSections:g(()=>E,`getSections`),setShowData:g(e=>{D=e},`setShowData`),getShowData:g(()=>D,`getShowData`)},A=g((t,i)=>{e(t,i),i.setShowData(t.showData),t.sections.map(i.addSection)},`populateDb`),j={parse:g(async e=>{let t=await n(`pie`,e);h.debug(t),A(t,k)},`parse`)},M=g(e=>`
  .pieCircle{
    stroke: ${e.pieStrokeColor};
    stroke-width : ${e.pieStrokeWidth};
    opacity : ${e.pieOpacity};
  }
  .pieCircle.highlighted{
    scale: 1.05;
    opacity: 1;
  }
  .pieCircle.highlightedOnHover:hover{
    transition-duration: 250ms;
    scale: 1.05;
    opacity: 1;
  }
  .pieOuterCircle{
    stroke: ${e.pieOuterStrokeColor};
    stroke-width: ${e.pieOuterStrokeWidth};
    fill: none;
  }
  .pieTitleText {
    text-anchor: middle;
    font-size: ${e.pieTitleTextSize};
    fill: ${e.pieTitleTextColor};
    font-family: ${e.fontFamily};
  }
  .slice {
    font-family: ${e.fontFamily};
    fill: ${e.pieSectionTextColor};
    font-size:${e.pieSectionTextSize};
    // fill: white;
  }
  .legend text {
    fill: ${e.pieLegendTextColor};
    font-family: ${e.fontFamily};
    font-size: ${e.pieLegendTextSize};
  }
`,`getStyles`),N=g(e=>{let t=[...e.values()].reduce((e,t)=>e+t,0),i=[...e.entries()].map(([e,t])=>({label:e,value:t})).filter(e=>e.value/t*100>=1);return function(){var e=p,t=S,i=null,m=u(0),C=u(x),l=u(0);function o(o){var s,_=(o=y(o)).length,a,b,c=0,f=Array(_),v=Array(_),r=+m.apply(this,arguments),h=Math.min(x,Math.max(-x,C.apply(this,arguments)-r)),g,d=Math.min(Math.abs(h)/_,l.apply(this,arguments)),n=d*(h<0?-1:1),u;for(s=0;s<_;++s)(u=v[f[s]=s]=+e(o[s],s,o))>0&&(c+=u);for(t==null?i!=null&&f.sort(function(e,t){return i(o[e],o[t])}):f.sort(function(e,i){return t(v[e],v[i])}),s=0,b=c?(h-_*n)/c:0;s<_;++s,r=g)a=f[s],u=v[a],g=r+(u>0?u*b:0)+n,v[a]={data:o[a],index:s,value:u,startAngle:r,endAngle:g,padAngle:d};return v}return o.value=function(t){return arguments.length?(e=typeof t==`function`?t:u(+t),o):e},o.sortValues=function(e){return arguments.length?(t=e,i=null,o):t},o.sort=function(e){return arguments.length?(i=e,t=null,o):i},o.startAngle=function(e){return arguments.length?(m=typeof e==`function`?e:u(+e),o):m},o.endAngle=function(e){return arguments.length?(C=typeof e==`function`?e:u(+e),o):C},o.padAngle=function(e){return arguments.length?(l=typeof e==`function`?e:u(+e),o):l},o}().value(e=>e.value).sort(null)(i)},`createPieArcs`),P={parser:j,db:k,renderer:{draw:g((e,C,l,o)=>{h.debug(`rendering pie chart
`+e);let s=o.db,_=b(),a=i(s.getConfig(),_.pie),f=t(C),v=f.append(`g`);v.attr(`transform`,`translate(225,225)`);let{themeVariables:g}=_,[n]=m(g.pieOuterStrokeWidth);n??=2;let y=a.legendPosition,u=a.textPosition,x=a.donutHole>0&&a.donutHole<=.9?a.donutHole:0,S=d().innerRadius(x*185).outerRadius(185),p=d().innerRadius(185*u).outerRadius(185*u),w=v.append(`g`);w.append(`circle`).attr(`cx`,0).attr(`cy`,0).attr(`r`,185+n/2).attr(`class`,`pieOuterCircle`);let T=s.getSections(),E=N(T),D=[g.pie1,g.pie2,g.pie3,g.pie4,g.pie5,g.pie6,g.pie7,g.pie8,g.pie9,g.pie10,g.pie11,g.pie12],O=0;T.forEach(e=>{O+=e});let k=E.filter(e=>(e.data.value/O*100).toFixed(0)!==`0`),A=r(D).domain([...T.keys()]);w.selectAll(`mySlices`).data(k).enter().append(`path`).attr(`d`,S).attr(`fill`,e=>A(e.data.label)).attr(`class`,e=>{let t=`pieCircle`;return a.highlightSlice===`hover`?t+=` highlightedOnHover`:a.highlightSlice===e.data.label&&(t+=` highlighted`),t}),w.selectAll(`mySlices`).data(k).enter().append(`text`).text(e=>(e.data.value/O*100).toFixed(0)+`%`).attr(`transform`,e=>`translate(`+p.centroid(e)+`)`).style(`text-anchor`,`middle`).attr(`class`,`slice`);let j=v.append(`text`).text(s.getDiagramTitle()).attr(`x`,0).attr(`y`,-200).attr(`class`,`pieTitleText`),M=[...T.entries()].map(([e,t])=>({label:e,value:t})),P=v.selectAll(`.legend`).data(M).enter().append(`g`).attr(`class`,`legend`);P.append(`rect`).attr(`width`,18).attr(`height`,18).style(`fill`,e=>A(e.label)).style(`stroke`,e=>A(e.label)),P.append(`text`).attr(`x`,22).attr(`y`,14).text(e=>s.getShowData()?`${e.label} [${e.value}]`:e.label);let F=Math.max(...P.selectAll(`text`).nodes().map(e=>e?.getBoundingClientRect().width??0)),I=450,L=490,R=M.length*22;switch(y){case`center`:P.attr(`transform`,(e,t)=>{let i=22*M.length/2,m=-F/2-22,C=t*22-i;return`translate(`+m+`,`+C+`)`});break;case`top`:I+=R,P.attr(`transform`,(e,t)=>`translate(${-F/2-22}, ${t*22-185})`),w.attr(`transform`,()=>`translate(0, ${R+22})`);break;case`bottom`:I+=R,P.attr(`transform`,(e,t)=>{let i=-F/2-22,m=t*22- -207;return`translate(`+i+`,`+m+`)`});break;case`left`:L+=22+F,P.attr(`transform`,(e,t)=>{let i=22*M.length/2;return`translate(-207,`+(t*22-i)+`)`}),w.attr(`transform`,()=>`translate(${F+18+4}, 0)`);break;default:L+=22+F,P.attr(`transform`,(e,t)=>{let i=22*M.length/2;return`translate(216,`+(t*22-i)+`)`})}let z=j.node()?.getBoundingClientRect().width??0,B=225-z/2,V=225+z/2,H=Math.min(0,B),U=Math.max(L,V)-H;f.attr(`viewBox`,`${H} 0 ${U} ${I}`),c(f,I,U,a.useMaxWidth)},`draw`)},styles:M};export{P as diagram};
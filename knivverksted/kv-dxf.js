/* Knivverksted – DXF-eksport for laser/vannskjærer.
   Bare kappelinjer (omriss, hull, uthulinger) i millimeter, på laget KAPP.
   Skaftplater, skaftemner, sliplinjer, mål og tekst tas ikke med. */
(function(){
"use strict";
var SKIP=/skaftplate|grepplate|skaftemne|tverrsnitt|kulelager|sideriss|parerstang|pommel/i;
function f(n){return (Math.round(n*10000)/10000).toString()}

/* entities: [{t:'poly',pts:[[x,y],...],closed:true}|{t:'circle',c:[x,y],r}] i mm, y nedover */
function write(ents,meta){
  var maxY=-Infinity;ents.forEach(function(e){if(e.t==='circle')maxY=Math.max(maxY,e.c[1]+e.r);else e.pts.forEach(function(q){maxY=Math.max(maxY,q[1])})});
  var Y=function(y){return maxY-y};
  var o=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1009','9','$INSUNITS','70','4','0','ENDSEC',
    '0','SECTION','2','TABLES','0','TABLE','2','LAYER','70','1','0','LAYER','2','KAPP','70','0','62','7','6','CONTINUOUS','0','ENDTAB','0','ENDSEC',
    '0','SECTION','2','ENTITIES'];
  if(meta)o.push('999',String(meta).replace(/[\r\n]+/g,' '));
  ents.forEach(function(e){
    if(e.t==='circle'){o.push('0','CIRCLE','8','KAPP','10',f(e.c[0]),'20',f(Y(e.c[1])),'30','0','40',f(e.r));return}
    var p=e.pts.slice();if(p.length<2)return;
    var a=p[0],b=p[p.length-1];if(Math.abs(a[0]-b[0])<1e-6&&Math.abs(a[1]-b[1])<1e-6)p.pop();
    o.push('0','POLYLINE','8','KAPP','66','1','10','0','20','0','30','0','70',e.closed===false?'0':'1');
    p.forEach(function(q){o.push('0','VERTEX','8','KAPP','10',f(q[0]),'20',f(Y(q[1])),'30','0')});
    o.push('0','SEQEND','8','KAPP');
  });
  o.push('0','ENDSEC','0','EOF');
  return o.join('\r\n')+'\r\n';
}

/* Leser en 1:1-SVG fra appen og henter ut kappelinjene */
function strokeOf(el){var s=el.getAttribute('stroke');while(!s&&el.parentElement&&el.parentElement.tagName.toLowerCase()!=='svg'){el=el.parentElement;s=el.getAttribute('stroke')}return s||''}
function dashed(el){while(el&&el.tagName&&el.tagName.toLowerCase()!=='svg'){var d=el.getAttribute('stroke-dasharray');if(d&&d!=='none')return true;el=el.parentElement}return false}
function swOf(el){var w=el.getAttribute('stroke-width');while(!w&&el.parentElement&&el.parentElement.tagName.toLowerCase()!=='svg'){el=el.parentElement;w=el.getAttribute('stroke-width')}return w==null?1:parseFloat(w)}
function isCutColor(c){c=(c||'').toLowerCase().replace(/\s/g,'');return c==='#000'||c==='#000000'||c==='black'||c==='rgb(0,0,0)'}
function pathPolys(el){
  var d=el.getAttribute('d')||'',out=[],cur=null,x=0,y=0,sx=0,sy=0;
  if(/[CcSsQqTtAa]/.test(d)){/* kurver: prøv å sample langs stien */
    try{var L=el.getTotalLength(),n=Math.max(16,Math.ceil(L/0.25)),pts=[];for(var i=0;i<=n;i++){var q=el.getPointAtLength(L*i/n);pts.push([q.x,q.y])}return [{pts:pts,closed:/[Zz]\s*$/.test(d)}]}catch(e){return []}
  }
  var re=/([MmLlHhVvZz])([^MmLlHhVvZz]*)/g,m;
  while((m=re.exec(d))){var c=m[1],nums=(m[2].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)||[]).map(Number),i2=0;
    if(c==='M'||c==='m'){if(cur&&cur.pts.length)out.push(cur);
      x=c==='m'?x+nums[0]:nums[0];y=c==='m'?y+nums[1]:nums[1];sx=x;sy=y;cur={pts:[[x,y]],closed:false};i2=2;
      for(;i2+1<nums.length;i2+=2){x=c==='m'?x+nums[i2]:nums[i2];y=c==='m'?y+nums[i2+1]:nums[i2+1];cur.pts.push([x,y])}}
    else if(c==='L'||c==='l'){for(;i2+1<nums.length;i2+=2){x=c==='l'?x+nums[i2]:nums[i2];y=c==='l'?y+nums[i2+1]:nums[i2+1];cur&&cur.pts.push([x,y])}}
    else if(c==='H'||c==='h'){nums.forEach(function(v){x=c==='h'?x+v:v;cur&&cur.pts.push([x,y])})}
    else if(c==='V'||c==='v'){nums.forEach(function(v){y=c==='v'?y+v:v;cur&&cur.pts.push([x,y])})}
    else if(c==='Z'||c==='z'){if(cur){cur.closed=true;out.push(cur);cur=null}x=sx;y=sy}
  }
  if(cur&&cur.pts.length)out.push(cur);
  return out;
}
function fromSVG(svgText){
  var host=document.createElement('div');host.style.cssText='position:absolute;left:-20000px;top:0;width:10px;height:10px;overflow:hidden;visibility:hidden';
  document.body.appendChild(host);
  var doc=new DOMParser().parseFromString(svgText,'image/svg+xml'),root=document.importNode(doc.documentElement,true);host.appendChild(root);
  var ents=[],seen={},rootInv=root.getCTM().inverse();
  var T=function(el){return rootInv.multiply(el.getCTM())};
  var P=function(M,q){return [M.a*q[0]+M.c*q[1]+M.e,M.b*q[0]+M.d*q[1]+M.f]};
  function collect(scope){
    scope.querySelectorAll('path,circle,ellipse,polygon,rect').forEach(function(el){
      if(el.closest('text,defs,clipPath'))return;
      if(dashed(el)||!isCutColor(strokeOf(el)))return;
      var fill=(el.getAttribute('fill')||'').toLowerCase();if(isCutColor(fill))return; /* fylte piler/merker */
      var tag=el.tagName.toLowerCase(),M=T(el);
      if(tag==='circle'){var c=P(M,[+el.getAttribute('cx'),+el.getAttribute('cy')]),r=+el.getAttribute('r')*Math.hypot(M.a,M.b);
        if(r<0.3)return;var k='c'+c[0].toFixed(2)+','+c[1].toFixed(2)+','+r.toFixed(2);if(seen[k])return;seen[k]=1;ents.push({t:'circle',c:c,r:r});return}
      if(tag==='rect'&&el.getAttribute('width')==='100%')return;
      if(swOf(el)<0.25)return; /* tynne flater = kehl eller merker, ikke kapp */
      var polys=[];
      if(tag==='path')polys=pathPolys(el);
      else if(tag==='polygon'){var a=(el.getAttribute('points')||'').trim().split(/[\s,]+/).map(Number),pp=[];for(var i=0;i+1<a.length;i+=2)pp.push([a[i],a[i+1]]);polys=[{pts:pp,closed:true}]}
      else if(tag==='rect'){var x=+el.getAttribute('x')||0,y=+el.getAttribute('y')||0,w=+el.getAttribute('width'),h=+el.getAttribute('height');polys=[{pts:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]],closed:true}]}
      else if(tag==='ellipse'){var cx=+el.getAttribute('cx'),cy=+el.getAttribute('cy'),rx=+el.getAttribute('rx'),ry=+el.getAttribute('ry'),ep=[];for(var j=0;j<72;j++){var t=j/72*Math.PI*2;ep.push([cx+rx*Math.cos(t),cy+ry*Math.sin(t)])}polys=[{pts:ep,closed:true}]}
      polys.forEach(function(pl){if(!pl.closed||pl.pts.length<3)return;
        var pts=pl.pts.map(function(q){return P(M,q)});var k='p'+pts.length+':'+pts[0][0].toFixed(2)+','+pts[0][1].toFixed(2)+':'+pts[pts.length>>1][0].toFixed(2);
        if(seen[k])return;seen[k]=1;ents.push({t:'poly',pts:pts,closed:true})});
    });
  }
  /* deler med navn: tekstlinja «Navn ×antall · materiale» står rett foran delens <g> */
  var labels=[].slice.call(root.querySelectorAll('text')).filter(function(t){return /×\s*\d+\s*·/.test(t.textContent)});
  var skipped=[],kept=[];
  if(labels.length){
    labels.forEach(function(t){var g=t.nextElementSibling;while(g&&g.tagName.toLowerCase()==='text')g=g.nextElementSibling;if(!g)return;
      var name=t.textContent.split('×')[0].trim();
      if(SKIP.test(name)){skipped.push(name);return}kept.push(name);
      /* delene kan ligge i flere <g>-er etter hverandre fram til neste tekst */
      while(g&&g.tagName.toLowerCase()!=='text'){collect(g);g=g.nextElementSibling}});
  }else collect(root);
  host.remove();
  return {ents:ents,kept:kept,skipped:skipped};
}
function download(filename,text){
  var blob=new Blob([text],{type:'application/dxf'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=filename;document.body.appendChild(a);a.click();setTimeout(function(){a.remove();URL.revokeObjectURL(url)},4000);
}
function toast(m){var t=document.getElementById('toast');if(!t)return;t.textContent=m;t.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(function(){t.hidden=true},3800)}
window.KVDXF={write:write,fromSVG:fromSVG,download:download,
  fromSVGAndSave:function(svgText,filename,title){
    try{var r=fromSVG(svgText);if(!r.ents.length){toast('Fant ingen kappelinjer å lagre');return}
      download(filename,write(r.ents,title));
      toast('DXF lagret'+(r.kept.length?': '+r.kept.join(', '):'')+(r.skipped.length?' (uten '+r.skipped.join(', ').toLowerCase()+')':''));
    }catch(e){toast('DXF-filen kunne ikke lages')}}
};
})();

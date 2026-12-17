/* Knivverksted – lokal drift (GitHub Pages)
   Erstatter Claude-lagringen med lagring i nettleseren, gir vanlig nedlasting,
   sikkerhetskopi/gjenoppretting, delingslenker og installasjon som app.
   Må lastes FØR resten av appen. */
(function(){
"use strict";
var PREFIX='kvdb_';
var COLS=['designs','folders','combat','axes2','bars'];
var DRAFT={fixed:'kv_draft',folder:'kv_fdraft',combat:'kv_cdraft',axe:'kv_adraft2',bar:'kv_bdraft'};
var TABNAME={fixed:'fast kniv',folder:'foldekniv',combat:'kampkniv',axe:'kampøks',bar:'brekkstang'};

/* ---------- lagring i nettleseren, med samme grensesnitt som før ---------- */
var listeners={};
function readCol(c){try{return JSON.parse(localStorage.getItem(PREFIX+c)||'{}')||{}}catch(e){return {}}}
function writeCol(c,o){
  try{localStorage.setItem(PREFIX+c,JSON.stringify(o));localStorage.setItem('kv_lastchange',String(Date.now()))}
  catch(e){var err=new Error('quota');err.code='quota_exceeded';throw err}
  notify(c);
}
function snapshot(c,field,dir){
  var o=readCol(c),ids=Object.keys(o);
  if(field)ids.sort(function(a,b){var x=o[a][field]||0,y=o[b][field]||0;return dir==='desc'?(y>x?1:y<x?-1:0):(x>y?1:x<y?-1:0)});
  return {docs:ids.map(function(id){var d=o[id];return {id:id,exists:true,data:function(){return JSON.parse(JSON.stringify(d))}}})};
}
function notify(c){(listeners[c]||[]).forEach(function(l){try{l.cb(snapshot(c,l.field,l.dir))}catch(e){}})}
function newId(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8)}
function collection(c){
  function q(field,dir){return {
    orderBy:function(f,d){return q(f,d)},
    onSnapshot:function(cb){var l={cb:cb,field:field,dir:dir};(listeners[c]=listeners[c]||[]).push(l);setTimeout(function(){cb(snapshot(c,field,dir))},0);
      return function(){listeners[c]=(listeners[c]||[]).filter(function(x){return x!==l})}},
    get:function(){return Promise.resolve(snapshot(c,field,dir))}
  }}
  var api=q(null,null);
  api.doc=function(id){id=id||newId();return {
    id:id,
    set:function(body){return new Promise(function(res,rej){try{var o=readCol(c);o[id]=JSON.parse(JSON.stringify(body));writeCol(c,o);res()}catch(e){rej(e)}})},
    delete:function(){return new Promise(function(res,rej){try{var o=readCol(c);delete o[id];writeCol(c,o);res()}catch(e){rej(e)}})},
    get:function(){var o=readCol(c);return Promise.resolve({id:id,exists:!!o[id],data:function(){return o[id]}})}
  }};
  return api;
}
window.addEventListener('storage',function(e){if(e.key&&e.key.indexOf(PREFIX)===0)notify(e.key.slice(PREFIX.length))});

/* ---------- vanlig nedlasting ---------- */
function download(filename,data){
  var blob=data instanceof Blob?data:new Blob([data]);
  var url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=filename;a.rel='noopener';document.body.appendChild(a);a.click();
  setTimeout(function(){a.remove();URL.revokeObjectURL(url)},4000);
}
var downloads={save:function(o){download(o.filename,o.data);return Promise.resolve({status:'saved'})}};

window.claude=window.claude||{};
window.claude.use=function(name){
  if(name==='db')return Promise.resolve({collection:collection});
  if(name==='downloads')return Promise.resolve(downloads);
  return Promise.resolve(null);
};
try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist()}catch(e){}

/* ---------- delingslenke: åpne et delt design ---------- */
function b64enc(s){var b=new TextEncoder().encode(s),bin='';for(var i=0;i<b.length;i++)bin+=String.fromCharCode(b[i]);return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function b64dec(s){s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';var bin=atob(s),b=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)b[i]=bin.charCodeAt(i);return new TextDecoder().decode(b)}
var sharedMsg=null;
(function(){
  var m=/^#d=(fixed|folder|combat|axe|bar)\.([A-Za-z0-9_-]+)$/.exec(location.hash);if(!m)return;
  try{
    var P=JSON.parse(b64dec(m[2]));if(!P||typeof P!=='object')throw 0;
    var key=DRAFT[m[1]],old=localStorage.getItem(key);
    if(old)localStorage.setItem(key+'_forDeling',old);
    localStorage.setItem(key,JSON.stringify({P:P,currentId:null}));
    localStorage.setItem('kv_tab',m[1]);
    sharedMsg='Åpnet delt '+TABNAME[m[1]]+(P.name?' «'+P.name+'»':'')+'. Trykk Lagre for å beholde den.';
  }catch(e){sharedMsg='Lenken kunne ikke leses.'}
  history.replaceState(null,'',location.pathname+location.search);
})();

/* ---------- verktøylinje: sikkerhetskopi, gjenoppretting, deling ---------- */
function toast(m){var t=document.getElementById('toast');if(!t)return;t.textContent=m;t.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(function(){t.hidden=true},3800)}
function activeTab(){var b=document.querySelector('[data-tab][aria-selected="true"]');return b?b.dataset.tab:'fixed'}
function count(){var n=0;COLS.forEach(function(c){n+=Object.keys(readCol(c)).length});return n}

function backup(){
  var out={app:'knivverksted',format:1,exported:new Date().toISOString(),collections:{}};
  COLS.forEach(function(c){out.collections[c]=readCol(c)});
  var d=new Date(),ds=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  download('Knivverksted-backup-'+ds+'.json',new Blob([JSON.stringify(out,null,1)],{type:'application/json'}));
  try{localStorage.setItem('kv_lastbackup',String(Date.now()))}catch(e){}
  toast('Sikkerhetskopi lastet ned ('+count()+' design)');updateBackupHint();
}
function restore(file){
  var r=new FileReader();
  r.onload=function(){
    try{
      var o=JSON.parse(r.result);if(!o||o.app!=='knivverksted'||!o.collections)throw 0;
      var added=0,updated=0;
      COLS.forEach(function(c){var inc=o.collections[c];if(!inc)return;var cur=readCol(c);
        Object.keys(inc).forEach(function(id){var d=inc[id];if(!d||typeof d!=='object')return;
          if(!cur[id]){cur[id]=d;added++}else if((d.updated||0)>(cur[id].updated||0)){cur[id]=d;updated++}});
        writeCol(c,cur)});
      toast('Gjenopprettet: '+added+' nye'+(updated?', '+updated+' oppdatert':'')+'. Ingenting ble slettet.');
    }catch(e){toast(e&&e.code==='quota_exceeded'?'Lagringen er full.':'Filen er ikke en Knivverksted-sikkerhetskopi.')}
  };
  r.readAsText(file);
}
function shareLink(){
  var t=activeTab(),raw=localStorage.getItem(DRAFT[t]),P=null;
  try{P=JSON.parse(raw||'null').P}catch(e){}
  if(!P){toast('Endre eller åpne et design først');return}
  var url=location.origin+location.pathname+'#d='+t+'.'+b64enc(JSON.stringify(P));
  var title='Knivverksted: '+(P.name||TABNAME[t]);
  if(navigator.share){navigator.share({title:title,url:url}).catch(function(){});return}
  (navigator.clipboard?navigator.clipboard.writeText(url):Promise.reject()).then(function(){toast('Lenken er kopiert')},function(){prompt('Kopier lenken:',url)});
}
function updateBackupHint(){
  var el=document.getElementById('kvBackupHint');if(!el)return;
  var lb=+localStorage.getItem('kv_lastbackup')||0,lc=+localStorage.getItem('kv_lastchange')||0,n=count();
  if(!n){el.textContent='';return}
  if(!lb)el.textContent='Ikke tatt sikkerhetskopi ennå';
  else if(lc>lb&&Date.now()-lb>7*864e5)el.textContent='Over en uke siden siste sikkerhetskopi';
  else el.textContent='';
}

document.addEventListener('DOMContentLoaded',function(){
  var header=document.querySelector('header');if(!header)return;
  var bar=document.createElement('div');bar.className='toolbar kvtools';
  bar.innerHTML='<span class="kvhint" id="kvBackupHint"></span>'+
    '<button type="button" id="kvShare" title="Lag en lenke som åpner designet du ser på nå">Del lenke</button>'+
    '<button type="button" id="kvBackup" title="Last ned alle lagrede design som én fil">Sikkerhetskopi</button>'+
    '<button type="button" id="kvRestore" title="Hent inn design fra en sikkerhetskopi">Gjenopprett</button>'+
    '<button type="button" id="kvInstall" hidden>Installer app</button>'+
    '<input type="file" id="kvFile" accept=".json,application/json" hidden>';
  header.appendChild(bar);
  var st=document.createElement('style');
  st.textContent='.kvtools{justify-content:flex-end}.kvhint{font-size:12px;color:var(--warn)}';
  document.head.appendChild(st);
  document.getElementById('kvShare').addEventListener('click',shareLink);
  document.getElementById('kvBackup').addEventListener('click',backup);
  var fi=document.getElementById('kvFile');
  document.getElementById('kvRestore').addEventListener('click',function(){fi.value='';fi.click()});
  fi.addEventListener('change',function(){if(fi.files[0])restore(fi.files[0])});
  updateBackupHint();
  if(sharedMsg)setTimeout(function(){toast(sharedMsg)},600);

  /* installasjon */
  var deferred=null,ib=document.getElementById('kvInstall');
  var standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();deferred=e;ib.hidden=false});
  var ios=/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  if(ios&&!standalone)ib.hidden=false;
  ib.addEventListener('click',function(){
    if(deferred){deferred.prompt();deferred.userChoice.finally(function(){deferred=null;ib.hidden=true});return}
    toast('Trykk Del-knappen i Safari og velg «Legg til på Hjem-skjerm»');
  });
  window.addEventListener('appinstalled',function(){ib.hidden=true});
});

if('serviceWorker' in navigator&&location.protocol==='https:'){
  window.addEventListener('load',function(){navigator.serviceWorker.register('sw.js').catch(function(){})});
}
})();

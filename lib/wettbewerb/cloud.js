/* Online-Betrieb: Spielstände liegen in einer Redis-Datenbank, die Spielleitung braucht ein Passwort.
   Gerechnet wird weiter in server.js. redis(befehle) führt mehrere Befehle aus und liefert ihre Ergebnisse. */
'use strict';
const crypto=require('crypto'), zlib=require('zlib');
const S=require('./server.js');

const TAGE=30*24*3600;               /* danach löscht die Datenbank ein Spiel von selbst */
const NUR_LESEN=new Set(['status','h_status','h_als']);
const merker={geaendert:false}; S.setzeExtern(merker);
const cache=new Map();               /* code -> {v, text} */

const packen=o=>zlib.gzipSync(JSON.stringify(o)).toString('base64');
const auspacken=s=>zlib.gunzipSync(Buffer.from(s,'base64')).toString('utf8');
const leeren=()=>Object.keys(S.LOBBYS).forEach(k=>delete S.LOBBYS[k]);
const warte=ms=>new Promise(r=>setTimeout(r,ms));
const fehler=m=>new S.Fehler(m);

async function laden(redis,code){
  const [v]=await redis([['GET','kwt:v:'+code]]);
  if(v==null) return null;
  let c=cache.get(code);
  if(!c||c.v!==String(v)){
    const [roh]=await redis([['GET','kwt:l:'+code]]);
    if(roh==null) return null;
    c={v:String(v), text:auspacken(roh)}; cache.set(code,c);
    if(cache.size>50) cache.delete(cache.keys().next().value);
  }
  return c.text;
}
/* Genau diese eine Runde in den Server legen und die Aktion ohne Unterbrechung ausführen */
function rechne(body,code,text,lehrer){
  leeren(); if(text) S.LOBBYS[code]=JSON.parse(text);
  merker.geaendert=false;
  const antwort=S.aktion(body,lehrer);
  return {antwort, neu:merker.geaendert&&S.LOBBYS[code]?packen(S.LOBBYS[code]):null};
}
const schreiben=(redis,code,paket)=>redis([['SET','kwt:l:'+code,paket,'EX',TAGE],['SET','kwt:v:'+code,crypto.randomUUID(),'EX',TAGE]],true);

async function passwortPruefen(redis,pw,soll,ip){
  if(!soll) return; /* ohne LEHRER_PASSWORT: Räume ohne Anmeldung */
  if(soll.length<8) throw fehler('Das Lehrerpasswort (LEHRER_PASSWORT) braucht mindestens 8 Zeichen.');
  const key='kwt:fehl:'+ip;
  const [n]=await redis([['GET',key]]);
  if(+n>=10) throw fehler('Zu viele falsche Versuche. Bitte in 15 Minuten noch einmal.');
  const h=x=>crypto.createHash('sha256').update(String(x)).digest();
  if(!crypto.timingSafeEqual(h(pw||''),h(soll))){ await redis([['INCR',key],['EXPIRE',key,900]]); throw fehler('Das Lehrerpasswort ist falsch.'); }
}

async function behandeln(body,{redis,passwort,ip}){
  const a=String(body.a||'');
  if(a==='info') return {adressen:[], port:443, lokal:false, online:true, passwort:!!passwort};
  if(a==='anmelden'){ await passwortPruefen(redis,body.pw,passwort,ip); return {ok:true}; }
  if(a==='spiele'){
    await passwortPruefen(redis,body.pw,passwort,ip);
    const [codes]=await redis([['ZREVRANGE','kwt:index',0,7]]);
    const texte=[]; for(const c of codes||[]){ const t=await laden(redis,c); if(t) texte.push([c,t]); }
    leeren(); texte.forEach(([c,t])=>S.LOBBYS[c]=JSON.parse(t));
    return S.aktion(body,true);
  }
  if(a==='neu'){
    await passwortPruefen(redis,body.pw,passwort,ip);
    for(let i=0;i<5;i++){
      leeren(); const antwort=S.aktion(body,true), code=antwort.code, L=S.LOBBYS[code];
      const [frei]=await redis([['SET','kwt:l:'+code,packen(L),'EX',TAGE,'NX']]);
      if(!frei) continue;
      await redis([['SET','kwt:v:'+code,crypto.randomUUID(),'EX',TAGE],['ZADD','kwt:index',L.erstellt,code],['ZREMRANGEBYRANK','kwt:index',0,-51]]);
      return antwort;
    }
    throw fehler('Es konnte keine Runde angelegt werden. Bitte noch einmal.');
  }
  const code=String(body.code||'').trim().toUpperCase().slice(0,8);
  if(!/^[A-Z]{4}$/.test(code)) throw fehler('Diese Runde gibt es nicht. Prüfe den Code.');
  if(NUR_LESEN.has(a)) return rechne(body,code,await laden(redis,code),false).antwort;
  /* Ändernde Aktionen nacheinander: sonst überschreiben sich zwei Teams gegenseitig */
  const sperre='kwt:s:'+code, marke=crypto.randomUUID();
  let meine=false;
  for(let i=0;i<150&&!meine;i++){ const [ok]=await redis([['SET',sperre,marke,'NX','PX',8000]]); meine=!!ok; if(!meine) await warte(30+Math.random()*50); }
  if(!meine) throw fehler('Gerade ist viel los. Bitte noch einmal klicken.');
  try{
    const {antwort,neu}=rechne(body,code,await laden(redis,code),false);
    if(neu) await schreiben(redis,code,neu);
    return antwort;
  } finally {
    await redis([['EVAL',"if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0",1,sperre,marke]]);
  }
}

/* Anbindung an die Redis-Datenbank über ihre Web-Schnittstelle */
function upstash(url,token){
  return async(befehle,zusammen)=>{
    const r=await fetch(url.replace(/\/$/,'')+(zusammen?'/multi-exec':'/pipeline'),{method:'POST', headers:{Authorization:'Bearer '+token}, body:JSON.stringify(befehle)});
    const j=await r.json();
    if(!r.ok||!Array.isArray(j)||j.some(x=>x.error)) throw new Error('Datenbank: '+JSON.stringify(j).slice(0,200));
    return j.map(x=>x.result);
  };
}
module.exports={behandeln, upstash, Fehler:S.Fehler};

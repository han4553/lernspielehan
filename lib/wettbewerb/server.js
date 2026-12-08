/* Wettbewerbs-Server für die Kampagnen-Werkstatt. Ohne Zusatzpakete: node server.js
   Er liefert die App aus, verwaltet Lobby, Teams und Rollen und rechnet die Marktsimulation. */
'use strict';
const VH=require('./verhandlung.js');
const SZ=require('./spezial.js');
const zlib=require('zlib'); let seite=null;
const http=require('http'), fs=require('fs'), path=require('path'), os=require('os'), vm=require('vm'), crypto=require('crypto');
const PORT=+(process.env.PORT||8080), HOST=process.env.HOST||'0.0.0.0';
const APP=path.join(__dirname,'index.html'), SPEICHER=path.join(__dirname,'spielstand.json');

const ctx={}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname,'marktdaten.js'),'utf8')+'\n;this.MARKT=MARKT;',ctx);
const MARKT=ctx.MARKT;

/* ---------- Spielregeln ---------- */
const ROLLEN={leitung:'Teamleitung', werbung:'Marketing & Werbung', vertrieb:'Preis & Vertrieb', produkt:'Produkt & Einkauf', controlling:'Controlling & Marktforschung'};
const abgelaufen=L=>!!L.timer && Date.now()>L.timer;
const FELDER={produkt:['version','qualitaet','menge','design'], vertrieb:['preis','kanal','vertreter','vtyp','rabatt'], werbung:['ziel','so','on','pl','inf','sa','tv','star','slogan','plakat','broschuere','insta'], controlling:['forschung'], leitung:['krise','strategie','chance']};
const VERSION={basis:{kosten:1,q:0,m:null,entw:0,bild:0}, oeko:{kosten:1.17,q:.5,m:'E',entw:8000,bild:8}, funk:{kosten:1.28,q:1,m:'Q',entw:14000,bild:5}, design:{kosten:1.09,q:.2,m:'S',entw:6000,bild:4}, spar:{kosten:.78,q:-2,m:'P',entw:3000,bild:-8}};
const WERBUNG={so:[0,1500,4000,9000], on:[0,2000,5000,11000], pl:[0,3000,7000,14000], inf:[0,2500,6000,13000], sa:[0,1500,4000,8000], tv:[0,9000,20000,36000]};
const FIT={so:{so:1,inf:.75,on:.55,pl:.25,sa:.3}, pl:{pl:1,sa:.5,on:.4,so:.25,inf:.2}, inf:{inf:1,so:.75,on:.45,pl:.2,sa:.3}, on:{on:1,so:.55,inf:.45,pl:.35,sa:.2}, sa:{sa:1,pl:.55,so:.4,inf:.3,on:.2}};
const TVFIT={pl:.85,sa:.55,on:.5,so:.4,inf:.35};
const STAR={keiner:{fee:0,kraft:0,m:''}, micro:{fee:1500,kraft:2500,m:'EQ'}, creator:{fee:6000,kraft:8000,m:'PS'}, sport:{fee:12000,kraft:14000,m:'QE'}, kult:{fee:16000,kraft:18000,m:'SP'}, pop:{fee:25000,kraft:26000,m:'S'}};
const KANAL={disc:{von:.6,bis:.92,abzug:.30,dist:1.25,fix:1000}, fach:{von:.88,bis:1.6,abzug:.32,dist:.95,fix:1500}, markt:{von:.7,bis:1.2,abzug:.22,dist:1,fix:800}, shop:{von:.88,bis:1.6,abzug:.12,dist:.72,fix:2800}};
const AD={reisende:{fix:6000,prov:.01}, hv:{fix:750,prov:.07}};
const FORSCHUNG={keine:{fee:0,u:.35}, umfrage:{fee:1500,u:.18}, studie:{fee:6000,u:.07}};
const QUARTALSBUDGET=45000;
/* Tutorial: ab welchem Quartal ein Feld freigeschaltet ist */
/* Je Runde genau eine neue Facette */
/* Ablauf: 1 Situationsanalyse · 2 Marktforschung · 3 Strategie · 4 Produktdesign · 5 Preis & Menge · 6 Werbung · 7 Instagram · 8 Vertrieb & Kalkulation · 9 Werbemittel & Promi */
const STUFEN={krise:1, forschung:2, ziel:3,version:3,strategie:3, kanal:3,preis:3, design:4,qualitaet:4, menge:5,rabatt:5,chance:5, so:6,on:6,pl:6,inf:6,sa:6,tv:6,slogan:6, insta:7, vertreter:8,vtyp:8,kalk:8, plakat:9,broschuere:9,star:9, quiz:99};
const frei=(L,f)=>!L.tutorial || L.quartal>=(STUFEN[f]||1);
/* Wie gut habt ihr die neue Facette dieser Runde gelöst? 0 bis 10 Punkte */
function facettePunkte(L,t,x){
  const d=x.d, m=L.m, motiv=m.g[d.ziel][2];
  const passtWunsch=eigenschaften(d.design).includes(L.trends[x.q]);
  const geschmackG=m.g.reduce((a,g)=>a+g[0]/100*VH.mkGeschmack(g[2],d.design).f,0);
  const werbewege=Object.keys(WERBUNG).filter(k=>d[k]>0);
  const verfuegbar=x.absatz+x.lager, rest=verfuegbar?x.lager/verfuegbar:0, aus=x.nachfrage>x.absatz;
  const alt=[
    ()=>(d.design?3:0)+(passtWunsch?4:0)+(geschmackG>1.03?3:geschmackG>=1?2:0),
    ()=>(d.forschung!=='keine'?6:0)+(passtWunsch?4:0),
    ()=>(x.gewinn>0?4:0)+(rest<.15?3:rest<.35?1:0)+(!aus?3:1),
    ()=>(d.slogan.trim().split(/\s+/).filter(Boolean).length>=3?3:0)+(werbewege.includes(m.g[d.ziel][3])?5:0)+(werbewege.length>0&&werbewege.length<=3?2:0),
    ()=>(d.insta?4:0)+(d.insta&&d.so>0?4:0)+(d.insta&&/#?(anzeige|werbung)/i.test(d.insta.text)?2:0),
    ()=>(t.kalk&&t.kalk.q===x.q?t.kalk.richtig.filter(Boolean).length*3:0)+(x.gewinn>0?1:0),
    ()=>(d.preis>=KANAL[d.kanal].von&&d.preis<=KANAL[d.kanal].bis?4:0)+(Math.abs(d.vertreter-3)<=0?6:Math.abs(d.vertreter-3)===1?4:d.vertreter?2:0),
    ()=>(d.plakat?3:0)+(d.plakat&&d.pl>0?2:0)+(d.broschuere&&d.broschuere.beweis&&d.broschuere.aktion?3:0)+(d.broschuere&&(d.sa>0||d.vertreter>0)?2:0),
    ()=>(d.star!=='keiner'?4:0)+(d.star!=='keiner'&&STAR[d.star].m.includes(motiv)?4:0)+(x.gewinn>0?2:0)
  ];
  const auf=q=>aufgabePunkte(t,q);
  const werte=[()=>auf(1), ()=>Math.round(auf(2)*.6)+(d.forschung!=='keine'?4:0), ()=>auf(3), alt[0], alt[2], alt[3], alt[4], ()=>Math.round((alt[6]()+alt[5]())/2), ()=>Math.round((alt[7]()+alt[8]())/2)];
  const i=(x.q-1)<werte.length?x.q-1:[3,4,5,6,7,8][(x.q-10)%6];
  if(t.ki!=null && [0,1,2,6,7,8].includes(i)) return 3+Math.floor(Math.random()*5); /* Computer-Teams schreiben, malen und rechnen nicht selbst */
  return Math.min(10,werte[i]());
}
const KRISEN={
  gesund:{id:'gesund', t:'☣️ Dein Produkt gefährdet die Gesundheit', s:'Ein Labor findet bei eurem Produkt einen gefährlichen Fehler. Noch weiß es die Öffentlichkeit nicht.',
     o:[['Sofort Verkaufsstopp, öffentlich warnen, zurückrufen',{kosten:12000,absatz:.9,bild:8}],['Still aus den Regalen nehmen, nicht warnen',{kosten:8000,absatz:.85,bild:-10,leck:true}],['Weiterverkaufen und erst prüfen lassen',{kosten:30000,absatz:.5,bild:-32}]]},
  kinder:{id:'kinder', t:'🧒 Kinderarbeit bei einem Zulieferer', s:'Eine Journalistin zeigt Fotos: Bei einem Zulieferer arbeiten Kinder. Der Bericht erscheint bald.',
     o:[['Abhilfeplan: Schule, Ausgleich für Familien, unabhängige Kontrollen',{kosten:8000,stueck:1.05,bild:9}],['Zulieferer sofort kündigen und teurer wechseln',{kosten:3000,stueck:1.12,bild:2}],['„Davon wussten wir nichts“ und abwarten',{kosten:6000,absatz:.72,bild:-24}]]},
  lieferant:{id:'lieferant', t:'🚚 Der Lieferant wird 15 % teurer', s:'Euer Zulieferer erhöht die Preise.',
     o:[['Langfristigen Vertrag verhandeln (Gebühr, kleinerer Aufschlag)',{kosten:5000,stueck:1.06}],['Billigeres Material verwenden',{stueck:.97,bild:-12,absatz:.93}],['Mehrkosten einfach tragen',{stueck:1.15,bild:2}]]},
  recht:{id:'recht', t:'⚖️ Abmahnung wegen Schleichwerbung', s:'Ein bezahlter Beitrag über euer Produkt war nicht als Werbung gekennzeichnet.',
     o:[['Kennzeichnen, offen erklären, Abmahnung prüfen lassen',{kosten:2000,bild:4}],['Beitrag still löschen',{kosten:4000,bild:-8,absatz:.94}],['Ignorieren',{kosten:9000,bild:-18,absatz:.87}]]}
};
const kriseJetzt=L=>KRISEN[L.plan[L.quartal]]||null;
const UNFAIR={gesund:[1,2], kinder:[2], lieferant:[], recht:[2]};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const rund=v=>Math.round(v);

function standardEntscheidung(){ return {version:'basis', qualitaet:0, menge:0, preis:1, kanal:'markt', vertreter:0, vtyp:'hv', rabatt:0, ziel:0, so:1, on:1, pl:0, inf:0, sa:0, tv:0, star:'keiner', slogan:'', forschung:'keine', krise:null, strategie:'', design:null, honorar:1, plakat:null, broschuere:null, sterne:0, chance:null, insta:null}; }
const skala=L=>clamp(L.m.v/25,.5,1.4);
const werbekosten=(d,s)=>Object.keys(WERBUNG).reduce((a,k)=>a+WERBUNG[k][d[k]]*s,0);
function ausgaben(L,d){ const s=skala(L); return rund(werbekosten(d,s)+STAR[d.star].fee*s*(d.honorar||1)+FORSCHUNG[d.forschung].fee*s+d.vertreter*AD[d.vtyp].fix*s); }
const stueckkosten=(L,t,d)=>L.produkt.preis*L.m.k*VERSION[d.version].kosten*(1+.05*d.qualitaet)*t.stueckFaktor*designKosten(d.design);
function startMenge(L){ const m=L.m; return rund(m.v*1e6/L.produkt.preis/4*.06/10)*10||10; }

/* Wie anziehend ist ein Angebot für eine Kundengruppe? */
function anziehung(L,t,d,s){
  const m=L.m, [, sens, motiv]=m.g[s], v=VERSION[d.version], c=KANAL[d.kanal];
  const preisF=d.preis*(1-(L.quartal%4===0?d.rabatt/100:d.rabatt/250));
  /* Klare Positionierung: Wer seinen Strategie-Auftrag konsequent umsetzt, gewinnt die passende Kundschaft */
  const klar=t&&t.szen&&strategiePunkte(L,t,d)>=4;
  const premiumKunde=klar&&t.szen==='premium'&&sens<=1;
  const preis=Math.exp(-[0,1.6,2.6,3.8][sens]*(premiumKunde?.3:1)*(preisF-1));
  const pos=!klar?1:t.szen==='billig'?(sens>=2?1.35:1):t.szen==='premium'?(sens<=1?1.5:.9):(s===m.g.reduce((b,g,i)=>g[0]>m.g[b][0]?i:b,0)?1.15:1);
  const passt=v.m===motiv?1.45:v.m==='P'?(sens===3?1.15:.8):1;
  let dist=c.dist; if(d.preis>c.bis+.001) dist*=.6; if(d.preis<c.von-.001) dist*=.85;
  const deckung=Math.min(1,d.vertreter/3); dist*=1+(d.kanal==='fach'||d.kanal==='disc'?.25:.04)*Math.pow(deckung,.8)*(d.vtyp==='hv'?1.05:1);
  return t.bekannt[s]*dist*preis*passt*pos*(1+.08*(d.qualitaet+v.q))*(.4+t.bild/100)*(s===d.ziel?1:.75)*designWirkung(L,d)*materialWirkung(d)*geschmack(L,motiv,d);
}
function neueBekanntheit(L,t,d){
  const m=L.m;
  return m.g.map((g,s)=>{
    const weg=g[3], star=STAR[d.star];
    let kraft=Object.keys(WERBUNG).reduce((a,k)=>{ const c=WERBUNG[k][d[k]]; const fit=k==='tv'?TVFIT[weg]*(d.tv>=3?1.15:d.tv===2?.85:.4):FIT[weg][k]; return a+12000*(1-Math.exp(-c*fit/12000)); },0);
    kraft+=star.kraft*(star.m.includes(g[2])?1:.3);
    const woerter=d.slogan.trim().split(/\s+/).filter(Boolean).length; if(woerter>=3&&woerter<=8) kraft*=1.06;
    const alt=t.bekannt[s]*.65;
    return clamp(alt+(1-alt)*(1-Math.exp(-kraft*(s===d.ziel?1:.45)/22000)),.04,.95);
  });
}

/* ---------- Kundenwünsche: wechseln je Quartal, Teams reagieren mit dem 3D-Editor ---------- */
const TRENDS={
  schlank:{t:'schlankere Form', s:[['nele','Das aktuelle Design ist mir viel zu klobig. Schmaler wäre schön!'],['samir','Passt kaum in meine Tasche. Weniger Breite, bitte.']]},
  gross:{t:'größere Ausführung', s:[['ayse','Für uns ist das viel zu schnell leer und zu klein. Ich will mehr Inhalt!'],['marco','Gebt mir die XL-Version, ich brauche mehr davon.']]},
  kompakt:{t:'kompakte, kleine Ausführung', s:[['hilde','Meine Handtasche ist klein. Das Ding sollte es auch sein.'],['kevin','Klein und leicht, damit ich es immer dabeihabe.']]},
  natur:{t:'natürliche Materialien (Holz, Kork, Karton, Stoff, Leder)', s:[['lea','Schon wieder nur Plastik? Ich will etwas Natürliches in der Hand haben.'],['hilde','Früher war vieles aus Holz und Kork. Das hatte Charme.']]},
  edel:{t:'edle Materialien (Metall, Chrom, Glas, Carbon)', s:[['samir','Wenn schon, dann soll es hochwertig glänzen. Metall oder Glas!'],['brandt','Für mein Geld will ich etwas, das nicht billig wirkt.']]},
  bunt:{t:'kräftige Farben', s:[['nele','Alles so grau hier. Wo sind die Farben?'],['kevin','Ich will was Knalliges, das man sofort sieht.']]},
  individuell:{t:'ein Schriftzug als Erkennungszeichen', s:[['ayse','Bei uns verwechseln alle ihre Sachen. Ein deutlicher Schriftzug wäre toll.'],['marco','Ich trage gern Marken, die man lesen kann.']]}
};
const eigenschaften=g=>VH.mkEigenschaften(g);
const geschmack=(L,motiv,d)=>VH.mkGeschmack(motiv,d.design).f;
const designKosten=g=>VH.mkKosten(g);
/* Werbemittel wirken nur, wenn sie auch verbreitet werden */
function materialWirkung(d){
  let f=1;
  if(d.plakat && d.pl>0) f*=1.03+.02*(d.sterne||0);
  if(d.insta && d.so>0) f*=1.05;
  const b=d.broschuere;
  if(b && b.titel && b.problem && b.loesung && b.beweis && b.aktion && (d.sa>0||d.vertreter>0)) f*=1.04;
  return f;
}
function designWirkung(L,d){
  const e=eigenschaften(d.design), w=L.trends[L.quartal];
  if(e.includes(w)) return 1.25;
  if((w==='gross'&&e.includes('kompakt'))||((w==='kompakt'||w==='schlank')&&e.includes('gross'))) return .88;
  return 1;
}
function trendNamenFuer(los){ const ok=VH.MK_ERLAUBT[(los-1)%20], hat=l=>ok.some(x=>l.includes(x)); return Object.keys(TRENDS).filter(k=>k==='natur'?hat(['holz','kork','karton','stoff','leder']):k==='edel'?hat(['metall','chrom','glas','carbon','leder']):true); }
function trendStimmen(L,q){ const w=TRENDS[L.trends[q]]; return w?w.s.map(([p,text])=>({p,text})):[]; }
function stimmenZu(L,teams){
  const S=[];
  teams.forEach(t=>{ const d=t.verlauf[t.verlauf.length-1].d, e=eigenschaften(d.design);
    if(e.includes(L.trends[L.quartal])) S.push({p:'nele', text:`${t.name} hat verstanden, was wir wollen. Gekauft!`});
    else if(d.preis>=1.25) S.push({p:'brandt', text:`Bei ${t.name} muss man ja erst sparen gehen.`});
    else if(d.preis<=.85) S.push({p:'kevin', text:`${t.name} ist richtig günstig. Läuft!`});
    else if(d.version==='oeko') S.push({p:'lea', text:`Die Öko-Version von ${t.name} finde ich gut.`});
    else if(d.tv>=2) S.push({p:'hilde', text:`Den Spot von ${t.name} sehe ich jeden Abend.`});
    else if(!Object.keys(WERBUNG).some(k=>d[k])) S.push({p:'samir', text:`${t.name}? Noch nie gehört.`});
    else S.push({p:'ayse', text:`${t.name} habe ich ausprobiert. Ganz okay, aber da geht noch was.`});
    if(t.jetzt.krise && t.jetzt.bild<0) S.push({p:'marco', text:`Wie ${t.name} mit dem Problem umgeht, geht gar nicht.`});
  });
  return S.slice(0,8);
}

/* ---------- Computergegner ---------- */
function botStart(L){
  const m=L.m;
  const idx=[0,1,2].sort((a,b)=>m.c[a][1]-m.c[b][1]);
  const bots=m.c.map((c,i)=>({name:c[0], basis:c[1], anteil0:c[2], preis:c[1], werbung:1, motiv:null, typ:i===idx[0]?'billig':i===idx[2]?'innovativ':'fuehrer'}));
  bots.push({name:'Kopierwerk GmbH', typ:'kopierer', basis:1, anteil0:6, preis:1, werbung:1, motiv:null, vorbild:null});
  return bots;
}
function botsReagieren(L){
  const st={leicht:.6,mittel:1,schwer:1.5}[L.staerke], news=[], teams=Object.values(L.teams);
  const letzte=teams.map(t=>t.verlauf[t.verlauf.length-1]).filter(Boolean);
  if(!letzte.length) return news;
  const mittel=f=>letzte.reduce((a,x)=>a+f(x),0)/letzte.length;
  const pMittel=mittel(x=>x.d.preis*(1-x.d.rabatt/250)), pMin=Math.min(...letzte.map(x=>x.d.preis)), wMittel=mittel(x=>x.werbung/skala(L));
  const beste=letzte.slice().sort((a,b)=>b.anteil-a.anteil)[0], besterGewinn=letzte.slice().sort((a,b)=>b.gewinn-a.gewinn)[0];
  L.bots.forEach(b=>{
    const alt={preis:b.preis, werbung:b.werbung, motiv:b.motiv};
    if(b.typ==='billig'){
      const druck=Math.max(0,.97-pMittel)+Math.max(0,.85-pMin)*.5;
      b.preis=b.basis*clamp(1-druck*.8*st,.78,1);
      if(b.preis<alt.preis-.005) news.push(`📉 ${b.name} unterbietet die Teams und senkt den Preis.`);
    } else if(b.typ==='fuehrer'){
      b.werbung=1+(wMittel>12000?.18*st:0)+(beste.anteil>9?.18*st:0);
      b.preis=b.basis*(beste.anteil>12?1-.07*st:1);
      if(b.werbung>alt.werbung+.01) news.push(`📣 ${b.name} verteidigt seine Stellung mit deutlich mehr Werbung.`);
      if(b.preis<alt.preis-.005) news.push(`🏷️ ${b.name} startet Rabattaktionen.`);
    } else if(b.typ==='innovativ'){
      b.motiv=VERSION[beste.d.version].m;
      if(b.motiv && b.motiv!==alt.motiv) news.push(`💡 ${b.name} bringt selbst eine Variante für „${ctx_motiv(b.motiv)}“ heraus.`);
    } else {
      const d=besterGewinn.d;
      b.vorbild={version:d.version, preis:d.preis*(1-.04*st), kanal:d.kanal, ziel:d.ziel, kraft:.6*st+.2};
      b.preis=b.vorbild.preis; b.motiv=VERSION[d.version].m;
      news.push(`🪞 ${b.name} kopiert die erfolgreichste Strategie des letzten Quartals und bietet etwas günstiger an.`);
    }
  });
  return news;
}
const ctx_motiv=m=>({P:'günstigen Preis',Q:'Qualität & Funktion',E:'Nachhaltigkeit',S:'Design & Trend'}[m]);
function botAnziehung(L,b,s){
  const m=L.m, [, sens, motiv, weg]=m.g[s], st={leicht:.6,mittel:1,schwer:1.5}[L.staerke];
  if(b.typ==='kopierer'){
    const v=b.vorbild; if(!v) return .12;
    const passt=VERSION[v.version].m===motiv?1.4:1;
    return .42*v.kraft*Math.exp(-[0,1.6,2.6,3.8][sens]*(v.preis-1))*passt*(s===v.ziel?1.2:.8);
  }
  const preis=Math.exp(-[0,1.6,2.6,3.8][sens]*(b.preis/b.basis-1));
  const passt=b.motiv===motiv?1+.22*st:1;
  return b.anteil0/100*4*preis*passt*Math.pow(b.werbung,.7);
}

/* ---------- Ein Quartal auswerten ---------- */
/* Kalkulationsaufgabe mit den eigenen Zahlen des Teams */
function kalkWerte(L,t){
  const d=t.d, c=KANAL[d.kanal], mw=1+L.m.mw/100, k=Math.round(stueckkosten(L,t,d)*100)/100, preis=Math.round(L.produkt.preis*d.preis*100)/100, fix=rund((5000+c.fix)*skala(L)+ausgaben(L,d));
  const db=preis/mw*(1-c.abzug)-k;
  return {gegeben:{kosten:k, abzug:rund(c.abzug*100), mw:L.m.mw, preis, fix}, loesung:[k/(1-c.abzug)*mw, db, db>0?fix/db:0]};
}
function kalkAnsicht(L,t){
  const w=kalkWerte(L,t), s=t.kalk&&t.kalk.q===L.quartal?t.kalk:null;
  return {gegeben:w.gegeben, richtig:s?s.richtig:null, versuche:s?s.versuche:0, antworten:s?s.antworten:null, loesung:s&&(s.versuche>=3||s.richtig.every(Boolean))?w.loesung.map(x=>Math.round(x*100)/100):null};
}
/* Spielstand als Kopie merken und wiederherstellen */
const abbild=L=>JSON.stringify(Object.assign({},L,{sicherung:undefined, rundenStart:undefined}));
function zuruecksetzenAuf(L,stand){ const alt=JSON.parse(stand), behalten={sicherung:L.sicherung, rundenStart:L.rundenStart, hk:L.hk}; Object.keys(L).forEach(k=>delete L[k]); Object.assign(L,alt,behalten); if(L.phase==='spiel'){ L.frist=Date.now()+L.minuten*60000; L.pause=0; L.timer=0; } }
function sortimentSetzen(L){
  if(!L.sortiment) return false;
  const e=L.sortiment[Math.floor((L.quartal-1)/3)%L.sortiment.length]; if(e.los===L.los) return false;
  L.los=e.los; L.produkt=e.produkt; L.m=e.m; L.bots=botStart(L);
  const moeglich=trendNamenFuer(L.los); for(let q=L.quartal;q<=L.quartale;q++) L.trends[q]=moeglich[(q*3+L.los)%moeglich.length];
  Object.values(L.teams).forEach(t=>{ Object.assign(t.d,{design:null, plakat:null, broschuere:null, insta:null, slogan:'', preis:1, version:'basis', qualitaet:0, ziel:0, menge:startMenge(L), sterne:0}); t.letzteVersion='basis'; });
  return true;
}
const chanceVon=q=>SZ.CHANCEN[(q-1)%SZ.CHANCEN.length];
/* Teamarbeit: 3 Punkte, wenn jede Person etwas beigetragen hat (KI-Teams zählen als eingespielt) */
function teamPunkte(t,q){ if(t.ki!=null) return 2; if(q<=3) return Object.keys(ROLLEN).every(r=>t.auf&&t.auf[q]&&t.auf[q][r])?3:1; return t.abgegeben?3:1; }
/* Gleiche Ausgangslage für alle in jeder Runde; gesammelte Punkte bleiben */
function neueRunde(t){ t.bild=50; t.bekannt=[.08,.08,.08]; t.lager=0; t.lagerwert=0; t.stueckFaktor=1; t.verstoss=false; t.verstossGezaehlt=false; t.d.star='keiner'; t.d.honorar=1; t.verh=null; }
function punkteSumme(t){
  const s={facette:0, design:0, strategie:0, anteil:0, gewinn:0, bild:0, quiz:0, team:0, gesamt:0};
  t.verlauf.forEach(v=>Object.keys(s).forEach(k=>s[k]+=(v.punkte||{})[k]||0));
  if(t.quizRunde && !t.verlauf.some(v=>v.q===t.quizRunde)){ s.quiz+=t.quizZuletzt; s.gesamt+=t.quizZuletzt; } /* laufende Runde zählt sofort */
  if(t.chalRunde && !t.verlauf.some(v=>v.q===t.chalRunde)){ s.design+=t.chalZuletzt; s.gesamt+=t.chalZuletzt; }
  t.punkte=s;
}
function quizGutschrift(L,t,punkte){ t.quizRunde=L.quartal; t.quizZuletzt=punkte; punkteSumme(t); }
function auswerten(L){
  const m=L.m, s=skala(L), q=L.quartal, teams=Object.values(L.teams);
  const news=botsReagieren(L);
  if(!frei(L,'menge')) teams.forEach(t=>{ const g=schaetzung(L,t); t.d.menge=Math.max(0,Math.round(((g.von+g.bis)/2-t.lager)/10)*10); });
  const lehrer=L.meldungen.filter(x=>x.q===q);
  const saison=[.9,.97,1,1.25][(q-1)%4]*lehrer.reduce((a,x)=>a*x.faktor,1);
  lehrer.forEach(x=>news.push('📢 '+x.text));
  if((q-1)%4===3) news.push('🎄 Weihnachtsgeschäft: Die Nachfrage steigt deutlich.');
  const krise=KRISEN[L.plan[q]];
  teams.forEach(t=>{
    const d=t.d, v=VERSION[d.version];
    t.jetzt={kosten:0, absatz:1, bild:0, text:[]};
    const chal=chalVon(L,t); if(chal&&chal.versuche.length){ t.jetzt.absatz*=1+.025*(chal.sterne-2); t.jetzt.text.push(`🌟 Design-Challenge: ${chal.sterne} Sterne, ${chal.sterne>2?'mehr':chal.sterne<2?'weniger':'gleich viele'} Käufer.`); }
    if(krise){ const wahl=d.krise??2, [titel,e]=krise.o[wahl]; t.jetzt.kosten+=(e.kosten||0)*s; t.jetzt.absatz*=e.absatz||1; t.jetzt.bild+=e.bild||0; t.stueckFaktor*=e.stueck||1;
      if(e.leck) t.leck=q+2; t.jetzt.text.push(`${krise.t}: ${titel}${d.krise==null?' (nicht entschieden)':''}`); if(UNFAIR[krise.id].includes(wahl)) t.verstoss=true; t.jetzt.krise={titel:krise.t, wahl:titel}; }
    if(frei(L,'chance')){ const c=chanceVon(q), wahl=d.chance??2, [titel,e]=c.o[wahl]; const wirke=w=>{ t.jetzt.kosten+=(w.kosten||0)*s; t.jetzt.absatz*=w.absatz||1; t.jetzt.bild+=w.bild||0; };
      wirke(e); if(e.unfair) t.verstoss=true;
      if(d.chance!=null) t.jetzt.text.push(`${c.t}: ${titel}`);
      if(wahl<2 && !e.unfair && c.plus.wenn(d)){ wirke(c.plus.e); t.jetzt.text.push('🔗 Bonus: '+c.plus.t); } }
    if(t.leck===q){ t.jetzt.bild-=20; t.jetzt.absatz*=.85; t.jetzt.text.push('📰 Es kommt heraus, dass ihr von der Gefahr wusstet und geschwiegen habt.'); }
    if(d.version!==t.letzteVersion){ t.jetzt.kosten+=v.entw*s*(t.szen==='kopie'?.3:1); t.letzteVersion=d.version; }
    const netto=L.produkt.preis*d.preis/(1+m.mw/100)*(1-KANAL[d.kanal].abzug);
    if(netto<stueckkosten(L,t,d)){ t.jetzt.bild-=3; t.jetzt.text.push('⚠️ Ihr verkauft unter euren Kosten. Das ruiniert die Kasse und kann unlauter sein.'); }
    const woerter=d.slogan.trim()?3:0;
    const ziel=45+d.qualitaet*6+v.bild+woerter-(d.rabatt>20?8:0)+(d.vtyp==='reisende'&&d.vertreter?3:0)+(t.szen==='kopie'?-6:0)+(t.szen&&strategiePunkte(L,t,d)>=4?(t.szen==='premium'?10:4):0);
    t.bild=clamp(t.bild+(ziel-t.bild)*.4+t.jetzt.bild,0,100);
    t.bekannt=neueBekanntheit(L,t,d);
    if(d.star==='pop' && Math.random()<.2){ t.bild=clamp(t.bild-10,0,100); t.jetzt.text.push('📰 Wirbel um den Werbevertrag: Viele Fans finden die Partnerschaft unpassend.'); }
  });
  const nachfrage=teams.map(()=>0); const botAbsatz=L.bots.map(()=>0); let gesamt=0;
  m.g.forEach((g,seg)=>{
    const n=m.v*1e6/L.produkt.preis/4*g[0]/100*Math.pow(1+m.w/100,q/4)*saison*(.93+Math.random()*.14);
    const at=teams.map(t=>anziehung(L,t,t.d,seg)), ab=L.bots.map(b=>botAnziehung(L,b,seg)), sonst=(100-m.c.reduce((a,c)=>a+c[2],0))/100*4;
    const summe=at.concat(ab).reduce((a,x)=>a+x,0)+sonst;
    at.forEach((a,i)=>nachfrage[i]+=n*a/summe); ab.forEach((a,i)=>botAbsatz[i]+=n*a/summe); gesamt+=n;
  });
  teams.forEach((t,i)=>{
    const d=t.d, c=KANAL[d.kanal], menge=d.menge, kost=stueckkosten(L,t,d);
    const will=rund(nachfrage[i]*t.jetzt.absatz);
    const lagerAlt=t.lager, wertAlt=t.lagerwert;
    const bestand=lagerAlt+menge, stueckwert=bestand?(wertAlt+menge*kost)/bestand:kost;
    const absatz=Math.min(will,bestand);
    t.lager=bestand-absatz; t.lagerwert=t.lager*stueckwert;
    const rabattAnteil=(q%4===0?d.rabatt/100:d.rabatt/250);
    const umsatz=absatz*L.produkt.preis*d.preis*(1-rabattAnteil)/(1+m.mw/100);
    const handel=umsatz*c.abzug, ware=absatz*stueckwert, lagerkosten=t.lager*stueckwert*.04;
    const werbung=werbekosten(d,s), star=STAR[d.star].fee*s*(d.honorar||1), forschung=FORSCHUNG[d.forschung].fee*s;
    const personal=d.vertreter*AD[d.vtyp].fix*s+(d.vertreter?umsatz*AD[d.vtyp].prov:0);
    const fix=(5000+c.fix)*s, sonder=t.jetzt.kosten;
    const abschreibung=t.lagerwert*.65; /* Restware verfällt am Rundenende: alle starten neu mit leerem Lager */
    const gewinn=umsatz-handel-ware-lagerkosten-werbung-star-forschung-personal-fix-sonder-abschreibung;
    t.summe+=gewinn;
    const anteil=absatz/gesamt*100;
    if(will>bestand) t.jetzt.text.push(`📦 Ausverkauft: ${rund(will-bestand)} Kaufwillige gingen zur Konkurrenz.`);
    if(t.lager>menge*.4 && t.lager>0) t.jetzt.text.push(`🏚️ ${rund(t.lager)} Stück liegen im Lager.`);
    t.verlauf.push({q, d:Object.assign({},d), werbung, nachfrage:will, absatz, anteil, umsatz, handel, ware, lagerkosten, star, forschung, personal, fix, sonder, abschreibung, gewinn, bild:rund(t.bild), bekannt:rund(t.bekannt[d.ziel]*100), lager:rund(t.lager), meldungen:t.jetzt.text});
    const eintrag=t.verlauf[t.verlauf.length-1];
    const unfairNeu=t.verstoss&&!t.verstossGezaehlt; if(unfairNeu) t.verstossGezaehlt=true;
    const chalX=chalVon(L,t);
    eintrag.punkte={facette:facettePunkte(L,t,eintrag), design:t.chalRunde===q?t.chalZuletzt:0, anteil:rund(6*clamp(anteil/10,0,1)), gewinn:rund(10*clamp(.5+gewinn/(2*40000*s),0,1)), bild:rund(8*clamp((t.bild-30)/40,0,1))-(unfairNeu?8:0), quiz:t.quizRunde===q?t.quizZuletzt:0, team:teamPunkte(t,q)};
    eintrag.punkte.strategie=strategiePunkte(L,t,d); eintrag.strategieCheck=strategieCheck(L,t,d);
    eintrag.punkte.gesamt=Math.max(0,eintrag.punkte.strategie+eintrag.punkte.design+eintrag.punkte.facette+eintrag.punkte.anteil+eintrag.punkte.gewinn+eintrag.punkte.bild+eintrag.punkte.quiz+eintrag.punkte.team);
    punkteSumme(t);
    eintrag.urteil=urteil(L,t,eintrag,{frei:f=>frei(L,f), stueck:kost, chal:chalX&&chalX.versuche.length?chalX.bestes:null, meldungen:t.jetzt.text, krise:t.jetzt.krise&&t.jetzt.krise.wahl, unfairKrise:!!(krise&&UNFAIR[krise.id].includes(d.krise??2))});
    t.abgegeben=false; t.d.krise=null; t.d.chance=null;
    neueRunde(t);
  });
  const markt=teams.map(t=>{ const x=t.verlauf[t.verlauf.length-1]; return {name:t.name, team:t.id, preis:L.produkt.preis*x.d.preis, anteil:x.anteil}; })
    .concat(L.bots.map((b,i)=>({name:b.name, bot:true, preis:L.produkt.preis*b.preis, anteil:botAbsatz[i]/gesamt*100})));
  markt.push({name:'Sonstige', bot:true, preis:null, anteil:Math.max(0,100-markt.reduce((a,x)=>a+x.anteil,0))});
  L.marktverlauf.push({q, los:L.los, markt, news, gesamt:rund(gesamt)});
  L.berichte[q]=Object.assign(bericht(L,q,teams,markt,news),{los:L.los, produkt:L.produkt, mkt:L.m});
  Object.values(L.teams).forEach(t=>{ delete t.entw; });
  if(q>=L.quartale) L.phase='ende'; else { L.quartal++; if(sortimentSetzen(L)){ L.berichte[q].neuesProdukt=L.produkt.n; L.berichte[q].wunsch=trendStimmen(L,L.quartal); } }
  L.show={nr:q, seite:0, aktiv:true}; L.timer=0;
  teams.forEach(t=>{ t.ok={}; });
}

/* Zeitungsbericht, Anzeigen und Rangliste für die Präsentation (nur Öffentliches) */
function bericht(L,q,teams,markt,news){
  const x=t=>t.verlauf[t.verlauf.length-1], nach=f=>teams.slice().sort((a,b)=>f(b)-f(a))[0];
  const anteil=nach(t=>x(t).anteil), gewinn=nach(t=>x(t).gewinn), billig=nach(t=>-x(t).d.preis), werbung=nach(t=>x(t).werbung), bild=nach(t=>x(t).bild);
  const artikel=[];
  artikel.push({h:`Team ${anteil.name} liegt vorn`, t:`Mit ${x(anteil).anteil.toFixed(1).replace('.',',')} % Marktanteil verkauft das Team in diesem Quartal am meisten unter den neuen Anbietern.`});
  artikel.push({h:x(gewinn).gewinn>=0?`Kasse klingelt bei ${gewinn.name}`:'Rote Zahlen für alle Neulinge', t:x(gewinn).gewinn>=0?`${gewinn.name} erzielt das beste Quartalsergebnis der Teams.`:'Kein Team schreibt in diesem Quartal Gewinn. Die Kosten sind höher als die Erlöse.'});
  if(teams.length>1) artikel.push({h:`Preisbrecher: ${billig.name}`, t:`Nirgends ist das Produkt unter den Teams günstiger.`});
  if(x(werbung).werbung>0) artikel.push({h:`${werbung.name} ist überall zu sehen`, t:'Kein anderes Team gibt mehr für Werbung aus.'});
  artikel.push({h:`Beliebteste Marke: ${bild.name}`, t:`Image-Wert ${x(bild).bild} von 100.`});
  teams.forEach(t=>{ const k=t.jetzt.krise; if(k) artikel.push({h:`${t.name}: ${k.titel.replace(/^\S+\s/,'')}`, t:`Reaktion des Unternehmens: ${k.wahl}.`, krise:true}); });
  const anzeigen=teams.map(t=>{ const d=x(t).d; const weg=Object.keys(WERBUNG).sort((a,b)=>WERBUNG[b][d[b]]-WERBUNG[a][d[a]])[0];
    return {team:t.name, bild:d.design&&d.design.bild, form:d.design&&d.design.roh, plakat:d.plakat, broschuere:d.broschuere, insta:d.insta, slogan:d.slogan, preis:L.produkt.preis*d.preis, rabatt:d.rabatt, version:d.version, star:d.star, weg:d[weg]?weg:null}; });
  const urteile=teams.map(t=>({team:t.name, punkte:x(t).punkte, urteil:x(t).urteil})).sort((a,b)=>b.punkte.gesamt-a.punkte.gesamt);
  const rang=teams.map(t=>({name:t.name, punkte:t.punkte.gesamt, runde:x(t).punkte.gesamt, anteil:x(t).anteil})).sort((a,b)=>b.punkte-a.punkte);
  return {q, urteile, artikel, anzeigen, rang, markt, news, stimmen:stimmenZu(L,teams), wunsch:q<L.quartale?trendStimmen(L,q+1):[], ende:q>=L.quartale};
}

/* Absatzschätzung für das Controlling: absichtlich unscharf, ohne Wissen über die anderen Teams */
function schaetzung(L,t){
  const m=L.m, d=t.d, probe=Object.assign({},t,{bekannt:neueBekanntheit(L,t,d)});
  const gegner=Math.max(2,Object.keys(L.teams).length)*.35;
  let n=0;
  m.g.forEach((g,seg)=>{ const a=anziehung(L,probe,d,seg), summe=a+gegner+L.bots.reduce((x,b)=>x+botAnziehung(L,b,seg),0)+(100-m.c.reduce((x,c)=>x+c[2],0))/100*4;
    n+=m.v*1e6/L.produkt.preis/4*g[0]/100*[.9,.97,1,1.25][(L.quartal-1)%4]*a/summe; });
  const u=.18, schief=1+u*[.4,-.3,.2,-.5,.3,-.2,.5,-.4][(L.quartal-1)%8];
  return {von:Math.max(0,rund(n*schief*(1-u))), bis:rund(n*schief*(1+u))};
}

/* ---------- Design-Challenge: gleiche Aufgabe für alle Teams ---------- */
const CHAL_SEKUNDEN=240, CHAL_VERSUCHE=3;
const KRITERIEN={form:'Bauform', prop:'Proportion', mat:'Material', muster:'Muster', farbe:'Farbe', druck:'Schriftzug', kosten:'Kosten'};
const CHAL_AN=false; /* Design-Challenge ausgeschaltet (Wunsch Lehrkraft) */
const chalAufgabe=L=>VH.mkChallenge(L.code+':'+L.quartal+':'+L.los, L.los);
const chalVon=(L,t)=>t.chal&&t.chal.q===L.quartal&&t.chal.los===L.los?t.chal:null;
function chalStimmen(L,teile){
  const gruppen=[['nele',['form','prop']],['samir',['mat','muster']],['lea',['farbe','druck']]];
  return gruppen.map(([p,k])=>{ const s=k.reduce((a,x)=>a+teile[x],0), gut=k.filter(x=>teile[x]===1).map(x=>KRITERIEN[x]), halb=k.filter(x=>teile[x]===.5).map(x=>KRITERIEN[x]), schlecht=k.filter(x=>!teile[x]).map(x=>KRITERIEN[x]);
    return {p, sterne:s===2?3:s>=1?2:s>0?1:0, text:[gut.length?'Gefällt mir: '+gut.join(' und ')+'.':'', halb.length?halb.join(' und ')+' gibt es so schon bei der Konkurrenz.':'', schlecht.length?'Noch nicht mein Fall: '+schlecht.join(' und ')+'.':''].filter(Boolean).join(' ')}; });
}
/* Jede Rolle sieht nur ihren Teil der Aufgabe */
function chalAnsicht(L,t,rollen){
  if(!CHAL_AN||L.phase!=='spiel') return null;
  const c=chalAufgabe(L), x=chalVon(L,t), bau=VH.MK_BAU[(L.los-1)%20], info={}, lauft=!!x;
  if(lauft){
    if(rollen.includes('werbung')) info.umfrage={formen:c.zwei.v.map(i=>bau[i].n), prop:VH.MK_PROP[c.loesung.prop], mats:c.zwei.mat.map(m=>VH.MK_MAT[m].n), muster:VH.MK_MUSTER[c.loesung.muster], farben:c.zwei.farbe.map(f=>VH.MK_FARBEN[f]), druck:c.loesung.druck};
    if(rollen.includes('vertrieb')) info.konkurrenz={form:bau[c.konkurrenz.v].n, farbe:VH.MK_FARBEN[c.konkurrenz.farbe], marke:L.m.c[0][0], marke2:L.m.c[1][0]};
    if(rollen.includes('controlling')) info.kosten={grenze:c.grenze, basis:L.produkt.preis*L.m.k*VERSION[t.d.version].kosten*(1+.05*t.d.qualitaet)*t.stueckFaktor};
  }
  return {laeuft:lauft, ende:x?x.ende:0, rest:x?Math.max(0,x.ende-(L.pause||Date.now())):CHAL_SEKUNDEN*1000, dauer:CHAL_SEKUNDEN, versuche:x?x.versuche:[], max:CHAL_VERSUCHE, sterne:x?x.sterne:0, punkte:x?x.punkte:0, info};
}
/* ---------- Strategie-Aufträge: Nachahmer, Billiganbieter, Premium-Marke ---------- */
const SZENARIEN={
  kopie:{n:'Nachahmer', icon:'🪞', kurz:'Wir machen den Marktführer nach, nur etwas günstiger.'},
  billig:{n:'Billiganbieter', icon:'💸', kurz:'Wir sind die Günstigsten: einfach, sparsam, große Mengen.'},
  premium:{n:'Premium-Marke', icon:'💎', kurz:'Wir sind die Besten, nicht die Billigsten: Qualität, Design, Image.'}};
const SZEN_FOLGE=['kopie','billig','premium'];
function szenZuteilen(L,t){
  if(t.szen||t.ki!=null) return;
  if(L.szenModus&&L.szenModus!=='gemischt'){ t.szen=L.szenModus; return; }
  const n=Object.values(L.teams).filter(x=>x.ki==null&&x.szen).length; t.szen=SZEN_FOLGE[((L.szenStart||0)+n)%3];
}
const premiumMin=L=>Math.min(Math.max(...L.m.c.map(c=>c[1]))*.95,1.5);
const kopieSpanne=L=>{ const f=marktfuehrer(L)[1]; return [Math.min(f*.8,1.8),Math.min(f*.98,1.98)]; };
function marktfuehrer(L){ return L.m.c.reduce((a,c)=>c[2]>a[2]?c:a,L.m.c[0]); }
function szenAuftrag(L,k){
  const lf=marktfuehrer(L), p=L.produkt, billig=Math.min(...L.m.c.map(c=>c[1])), teuer=Math.max(...L.m.c.map(c=>c[1]));
  const eu=f=>zahlText(p.preis*f,2)+' €';
  return {kopie:`Die Chefin sagt: „Wir schauen uns den Marktführer ${lf[0]} (${eu(lf[1])}) genau an und bringen etwas Ähnliches, nur etwas günstiger. Entwickeln müssen wir kaum etwas, das spart Geld. Aber Vorsicht: Marke und geschütztes Design dürfen wir nicht kopieren.“`,
    billig:`Die Chefin sagt: „Wir werden der günstigste Anbieter. Das billigste Konkurrenzprodukt kostet ${eu(billig)}, wir wollen darunter. Dafür sparen wir bei Ausstattung und Qualität und verkaufen große Mengen.“`,
    premium:`Die Chefin sagt: „Wir bauen eine Premium-Marke. Wir verkaufen deutlich über dem üblichen Marktpreis, mindestens für ${eu(premiumMin(L))}. Dafür muss das Produkt hochwertig sein. Wer bei uns kauft, bekommt Qualität, Design und ein gutes Gefühl.“`}[k];
}
/* Strategie-Check: Passen die Entscheidungen zum Auftrag? Geprüft wird nur, was schon freigeschaltet ist. */
function strategieCheck(L,t,d){
  const k=t.szen; if(!k) return [];
  const m=L.m, lf=marktfuehrer(L), billig=Math.min(...m.c.map(c=>c[1])), teuer=Math.max(...m.c.map(c=>c[1]));
  const sens=m.g[d.ziel]?m.g[d.ziel][1]:1, gross=m.g.reduce((b,g,i)=>g[0]>m.g[b][0]?i:b,0), eu=f=>zahlText(L.produkt.preis*f,2)+' €';
  const R={
    kopie:[['ziel','Gleiche große Zielgruppe wie der Marktführer',d.ziel===gross],['version','Keine teure Neuentwicklung (Basis- oder Design-Version)',['basis','design'].includes(d.version)],['kanal','Dort verkaufen, wo auch das Vorbild steht (Supermarkt/Elektromarkt oder Fachhandel)',['markt','fach'].includes(d.kanal)],
      ['qualitaet','Mittlere Qualität wie das Vorbild (Stufe 1 oder 2)',d.qualitaet>=1&&d.qualitaet<=2],['preis',`Preis etwas unter dem Marktführer (zwischen ${eu(kopieSpanne(L)[0])} und ${eu(kopieSpanne(L)[1])})`,d.preis>=kopieSpanne(L)[0]-.001&&d.preis<=kopieSpanne(L)[1]+.001]],
    billig:[['ziel','Zielgruppe, die stark auf den Preis achtet',sens>=2],['version','Einfache Ausführung (Spar- oder Basisversion)',['spar','basis'].includes(d.version)],['kanal','Verkauf im Discounter oder Supermarkt',['disc','markt'].includes(d.kanal)],
      ['qualitaet','Keine teure Extra-Qualität (Stufe 0 oder 1)',d.qualitaet<=1],['preis',`Preis unter dem günstigsten Konkurrenten (unter ${eu(billig)})`,d.preis<billig-.001]],
    premium:[['ziel','Zielgruppe, die für Qualität und Stil zahlt (achtet wenig auf den Preis)',sens<=1],['version','Hochwertige Version (Funktion, Design oder Öko)',['funk','design','oeko'].includes(d.version)],['kanal','Verkauf im Fachhandel oder im eigenen Onlineshop',['fach','shop'].includes(d.kanal)],
      ['qualitaet','Hohe Qualität (Stufe 2 oder 3)',d.qualitaet>=2],['preis',`Preis auf Premium-Niveau (mindestens ${eu(premiumMin(L))})`,d.preis>=premiumMin(L)-.001]]}[k];
  const g=t.gesetzt||{}; /* Es zählt nur, was das Team selbst entschieden hat */
  return R.filter(x=>frei(L,x[0])).map(x=>({t:x[1], ok:!!x[2]&&!!g[x[0]], offen:!g[x[0]]}));
}
function strategiePunkte(L,t,d){ const c=strategieCheck(L,t,d); return c.length?Math.round(5*c.filter(x=>x.ok).length/c.length):0; }
function szenAnsicht(L,t){ if(!t.szen) return null; const z=SZENARIEN[t.szen]; return {k:t.szen, n:z.n, icon:z.icon, kurz:z.kurz, auftrag:szenAuftrag(L,t.szen), vorbild:marktfuehrer(L)[0], check:strategieCheck(L,t,t.d)}; }

/* ---------- Runden 1 bis 3: gemeinsame Aufgabe, jede Rolle liefert einen Teil ---------- */
const AUFGABE_TITEL={1:['🔍 Situationsanalyse','Wer sind wir, was wollen wir, welches Produkt haben wir und wo wollen wir rein?'],
  2:['🔎 Marktforschung','Jede Rolle nutzt ein anderes Werkzeug. Zusammen wisst ihr, was der Markt will.'],
  3:['🧭 Strategie','Legt fest, für wen ihr da seid, wie ihr euch abhebt und wie ihr euer Geld einsetzt.']};
const zahlText=(v,n)=>(Math.round(v*10**n)/10**n).toLocaleString('de-DE',{minimumFractionDigits:n,maximumFractionDigits:n});
function aufgabenFuer(L,t){
  const q=L.quartal, m=L.m, p=L.produkt, konk=m.c.map(c=>({n:c[0], preis:p.preis*c[1], anteil:c[2]}));
  const billig=konk.reduce((a,b)=>b.preis<a.preis?b:a), teuer=konk.reduce((a,b)=>b.preis>a.preis?b:a), gross=konk.reduce((a,b)=>b.anteil>a.anteil?b:a);
  const gi=m.g.reduce((b,g,i)=>g[0]>m.g[b][0]?i:b,0), budget=QUARTALSBUDGET*skala(L);
  const konkInfo=konk.map(k=>`${k.n}: ${zahlText(k.preis,2)} €`).join(' · ');
  if(q===1) return {
    leitung:{f:`Wer sind wir und was wollen wir? Erklärt in 1 bis 2 Sätzen, was euer Auftrag als ${t.szen?SZENARIEN[t.szen].n:'Team'} für Preis, Qualität und Kundschaft bedeutet.`, typ:'text', min:40, info:`Ihr seid ein neu gegründetes Unternehmen und bringt ${p.n} auf den Markt. Budget je Runde: ${zahlText(budget,0)} €. ${t.szen?szenAuftrag(L,t.szen):''}`},
    produkt:{f:'Welches Produkt haben wir? Nennt den Namen, den marktüblichen Preis und was es besonders machen soll.', typ:'text', min:30, info:`Produkt: ${p.n} · marktüblicher Preis: ${zahlText(p.preis,2)} € · Herstellkosten je Stück: ${zahlText(p.preis*m.k,2)} €`},
    werbung:{f:'Wo wollen wir rein? Welche Kundengruppe ist am größten? Gebt ihren Anteil in % an.', typ:'zahl', einheit:'%', soll:m.g[gi][0], tol:0, info:'Kundengruppen: '+p.kunden.map((k,i)=>`${k}: ${m.g[i][0]} %`).join(' · '), tipp:['Vergleicht die Prozentwerte der Kundengruppen.','Sucht die größte Zahl bei den Kundengruppen.']},
    vertrieb:{f:'Was kostet das günstigste Konkurrenzprodukt? (in €)', typ:'zahl', einheit:'€', soll:billig.preis, tol:.06, info:'Preise der Konkurrenz: '+konkInfo, tipp:['Vergleicht die Preise der drei Konkurrenzprodukte.',`Das günstigste ist ${billig.n}.`]},
    controlling:{f:`Der Markt ist ${zahlText(m.v,1)} Mio. € groß. Wie viel Umsatz wären 5 % davon? (in Mio. €)`, typ:'zahl', einheit:'Mio. €', soll:m.v*.05, tol:.06, info:`Marktvolumen: ${zahlText(m.v,1)} Mio. € pro Jahr · Wachstum: ${m.w>=0?'+':''}${zahlText(m.w,1)} %`, tipp:['5 % bedeutet: 5 von 100.',`Rechnet ${zahlText(m.v,1)} × 0,05.`]}};
  if(q===2){ const tr=L.trends[q], namen=Object.keys(TRENDS);
    return {
    werbung:{f:'Passanten befragen: Was wünschen sich die Leute gerade?', typ:'wahl', o:namen.map(k=>TRENDS[k].t), richtig:namen.indexOf(tr), info:'Das sagen Passanten in der Fußgängerzone: '+trendStimmen(L,q).map(x=>'„'+x.text+'“').join(' '), tipp:['Lest die Aussagen genau. Welche Eigenschaft steckt dahinter?','Achtet auf Wörter wie klein, groß, schmal, bunt oder natürlich.']},
    vertrieb:{f:'Konkurrenz beobachten: Wer hat den größten Marktanteil?', typ:'wahl', o:konk.map(k=>k.n), richtig:konk.indexOf(gross), info:'Marktanteile: '+konk.map(k=>`${k.n}: ${k.anteil} %`).join(' · '), tipp:['Vergleicht die Marktanteile.',`Die größte Zahl gehört zu ${gross.n}.`]},
    produkt:{f:'Testkauf: Was kostet das teuerste Konkurrenzprodukt? (in €)', typ:'zahl', einheit:'€', soll:teuer.preis, tol:.06, info:'Kassenzettel vom Testkauf: '+konkInfo, tipp:['Sucht den höchsten Preis.',`Das teuerste ist ${teuer.n}.`]},
    controlling:{f:'Marktdaten kaufen? Entscheidet, ob ihr eine Umfrage oder eine Studie bezahlt.', typ:'feld', feld:'forschung', o:[['keine','Keine Daten kaufen (0 €)'],['umfrage',`Umfrage (${zahlText(FORSCHUNG.umfrage.fee*skala(L),0)} €): genauere Absatzschätzung`],['studie',`Studie (${zahlText(FORSCHUNG.studie.fee*skala(L),0)} €): sehr genaue Absatzschätzung`]], info:`Je genauer die Daten, desto besser könnt ihr später die Menge planen. Budget je Runde: ${zahlText(budget,0)} €.`},
    leitung:{f:'Fasst zusammen: Was ist die wichtigste Erkenntnis aus der Marktforschung?', typ:'text', min:30, info:'Lest die Antworten eurer Teammitglieder und fasst sie in 1 bis 2 Sätzen zusammen.'}}; }
  if(q===3) return {
    werbung:{f:'Für wen sind wir da? Wählt eure Zielgruppe.', typ:'feld', feld:'ziel', o:p.kunden.map((k,i)=>[i,`${k} (${m.g[i][0]} % des Marktes, achtet ${['kaum','etwas','stark','sehr stark'][m.g[i][1]]} auf den Preis)`]), info:'Eine Zielgruppe, die groß ist und zu eurem Produkt passt, bringt am meisten.'},
    produkt:{f:'Wie heben wir uns ab? Wählt die Produktversion.', typ:'feld', feld:'version', o:[['basis','Basisversion'],['oeko','Öko-Version (teurer, gut fürs Image)'],['funk','Funktions-Version (teurer, mehr Qualität)'],['design','Design-Edition (etwas teurer, für Stilbewusste)'],['spar','Spar-Version (billiger, weniger Qualität)']], info:'Die Version bestimmt Herstellkosten, Qualität und Image.'},
    vertrieb:{f:'Wo verkaufen wir? Wählt den Vertriebsweg, der zu eurem Auftrag passt.', typ:'feld', feld:'kanal', o:[['disc','Discounter: viele Kunden, nur günstige Preise möglich'],['markt','Supermarkt/Elektromarkt: mittlere Preise, breites Publikum'],['fach','Fachhandel: Beratung, hohe Preise möglich'],['shop','Eigener Onlineshop: wenig Handelsabzug, aber weniger Laufkundschaft']], info:'Preise der Konkurrenz: '+konkInfo+'. Den genauen Preis legt ihr in Runde 5 fest.'},
    controlling:{f:'Zu welchem Preis verkaufen wir? Legt den Verkaufspreis fest, der zu eurem Auftrag passt. (in €)', typ:'preis', einheit:'€', info:`Preise der Konkurrenz: ${konkInfo}. Eure Herstellkosten je Stück: ${zahlText(p.preis*m.k*VERSION[t.d.version].kosten*(1+.05*t.d.qualitaet),2)} € (je nach Version und Qualität). Der Handel behält je nach Verkaufsort 12 bis 32 % ein.`},
    leitung:{f:'Unsere Strategie: Schreibt in 2 bis 3 Sätzen, wie ihr euren Auftrag umsetzt.', typ:'text', min:40, feld:'strategie', info:`Nutzt die Antworten eures Teams: Zielgruppe, Version, Vertriebsweg und Budget. ${t.szen?'Euer Auftrag: '+SZENARIEN[t.szen].kurz:''}`}};
  return null;
}
function aufgabePunkte(t,q){ const a=t.auf&&t.auf[q]; if(!a) return 0; return Math.min(10,Object.values(a).filter(x=>x.ok).length*2); }
function aufgabeAnsicht(L,team,pid){
  if(L.phase!=='spiel'||L.quartal>3||team.ki!=null) return null;
  const A=aufgabenFuer(L,team); if(!A) return null;
  const ant=(team.auf&&team.auf[L.quartal])||{}, ich=team.mitglieder[pid], meine=ich?ich.rollen:[];
  const teile=Object.keys(ROLLEN).map(r=>{ const x=A[r], a=ant[r], mein=meine.includes(r);
    return {rolle:r, wer:Object.values(team.mitglieder).filter(p=>p.rollen.includes(r)).map(p=>p.name), f:x.f, typ:x.typ, einheit:x.einheit||'', o:x.o||null, feld:x.feld||null,
      info:mein?x.info:null, mein, wert:a?a.wert:null, ok:a?!!a.ok:false, tipp:mein&&a&&!a.ok&&x.tipp?x.tipp[Math.min(a.versuche,x.tipp.length)-1]:null, versuche:a?a.versuche:0}; });
  return {q:L.quartal, titel:AUFGABE_TITEL[L.quartal][0], ziel:AUFGABE_TITEL[L.quartal][1], teile, fertig:teile.filter(x=>x.ok).length};
}
function aufgabeBeantworten(L,team,ich,body){
  muss(L.quartal<=3,'Die gemeinsame Aufgabe gibt es nur in den Runden 1 bis 3.');
  const A=aufgabenFuer(L,team), r=body.rolle, x=A&&A[r]; muss(x,'Unbekannte Aufgabe.'); muss(ich.rollen.includes(r),`Das ist die Aufgabe der Rolle „${ROLLEN[r]}“.`);
  team.auf=team.auf||{}; const ant=team.auf[L.quartal]=team.auf[L.quartal]||{}; const alt=ant[r]||{versuche:0};
  let wert=body.wert, ok=false;
  if(x.typ==='text'){ wert=text(wert,400); muss(wert.trim().length>=x.min,`Schreibt mindestens ${x.min} Zeichen.`); ok=true; if(x.feld) team.d=Object.assign({},team.d,{[x.feld]:pruefeWert(L,x.feld,wert)}); }
  else if(x.typ==='zahl'){ const v=parseFloat(String(wert).replace(/\./g,'').replace(',','.')); muss(Number.isFinite(v),'Bitte eine Zahl eingeben.'); wert=v;
    ok=x.soll!=null?Math.abs(v-x.soll)<=Math.max(Math.abs(x.soll)*x.tol,.05):v>=x.min0&&v<=x.max0; muss(x.soll!=null||ok,`Bitte eine Zahl zwischen ${zahlText(x.min0,0)} und ${zahlText(x.max0,0)}.`); }
  else if(x.typ==='wahl'){ const i=Math.round(+wert); muss(i>=0&&i<x.o.length,'Ungültige Auswahl.'); wert=i; ok=x.richtig==null||i===x.richtig; }
  else if(x.typ==='preis'){ const v=parseFloat(String(wert).replace(/\./g,'').replace(',','.')); muss(Number.isFinite(v)&&v>0,'Bitte einen Preis in € eingeben.');
    team.d=Object.assign({},team.d,{preis:pruefeWert(L,'preis',v/L.produkt.preis)}); team.gesetzt=Object.assign({},team.gesetzt,{preis:true}); wert=Math.round(L.produkt.preis*team.d.preis*100)/100; ok=true; }
  else if(x.typ==='feld'){ const v=pruefeWert(L,x.feld,typeof x.o[0][0]==='number'?+wert:wert); const probe=Object.assign({},team.d,{[x.feld]:v});
    muss(ausgaben(L,probe)<=QUARTALSBUDGET*skala(L),'Dafür reicht euer Budget nicht.'); team.d=probe; team.gesetzt=Object.assign({},team.gesetzt,{[x.feld]:true}); wert=v; ok=true; }
  ant[r]={wert, ok, versuche:alt.versuche+(ok?0:1), von:ich.name};
  team.ok={};
}
/* ---------- Runde 4: jede Person entwirft ein Design, das Team stimmt ab ---------- */
const ABSTIMMUNG_Q=4;
function entwurfStimmen(e){ const st={}; Object.values(e.wahl).forEach(id=>st[id]=(st[id]||0)+1); return st; }
function entwurfAnsicht(L,team,pid){
  const aktiv=L.phase==='spiel'&&L.quartal===ABSTIMMUNG_Q, e=team.entw, n=Object.keys(team.mitglieder).length;
  if(!aktiv) return null;
  if(!e) return {liste:[], meineWahl:null, gewinner:null, abgestimmt:0, mitglieder:n};
  const st=entwurfStimmen(e);
  return {liste:e.liste.map(x=>({id:x.id, name:x.name, bild:x.design.bild, stimmen:st[x.id]||0, meins:x.pid===pid})), meineWahl:e.wahl[pid]||null, gewinner:e.gewinner||null,
    abgestimmt:Object.keys(e.wahl).filter(p=>team.mitglieder[p]).length, mitglieder:n};
}
function entwurfEntscheiden(team){
  const e=team.entw; if(!e||!e.liste.length) return;
  const st=entwurfStimmen(e), best=e.liste.slice().sort((a,b)=>(st[b.id]||0)-(st[a.id]||0))[0];
  team.d=Object.assign({},team.d,{design:best.design}); e.gewinner=best.name; e.gewinnerId=best.id; team.ok={};
}
function entwurfPruefen(team){ const e=team.entw; if(e&&Object.keys(e.wahl).filter(p=>team.mitglieder[p]).length>=Object.keys(team.mitglieder).length) entwurfEntscheiden(team); }
function chalPunkte(t,q,punkte){ t.chalRunde=q; t.chalZuletzt=punkte; punkteSumme(t); }

/* ---------- Auswertung: jede Entscheidung mit ihrer Folge ---------- */
const geld=v=>Math.round(v).toLocaleString('de-DE')+' €';
function urteil(L,t,x,vor){
  const d=x.d, m=L.m, U=[], plus=(b,te)=>U.push({a:'gut',b,t:te}), minus=(b,te)=>U.push({a:'schlecht',b,t:te}), mittel=(b,te)=>U.push({a:'mittel',b,t:te});
  const gruppe=(L.produkt.kunden||[])[d.ziel]||'eure Zielgruppe';
  const g=m.g.reduce((a,gr)=>a+gr[0]/100*VH.mkGeschmack(gr[2],d.design).f,0);
  if(!d.design) minus('Design','Kein eigenes Design: Ihr seht aus wie alle anderen, das bringt keine zusätzlichen Käufer.');
  else if(g>1.02) plus('Design',`Das Aussehen trifft den Geschmack der Kundschaft: etwa ${Math.round((g-1)*100)} % mehr Anziehungskraft.`);
  else if(g<.98) minus('Design',`Das Design kommt bei vielen nicht an: etwa ${Math.round((1-g)*100)} % weniger Anziehungskraft.`);
  else mittel('Design','Das Design gefällt manchen, anderen nicht. Unterm Strich kein Vorteil.');
  if(d.design){ const k=VH.mkKosten(d.design); if(k>1.1) mittel('Herstellkosten',`Euer Design macht jedes Stück ${Math.round((k-1)*100)} % teurer.`); else if(k<.95) plus('Herstellkosten',`Euer Design spart ${Math.round((1-k)*100)} % je Stück.`); }
  if(vor.chal){ const gut=Object.keys(KRITERIEN).filter(k=>vor.chal.teile[k]===1).map(k=>KRITERIEN[k]), nicht=Object.keys(KRITERIEN).filter(k=>vor.chal.teile[k]!==1).map(k=>KRITERIEN[k]);
    (vor.chal.sterne>=4?plus:vor.chal.sterne>=2?mittel:minus)('Design-Challenge',`${vor.chal.sterne} von 5 Sternen. ${gut.length?'Getroffen: '+gut.join(', ')+'. ':''}${nicht.length?'Nicht getroffen: '+nicht.join(', ')+'.':''}`); }
  else minus('Design-Challenge','Nicht gespielt: bis zu 10 Punkte und mehr Verkäufe verschenkt.');
  if(vor.frei('preis')){
    const netto=L.produkt.preis*d.preis/(1+m.mw/100)*(1-KANAL[d.kanal].abzug), kost=vor.stueck, mitte=L.bots.reduce((a,b)=>a+b.preis,0)/L.bots.length;
    if(netto<kost) minus('Preis',`Unter den Kosten verkauft: Bei jedem Stück habt ihr etwa ${(kost-netto).toFixed(2).replace('.',',')} € draufgelegt.`);
    else if(d.preis>mitte*1.15) mittel('Preis','Deutlich teurer als die Konkurrenz: mehr Gewinn je Stück, aber weniger Käufer.');
    else if(d.preis<mitte*.88) mittel('Preis','Günstiger als die Konkurrenz: viele Käufer, aber wenig Gewinn je Stück.');
    else plus('Preis','Der Preis liegt im marktüblichen Bereich und deckt eure Kosten.');
    if(x.nachfrage>x.absatz) minus('Menge',`Ausverkauft: ${(x.nachfrage-x.absatz).toLocaleString('de-DE')} Kaufwillige gingen leer aus und kauften bei anderen.`);
    else if(x.lager>(x.absatz+x.lager)*.3) minus('Menge',`Zu viel produziert: ${x.lager.toLocaleString('de-DE')} Stück blieben liegen, Verlust ${geld(x.abschreibung)}.`);
    else plus('Menge','Die Produktionsmenge passte gut zur Nachfrage.');
  }
  if(vor.frei('so')){
    const wege=Object.keys(WERBUNG).filter(k=>d[k]>0), weg=m.g[d.ziel][3];
    if(!wege.length) minus('Werbung','Keine Werbung: Kaum jemand erfährt von eurem Produkt.');
    else if(wege.includes(weg)) plus('Werbung',`Ihr werbt dort, wo ${gruppe} hinschaut. Bekanntheit dort: ${x.bekannt} %.`);
    else minus('Werbung',`${gruppe} habt ihr kaum erreicht: Der passende Kanal fehlte. ${geld(x.werbung)} wirkten nur schwach.`);
    if(wege.length>3) mittel('Budget','Auf viele Kanäle verteilt: Jeder einzelne bekommt wenig.');
    const w=d.slogan.trim().split(/\s+/).filter(Boolean).length;
    if(w>=3&&w<=8) plus('Slogan','Kurzer, verständlicher Slogan: Er bleibt hängen.'); else minus('Slogan',w?'Der Slogan ist zu kurz oder zu lang, er hilft nicht.':'Kein Slogan.');
  }
  if(d.insta) (d.so>0?plus:minus)('Instagram',d.so>0?'Der Post wurde verbreitet und brachte zusätzliche Käufer.':'Der Post ist fertig, aber ohne Budget für Social Media sieht ihn niemand.');
  if(d.plakat) (d.pl>0?plus:minus)('Plakat',d.pl>0?'Das Plakat hing aus und wirkte.':'Plakat gemalt, aber keine Plakatflächen gebucht: ohne Wirkung.');
  if(d.broschuere) ((d.sa>0||d.vertreter>0)?plus:minus)('Broschüre',(d.sa>0||d.vertreter>0)?'Die Broschüre wurde verteilt.':'Die Broschüre blieb im Karton: Niemand hat sie verteilt.');
  if(vor.frei('kanal')){
    const c=KANAL[d.kanal]; if(d.preis>c.bis+.001) minus('Verkaufsort','Für diesen Verkaufsort zu teuer: viele Händler und Kunden springen ab.'); else if(d.preis<c.von-.001) mittel('Verkaufsort','Preis und Verkaufsort passen nicht ganz zusammen.'); else plus('Verkaufsort','Verkaufsort und Preis passen zusammen.');
    if(d.vertreter>4) minus('Außendienst','Zu viele Verkäufer: Die zusätzlichen kosten mehr, als sie bringen.'); else if(d.vertreter<2) mittel('Außendienst','Kaum Außendienst: Das Verkaufsgebiet ist schlecht betreut.'); else plus('Außendienst','Das Gebiet ist gut betreut.');
  }
  if(d.star!=='keiner') (STAR[d.star].m.includes(m.g[d.ziel][2])?plus:minus)('Werbegesicht',STAR[d.star].m.includes(m.g[d.ziel][2])?'Das Werbegesicht passt zur Zielgruppe.':'Teuer, aber das Werbegesicht passt kaum zu eurer Zielgruppe.');
  if(d.forschung!=='keine') mittel('Marktforschung',`Daten für ${geld(x.forschung)} gekauft: genauere Absatzschätzung, aber höhere Kosten.`);
  vor.meldungen.forEach(te=>{ if(te.startsWith('🔗')) plus('Chance der Runde',te.replace(/^🔗\s*/,'')); });
  if(vor.krise) (vor.unfairKrise?minus:plus)('Krise',vor.unfairKrise?`„${vor.krise}“: unfair. Das schadet eurem Ruf und kostet Punkte.`:`„${vor.krise}“: verantwortlich gehandelt, das schützt euren Ruf.`);
  if(vor.frei('quiz')) (x.punkte.quiz>=3?plus:x.punkte.quiz?mittel:minus)('Quizshow',`${x.punkte.quiz} von 5 Punkten.`);
  if(t.ki==null&&Object.keys(t.mitglieder).length>1) (x.punkte.team?plus:minus)('Teamarbeit',x.punkte.team?'Alle haben etwas beigetragen.':'Nicht alle haben etwas aufs Teambrett geschrieben.');
  (x.gewinn>=0?plus:minus)('Ergebnis',`${x.gewinn>=0?'Gewinn':'Verlust'} ${geld(Math.abs(x.gewinn))} bei ${x.absatz.toLocaleString('de-DE')} verkauften Stück (${x.anteil.toFixed(1).replace('.',',')} % Marktanteil).`);
  return U;
}

/* ---------- Lobby ---------- */
function marktVon(los,e){
  const m=JSON.parse(JSON.stringify(MARKT[los-1])); e=e||{};
  const zahl=(v,a,b,alt)=>Number.isFinite(+v)&&v!==''&&v!=null?clamp(+v,a,b):alt;
  m.v=zahl(e.v,1,500,m.v); m.w=zahl(e.w,-20,50,m.w); m.k=zahl(e.k,.05,.8,m.k);
  (e.c||[]).slice(0,3).forEach((c,i)=>{ if(!c) return; m.c[i][0]=String(c.name||'').replace(/[\u0000-\u001f<>]/g,'').slice(0,30)||m.c[i][0]; m.c[i][1]=zahl(c.preis,.2,4,m.c[i][1]); m.c[i][2]=zahl(c.anteil,1,80,m.c[i][2]); });
  const summe=m.c.reduce((a,c)=>a+c[2],0); if(summe>95) m.c.forEach(c=>c[2]=c[2]*95/summe);
  return m;
}
let LOBBYS={};
try{ LOBBYS=JSON.parse(fs.readFileSync(SPEICHER,'utf8')); Object.keys(LOBBYS).forEach(k=>{ if(!LOBBYS[k].trends) delete LOBBYS[k]; }); }catch(e){}
let speicherT=null;
let extern=null; const setzeExtern=x=>{ extern=x; };
const speichern=()=>{ if(extern){ extern.geaendert=true; return; } clearTimeout(speicherT); speicherT=setTimeout(()=>fs.writeFile(SPEICHER,JSON.stringify(LOBBYS),()=>{}),400); };
const zufall=(n,abc='ABCDEFGHJKMNPQRSTUVWXYZ')=>Array.from(crypto.randomBytes(n),b=>abc[b%abc.length]).join('');
const text=(v,n)=>String(v??'').replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,n);
class Fehler extends Error{}
const muss=(ok,msg)=>{ if(!ok) throw new Fehler(msg); };

/* Rollen je nach Teamgröße verteilen (Reihenfolge des Beitritts). Üblich sind 4 Personen:
   dann übernimmt die Teamleitung auch Controlling. */
const ROLLEN_PLAN={
  1:[['leitung','werbung','vertrieb','produkt','controlling']],
  2:[['leitung','werbung','vertrieb'],['produkt','controlling']],
  3:[['leitung','werbung'],['vertrieb','controlling'],['produkt']],
  4:[['leitung','controlling'],['werbung'],['vertrieb'],['produkt']],
  5:[['leitung'],['werbung'],['vertrieb'],['produkt'],['controlling']]};
function rollenVerteilen(team){
  const leute=Object.values(team.mitglieder); if(!leute.length||team.ki!=null) return;
  const plan=ROLLEN_PLAN[Math.min(leute.length,5)];
  leute.forEach((p,i)=>{ p.rollen=plan[i%plan.length].slice(); });
}
function rollenAuffuellen(team){
  const leute=Object.values(team.mitglieder); if(!leute.length) return;
  Object.keys(ROLLEN).forEach(r=>{ if(!leute.some(p=>p.rollen.includes(r))) leute.slice().sort((a,b)=>a.rollen.length-b.rollen.length)[0].rollen.push(r); });
  /* Wer ohne Rolle ist, teilt sich eine */
  leute.filter(p=>!p.rollen.length).forEach((p,i)=>p.rollen.push(['werbung','vertrieb','produkt','controlling'][i%4]));
}
function pruefeWert(L,k,v){
  const ganz=(a,b)=>{ muss(Number.isFinite(+v),'Ungültige Zahl.'); return clamp(Math.round(+v),a,b); };
  if(k==='version') { muss(VERSION[v],'Unbekannte Version.'); return v; }
  if(k==='kanal') { muss(KANAL[v],'Unbekannter Verkaufsort.'); return v; }
  if(k==='vtyp') { muss(AD[v],'Unbekannte Art.'); return v; }
  if(k==='star') { muss(STAR[v],'Unbekannter Star.'); return v; }
  if(k==='forschung') { muss(FORSCHUNG[v],'Unbekannte Forschung.'); return v; }
  if(k==='preis') { muss(Number.isFinite(+v),'Ungültiger Preis.'); return clamp(+v,.5,2); }
  if(k==='menge') return ganz(0,startMenge(L)*6);
  if(k==='qualitaet'||k in WERBUNG) return ganz(0,3);
  if(k==='vertreter') return ganz(0,6);
  if(k==='rabatt') return ganz(0,40);
  if(k==='ziel') return ganz(0,2);
  if(k==='krise') return ganz(0,2);
  if(k==='chance') return ganz(0,2);
  if(k==='forschung'){ muss(FORSCHUNG[v],'Unbekannte Forschung.'); return v; }
  if(k==='design'){ muss(v&&typeof v==='object','Ungültiges Design.');
    const n=x=>clamp(Math.round(+x)||100,60,150);
    const bild=typeof v.bild==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(v.bild)&&v.bild.length<40000?v.bild:null;
    const bau=clamp(Math.round(+v.v)||0,0,4);
    return {w:n(v.w), h:n(v.h), d:n(v.d), v:bau, bf:VH.MK_BAU[(L.los-1)%20][bau].f, farbe:VH.MK_FARBEN[v.farbe]?v.farbe:'', muster:VH.MK_MUSTER[v.muster]?v.muster:'', mats:(Array.isArray(v.mats)?v.mats:[]).filter(x=>VH.MK_ERLAUBT[(L.los-1)%20].includes(x)).slice(0,8), bunt:!!v.bunt, druck:!!v.druck, bild, roh:pruefeRoh(v.roh)}; }
  if(k==='plakat'){ muss(typeof v==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(v)&&v.length<45000,'Das Plakat ist zu groß oder ungültig.'); return v; }
  if(k==='broschuere'){ muss(v&&typeof v==='object','Ungültige Broschüre.'); return {farbe:/^#[0-9a-fA-F]{6}$/.test(v.farbe)?v.farbe:'#3a5bd9', titel:text(v.titel,60), problem:text(v.problem,220), loesung:text(v.loesung,220), beweis:text(v.beweis,220), aktion:text(v.aktion,160)}; }
  if(k==='insta'){ muss(v&&typeof v.bild==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(v.bild)&&v.bild.length<45000,'Das Bild für den Post ist zu groß oder ungültig.'); return {bild:v.bild, text:text(v.text,220)}; }
  if(k==='slogan') return text(v,80);
  if(k==='strategie') return text(v,600);
  throw new Fehler('Unbekanntes Feld.');
}

/* ---------- Testmodus: KI-Teams, die selbst entscheiden ---------- */
const KI_ARTEN=[
  {name:'KI Sparfüchse', art:'Preisführer', preis:.86, kanal:'markt', version:'basis', q:0, wege:['on','so','pl'], star:'keiner', slogan:'Mehr drin für weniger Geld'},
  {name:'KI Edelmarke', art:'Qualität', preis:1.18, kanal:'fach', version:'funk', q:2, wege:['pl','on','so'], star:'sport', slogan:'Qualität die man spürt'},
  {name:'KI Trendsetter', art:'Werbung', preis:1.02, kanal:'markt', version:'design', q:1, wege:['so','inf','tv'], star:'creator', slogan:'Zeig was in dir steckt'},
  {name:'KI Grünstich', art:'Nachhaltigkeit', preis:1.1, kanal:'shop', version:'oeko', q:1, wege:['so','sa','on'], star:'micro', slogan:'Gut für dich und morgen'},
  {name:'KI Allrounder', art:'Mittelweg', preis:.98, kanal:'markt', version:'basis', q:1, wege:['so','on','pl'], star:'keiner', slogan:'Einfach gut für jeden Tag'}
];
function kiZug(L,t,k){
  const offen=f=>frei(L,f);
  const d=Object.assign({},t.d), grenze=QUARTALSBUDGET*skala(L), zufallF=()=>1+(Math.random()-.5)*.08;
  if(offen('preis')) d.preis=Math.round(k.preis*zufallF()*100)/100; if(offen('slogan')) d.slogan=k.slogan; if(offen('forschung')) d.forschung=k.art==='Preisführer'?'keine':'umfrage';
  { const ok=VH.MK_ERLAUBT[(L.los-1)%20], wahl={Preisführer:['karton','matt'], Qualität:['metall','glas','carbon','leder'], Werbung:['glanz','chrom'], Nachhaltigkeit:['holz','kork','karton','stoff'], Mittelweg:[]}[k.art].filter(m=>ok.includes(m));
    d.design={w:k.art==='Werbung'?88:100, h:100, d:k.art==='Werbung'?88:100, mats:wahl.slice(0,1), bunt:k.art==='Werbung', druck:k.art!=='Preisführer', bild:null, roh:null}; } if(offen('so')) d.so=d.on=d.pl=d.inf=d.sa=d.tv=0;
  if(offen('version')){ d.version=k.version; d.qualitaet=k.q; } if(offen('kanal')){ d.kanal=k.kanal; d.vertreter=k.art==='Qualität'?3:2; }
  k.wege.forEach((w,i)=>{ if(!offen(w)) return; d[w]=i?1:2; if(ausgaben(L,d)>grenze) d[w]=1; if(ausgaben(L,d)>grenze) d[w]=0; });
  if(offen('star') && k.star!=='keiner' && !halter(L,k.star,t.id)){ const alt=d.star; d.star=k.star; d.honorar=1; if(ausgaben(L,d)>grenze) d.star=alt; }
  if(offen('rabatt')) d.rabatt=k.art==='Preisführer'?10:0;
  if(offen('broschuere')&&Math.random()<.6) d.broschuere={farbe:'#3a5bd9', titel:k.slogan, problem:'Viele Angebote passen nicht zum Alltag.', loesung:'Unser Produkt passt: '+k.art+'.', beweis:'Von Testpersonen ausprobiert.', aktion:'Jetzt im Handel ansehen.'};
  const s=schaetzung(L,Object.assign({},t,{d}));
  d.menge=Math.max(0,Math.round(((s.von+s.bis)/2*zufallF()-t.lager)/10)*10);
  if(kriseJetzt(L)) d.krise=0;
  d.chance=Math.random()<.55?1:Math.random()<.5?0:2; if((chanceVon(L.quartal).o[d.chance][1]||{}).unfair) d.chance=2;
  d.strategie='Testteam ('+k.art+'): Preis, Werbung und Menge passend zur eigenen Linie gewählt.';
  t.d=d;
}
const kiAlle=L=>Object.values(L.teams).forEach(t=>{ if(t.ki!=null){ kiZug(L,t,KI_ARTEN[t.ki]); t.abgegeben=true; if(frei(L,'quiz')&&t.quizRunde!==L.quartal) quizGutschrift(L,t,1+Math.floor(Math.random()*3));
  if(CHAL_AN&&!chalVon(L,t)){ const koennen=clamp(Math.random()+({leicht:-.2,schwer:.2}[L.staerke]||0),0,1), teile={}; Object.keys(KRITERIEN).forEach(k=>teile[k]=Math.random()<.2+.7*koennen?1:0);
    const summe=Object.values(teile).reduce((a,v)=>a+v,0)/7, best={teile, sterne:summe>.999?5:Math.min(4,Math.round(summe*5)), punkte:Math.round(summe*10)};
    t.chal={q:L.quartal, los:L.los, ende:Date.now(), versuche:[best], bestes:best, sterne:best.sterne, punkte:best.punkte}; chalPunkte(t,L.quartal,best.punkte); } } });
function pruefeRoh(r){
  if(!r||typeof r!=='object') return null;
  const farbe=x=>typeof x==='string'&&/^#[0-9a-fA-F]{6}$/.test(x)?x:null, n=(x,a,b,alt)=>Number.isFinite(+x)?clamp(+x,a,b):alt;
  const parts={};
  Object.entries(r.parts||{}).slice(0,40).forEach(([k,e])=>{ const name=text(k,40), o={}; if(!name||name==='__proto__'||!e) return; if(/^[a-z]{1,10}$/.test(e.mat||'')) o.mat=e.mat; if(farbe(e.col)) o.col=e.col; parts[name]=o; });
  const f=r.form||{}, form={w:n(f.w,60,150,100), h:n(f.h,60,150,100), d:n(f.d,60,150,100), v:Math.round(n(f.v,0,4,0)), muster:VH.MK_MUSTER[f.muster]?f.muster:'', col2:farbe(f.col2)||'#222428'};
  const dec=(Array.isArray(r.dec)?r.dec:[]).slice(0,1).filter(c=>c&&c.art==='text').map(c=>({art:'text', text:text(c.text,40), col:farbe(c.col)||'#ffffff', bg:farbe(c.bg)||'#1d2433', bgan:!!c.bgan, font:['sans','serif','hand'].includes(c.font)?c.font:'sans',
    seite:['vorne','hinten','rechts','links','oben'].includes(c.seite)?c.seite:'vorne', s:n(c.s,10,250,60), rot:n(c.rot,-180,180,0), p:[0,1,2].map(i=>n((c.p||[])[i],-5,5,0))}));
  return {parts, add:[], dec, form};
}
function vertraege(L){ const o={}; Object.values(L.teams).forEach(t=>{ if(t.d.star!=='keiner') o[t.d.star]=t.name; }); return o; }
function halter(L,star,ausser){ return Object.values(L.teams).find(t=>t.id!==ausser && t.d.star===star); }
const ohneBilder=v=>v.map(x=>Object.assign({},x,{d:Object.assign({},x.d,{design:null, plakat:null, broschuere:null, insta:null})}));
function ansicht(L,pid,lehrer){
  const me=pid?L.spieler[pid]:null, team=me&&me.team?L.teams[me.team]:null;
  /* während der Sendung gelten die Daten der Runde, über die berichtet wird */
  const alt=L.show.aktiv&&L.show.nr?L.berichte[L.show.nr]:null, sicht=alt&&alt.los?alt:{los:L.los, produkt:L.produkt, mkt:L.m};
  return {code:L.code, phase:L.phase, quartal:L.quartal, quartale:L.quartale, frist:L.frist, jetzt:Date.now(), los:sicht.los, produkt:sicht.produkt, aktuell:{los:L.los, produkt:L.produkt, markt:L.m}, sortiment:(L.sortiment||[]).map(x=>({los:x.los, name:x.produkt.n})), staerke:L.staerke, rollen:ROLLEN,
    markt:sicht.mkt, budget:rund(QUARTALSBUDGET*skala(L)), skala:skala(L), startMenge:startMenge(L),
    teams:Object.values(L.teams).map(t=>({id:t.id, name:t.name, szen:t.szen||null, abgegeben:t.abgegeben, punkte:t.punkte, summe:L.phase==='ende'?rund(t.summe):undefined, mitglieder:Object.values(t.mitglieder).map(p=>({name:p.name, rollen:p.rollen}))})),
    ohneTeam:Object.values(L.spieler).filter(p=>!p.team).map(p=>p.name),
    timer:L.timer||0, gesperrt:abgelaufen(L),
    absprache:team?{chat:team.chat||[], ok:Object.keys(team.ok||{}).map(id=>(team.mitglieder[id]||{}).name).filter(Boolean), ichOk:!!(team.ok||{})[pid]}:null,
    marktverlauf:L.marktverlauf.filter(x=>!x.los||x.los===sicht.los), gebiet:L.gebiet, show:L.show, pause:!!L.pause, pauseSeit:L.pause, bericht:L.show.aktiv?L.berichte[L.show.nr]||null:null,
    meldungen:L.meldungen.filter(x=>x.q===L.quartal).map(x=>x.text), wunsch:L.phase==='ende'?[]:trendStimmen(L,L.quartal),
    tutorial:L.tutorial, lang:!!L.lang, minuten:L.minuten, gesichert:L.sicherung?{zeit:L.sicherung.zeit, runde:L.sicherung.runde}:null, solo:!!L.solo,
    chance:L.phase==='spiel'&&frei(L,'chance')?(c=>({t:c.t, s:c.s, o:c.o.map(x=>x[0]), kosten:c.o.map(x=>rund((x[1].kosten||0)*skala(L))), plus:c.plus.t}))(chanceVon(L.quartal)):null,
    quizFormat:SZ.FORMAT[SZ.FORMATE[(L.quartal-1)%SZ.FORMATE.length]].n, stufen:STUFEN, vertraege:vertraege(L), eigenschaften:team?eigenschaften(team.d.design):[],
    test:!!L.test, testPid:lehrer?L.testPid:undefined,
    lehrer:lehrer?{plan:L.plan, trends:L.trends, trendNamen:Object.entries(TRENDS).map(([k,v])=>[k,v.t]), ereignisse:Object.values(KRISEN).map(k=>[k.id,k.t]), berichte:Object.keys(L.berichte).map(Number),
      teams:Object.values(L.teams).map(t=>({id:t.id, name:t.name, d:t.d, ausgaben:ausgaben(L,t.d), summe:rund(t.summe), lager:rund(t.lager), bild:rund(t.bild), verlauf:ohneBilder(t.verlauf), krise:kriseJetzt(L)&&t.d.krise!=null?kriseJetzt(L).o[t.d.krise][0]:null}))}:undefined,
    krise:L.phase==='spiel'&&!L.show.aktiv&&kriseJetzt(L)?{t:kriseJetzt(L).t, s:kriseJetzt(L).s, o:kriseJetzt(L).o.map(x=>x[0])}:null,
    ich:me?{pid, name:me.name, team:me.team, rollen:team?team.mitglieder[pid].rollen:[]}:null,
    meinTeam:team?{id:team.id, name:team.name, d:team.d, abgegeben:team.abgegeben, verlauf:ohneBilder(team.verlauf), summe:rund(team.summe), lager:rund(team.lager), punkte:team.punkte, ausgaben:ausgaben(L,team.d),
      stueckkosten:stueckkosten(L,team,team.d), schaetzung:L.phase==='spiel'?schaetzung(L,team):null,
      beitraege:Object.entries(team.mitglieder).map(([id,p])=>({name:p.name, rollen:p.rollen, ich:id===pid, text:team.rat&&team.rat.q===L.quartal?team.rat.von[id]||'':''})),
      kalk:L.phase==='spiel'?kalkAnsicht(L,team):null,
      challenge:chalAnsicht(L,team,team.mitglieder[pid]?team.mitglieder[pid].rollen:[]),
      entwuerfe:entwurfAnsicht(L,team,pid),
      szenario:L.phase==='lobby'?null:szenAnsicht(L,team),
      aufgabe:aufgabeAnsicht(L,team,pid),
      quiz:team.quiz&&team.quiz.q===L.quartal?SZ.oeffentlich(team.quiz):null,
      verhandlung:team.verh&&team.verh.q===L.quartal?Object.assign({},team.verh.v,{minimum:undefined, forderung:undefined}):null}:null};
}

function adressen(){ return Object.values(os.networkInterfaces()).flat().filter(x=>x&&x.family==='IPv4'&&!x.internal).map(x=>x.address); }

const neuesTeam=(L,id,name)=>({id, name, mitglieder:{}, d:Object.assign(standardEntscheidung(),{menge:startMenge(L)}), abgegeben:false, verlauf:[], summe:0, bild:50, bekannt:[.08,.08,.08], lager:0, lagerwert:0, stueckFaktor:1, letzteVersion:'basis', punkte:{facette:0,design:0,anteil:0,gewinn:0,bild:0,quiz:0,team:0,gesamt:0}, schief:Math.random()*2-1});

function aktion(body,lokal){
  const a=body.a;
  if(a==='info') return {adressen:adressen(), port:PORT, lokal};
  if(a==='spiele'){ muss(lokal,'Nur am Lehrer-PC.'); return {spiele:Object.values(LOBBYS).sort((x,y)=>y.erstellt-x.erstellt).slice(0,8).map(L=>({code:L.code, hk:L.hk, produkt:L.produkt.n, phase:L.phase, runde:L.quartal, runden:L.quartale, teams:Object.keys(L.teams).length, erstellt:L.erstellt, solo:!!L.solo, pid:L.solo?L.testPid:undefined}))}; }
  if(a==='neu'){
    muss(lokal,'Eine Runde kann nur am Lehrer-PC angelegt werden (http://localhost).');
    const los=clamp(Math.round(+body.los)||1,1,MARKT.length), pr=body.produkt||{};
    muss(+pr.preis>0,'Produktdaten fehlen.');
    let code; do code=zufall(4); while(LOBBYS[code]);
    const L={code, hk:zufall(16), erstellt:Date.now(), los, produkt:{n:text(pr.n,60), preis:+pr.preis, kunden:(pr.kunden||[]).slice(0,3).map(x=>text(x,60))},
      quartale:clamp(Math.round(+body.quartale)||6,3,12), minuten:clamp(Math.round(+body.minuten)||12,2,45), staerke:['leicht','mittel','schwer'].includes(body.staerke)?body.staerke:'mittel',
      phase:'lobby', quartal:1, frist:0, teams:{}, spieler:{}, marktverlauf:[]};
    L.m=marktVon(los,body.markt); L.gebiet=text(body.gebiet,60)||'Deutschland';
    /* Sortiment: nach je drei Runden kommt ein weiteres Produkt der Firma dran */
    L.sortiment=[{los:L.los, produkt:L.produkt, m:L.m}];
    (Array.isArray(body.sortiment)&&body.produktwechsel?body.sortiment:[]).slice(0,2).forEach(x=>{ const n=clamp(Math.round(+x.los)||1,1,MARKT.length), p=x.produkt||{}; if(+p.preis>0) L.sortiment.push({los:n, produkt:{n:text(p.n,60), preis:+p.preis, kunden:(p.kunden||[]).slice(0,3).map(k=>text(k,60))}, m:marktVon(n,x.markt)}); });
    L.plan={}; const plan=body.plan||{5:'gesund',8:'kinder'}; Object.keys(plan).forEach(q=>{ if(KRISEN[plan[q]]) L.plan[+q]=plan[q]; });
    L.tutorial=body.tutorial!==false;
    L.szenModus=['gemischt','kopie','billig','premium'].includes(body.szenarien)?body.szenarien:'gemischt'; L.szenStart=Math.floor(Math.random()*3);
    L.show={nr:0,seite:0,aktiv:false}; L.berichte={}; L.meldungen=[]; L.pause=0;
    const namen=trendNamenFuer(los).sort(()=>Math.random()-.5); L.trends={}; for(let q=1;q<=L.quartale;q++) L.trends[q]=namen[(q-1)%namen.length];
    L.bots=botStart(L); LOBBYS[code]=L; speichern();
    return {code, hk:L.hk};
  }
  const L=LOBBYS[text(body.code,8).toUpperCase()]; muss(L,'Diese Runde gibt es nicht. Prüfe den Code.');
  if(a==='beitreten'){
    const name=text(body.name,20); muss(name,'Bitte gib deinen Vornamen ein.');
    muss(Object.keys(L.spieler).length<60,'Die Runde ist voll.');
    muss(!Object.values(L.spieler).some(p=>p.name.toLowerCase()===name.toLowerCase()),'Der Name ist schon vergeben.');
    const pid=zufall(12); L.spieler[pid]={name, team:null}; speichern(); return {pid};
  }
  if(a.startsWith('h_')){
    muss(body.hk===L.hk,'Kein Zugriff.');
    if(a==='h_als'){ /* Lehrkraft sieht die Ansicht einer Person, nur lesend */
      let id;
      if(body.team){ const tm=L.teams[body.team]; muss(tm,'Dieses Team gibt es nicht (mehr).');
        id=Object.keys(tm.mitglieder).find(k=>tm.mitglieder[k].rollen.includes('leitung'))||Object.keys(tm.mitglieder)[0]; muss(id,'Das Team hat noch niemanden.'); }
      else { const e=Object.entries(L.spieler).find(([,p])=>p.name===text(body.name,20)); muss(e,'Diese Person ist nicht (mehr) in der Runde.'); id=e[0]; }
      const tmp=!L.spieler[id]; if(tmp){ const tm=L.teams[body.team]; L.spieler[id]={name:tm.mitglieder[id].name, team:tm.id}; }
      let v; try{ v=ansicht(L,id); } finally { if(tmp) delete L.spieler[id]; }
      if(v.ich) v.ich=Object.assign({},v.ich,{pid:undefined}); return Object.assign(v,{zuschauer:true});
    }
    if(a==='h_start'){ muss(L.phase==='lobby','Läuft schon.');
      Object.values(L.teams).forEach(t=>{ if(!Object.keys(t.mitglieder).length) delete L.teams[t.id]; else if(t.ki==null){ rollenAuffuellen(t); szenZuteilen(L,t); } });
      muss(Object.keys(L.teams).length>=1,'Es gibt noch kein Team.'); L.phase='spiel'; L.show={nr:0,seite:0,aktiv:true}; }
    else if(a==='h_weiter'){ muss(L.phase==='spiel','Nicht im Spiel.'); muss(!L.show.aktiv,'Erst die Präsentation beenden.'); muss(+body.quartal===L.quartal,'Dieses Quartal ist schon ausgewertet.'); auswerten(L); }
    else if(a==='h_ende'){ L.phase='ende'; L.show.aktiv=false; }
    else if(a==='h_show'){
      if(body.zu){ const lief=L.show.aktiv; L.show.aktiv=false; if(L.phase==='spiel'&&lief){ L.frist=Date.now()+L.minuten*60000; L.pause=0; kiAlle(L); L.rundenStart=abbild(L); } }
      else if(body.nr!=null){ muss(+body.nr===0||L.berichte[+body.nr],'Dazu gibt es keinen Bericht.'); L.show={nr:+body.nr,seite:0,aktiv:true}; }
      else L.show.seite=clamp(Math.round(+body.seite)||0,0,40); }
    else if(a==='h_timer'){ muss(L.phase==='spiel'&&!L.show.aktiv,'Erst im laufenden Quartal.'); const s=clamp(Math.round(+body.sekunden)||0,0,3600); L.timer=s?Date.now()+s*1000:0; }
    else if(a==='h_zeit'){ muss(L.phase==='spiel','Nicht im Spiel.'); L.frist=Math.max(Date.now(),L.frist)+clamp(+body.minuten||0,-30,30)*60000; }
    else if(a==='h_pause'){ muss(L.phase==='spiel','Nicht im Spiel.'); if(L.pause){ const weg=Date.now()-L.pause; L.frist+=weg; Object.values(L.teams).forEach(t=>{ if(t.chal) t.chal.ende+=weg; }); L.pause=0; } else L.pause=Date.now(); }
    else if(a==='h_meldung'){ const m=text(body.text,160); muss(m,'Bitte einen Text eingeben.'); L.meldungen.push({q:L.quartal, text:m, faktor:clamp(+body.faktor||1,.5,1.5)}); }
    else if(a==='h_sterne'){ const tm=L.teams[body.team]; muss(tm&&tm.d.plakat,'Dieses Team hat noch kein Plakat.'); tm.d.sterne=clamp(Math.round(+body.n)||0,0,3); }
    else if(a==='h_test'){
      muss(L.phase==='lobby','Den Testmodus richtet man in der Lobby ein.');
      const n=clamp(Math.round(+body.anzahl)||3,1,5);
      KI_ARTEN.slice(0,n).forEach((k,i)=>{ if(Object.values(L.teams).some(t=>t.name===k.name)||Object.keys(L.teams).length>=10) return; const id=zufall(6);
        L.teams[id]=neuesTeam(L,id,k.name); L.teams[id].ki=i; L.teams[id].mitglieder['ki'+id]={name:'🤖 '+k.art, rollen:Object.keys(ROLLEN)}; });
      if(body.mitspielen && !(L.testPid&&L.spieler[L.testPid])){ const pid=zufall(12), id=zufall(6);
        L.teams[id]=neuesTeam(L,id,body.solo?'Dein Team':'Mein Testteam'); if(body.solo) L.solo=true; L.teams[id].mitglieder[pid]={name:'Testperson', rollen:Object.keys(ROLLEN)}; L.spieler[pid]={name:'Testperson', team:id}; L.testPid=pid; }
      L.test=true;
    }
    else if(a==='h_autozug'){ muss(L.test&&L.phase==='spiel'&&!L.show.aktiv,'Nur im Testmodus während eines Quartals.'); const me=L.spieler[L.testPid]; muss(me&&L.teams[me.team],'Kein Testteam.'); const t=L.teams[me.team]; kiZug(L,t,KI_ARTEN[4]); t.abgegeben=true; }
    else if(a==='h_verlaengern'){
      muss(L.phase!=='lobby','Erst das Spiel starten.'); muss(L.quartale<30,'Mehr als 30 Runden gehen nicht.');
      const vorbei=L.phase==='ende'; L.quartale++;
      const moeglich=trendNamenFuer(L.los); L.trends[L.quartale]=moeglich[(L.quartale*3)%moeglich.length];
      if(vorbei){ L.quartal=L.quartale; sortimentSetzen(L); }
      if(L.quartale%3===0) L.plan[L.quartale]=Object.keys(KRISEN)[(L.quartale/3)%Object.keys(KRISEN).length|0];
      if(vorbei){ L.phase='spiel'; L.quartal=L.quartale; L.show.aktiv=false; L.frist=Date.now()+L.minuten*60000; L.pause=0; L.timer=0;
        Object.values(L.teams).forEach(t=>{ t.abgegeben=false; });
        kiAlle(L); }
    }
    else if(a==='h_minuten'){ const alt=L.minuten; L.minuten=clamp(Math.round(+body.minuten)||12,5,45); if(L.phase==='spiel'&&!L.show.aktiv) L.frist+=(L.minuten-alt)*60000; }
    else if(a==='h_sichern'){ L.sicherung={zeit:Date.now(), runde:L.quartal, stand:abbild(L)}; }
    else if(a==='h_laden'){ muss(L.sicherung,'Es gibt noch keinen gespeicherten Stand.'); zuruecksetzenAuf(L,L.sicherung.stand); }
    else if(a==='h_reset'){
      muss(L.phase!=='lobby','Das Spiel hat noch nicht begonnen.');
      if(body.was==='runde'){ muss(L.rundenStart,'Es gibt nichts zurückzusetzen.'); zuruecksetzenAuf(L,L.rundenStart); }
      else { L.phase='lobby'; L.quartal=1; L.marktverlauf=[]; L.berichte={}; L.meldungen=[]; L.show={nr:0,seite:0,aktiv:false}; L.pause=0; L.timer=0; if(L.sortiment){ const e=L.sortiment[0]; L.los=e.los; L.produkt=e.produkt; L.m=e.m; } L.bots=botStart(L); delete L.rundenStart;
        Object.values(L.teams).forEach(t=>{ const n=neuesTeam(L,t.id,t.name); n.mitglieder=t.mitglieder; if(t.ki!=null) n.ki=t.ki; if(t.szen) n.szen=t.szen; L.teams[t.id]=n; }); }
    }
    else if(a==='h_lang'){ L.lang=!!body.an; L.show.seite=0; }
    else if(a==='h_staerke'){ muss(['leicht','mittel','schwer'].includes(body.staerke),'Unbekannte Stärke.'); L.staerke=body.staerke; }
    else if(a==='h_ereignis'){ const q=+body.quartal; muss(q>=L.quartal&&q<=L.quartale,'Dieses Quartal ist vorbei.'); if(KRISEN[body.id]) L.plan[q]=body.id; else delete L.plan[q]; if(q===L.quartal) Object.values(L.teams).forEach(t=>{ t.d.krise=null; t.abgegeben=false; }); }
    else if(a==='h_trend'){ const q=+body.quartal; muss(q>=L.quartal&&q<=L.quartale&&TRENDS[body.id],'Ungültiger Wunsch.'); L.trends[q]=body.id; }
    else if(a==='h_oeffnen'){ const tm=L.teams[body.team]; muss(tm,'Team fehlt.'); tm.abgegeben=false; L.timer=0; }
    else if(a==='h_rolle'){ muss(ROLLEN[body.rolle],'Unbekannte Rolle.'); Object.values(L.teams).forEach(tm=>{ const p=Object.values(tm.mitglieder).find(p=>p.name===body.name); if(p) p.rollen=p.rollen.includes(body.rolle)?p.rollen.filter(r=>r!==body.rolle):p.rollen.concat(body.rolle); }); }
    else if(a==='h_entfernen'){ const e=Object.entries(L.spieler).find(([,p])=>p.name===body.name); if(e){ if(e[1].team){ const tm=L.teams[e[1].team]; delete tm.mitglieder[e[0]]; rollenVerteilen(tm); } delete L.spieler[e[0]]; } }
    if(a!=='h_status') speichern();
    return ansicht(L,null,true);
  }
  const me=L.spieler[body.pid]; muss(me,'Du bist nicht (mehr) angemeldet.');
  const team=me.team?L.teams[me.team]:null;
  if(a==='status') return ansicht(L,body.pid);
  if(a==='team'){
    muss(L.phase!=='ende','Das Spiel ist vorbei.');
    muss(!team||L.phase==='lobby','Teamwechsel geht nur in der Lobby.');
    muss(!(body.team&&L.teams[body.team]&&L.teams[body.team].ki!=null),'Diesem KI-Team kann man nicht beitreten.');
    if(team){ delete team.mitglieder[body.pid]; if(!Object.keys(team.mitglieder).length) delete L.teams[team.id]; else rollenVerteilen(team); me.team=null; }
    let ziel=body.team?L.teams[body.team]:null;
    if(!ziel && body.name){
      muss(L.phase==='lobby','Neue Teams nur in der Lobby.'); muss(Object.keys(L.teams).length<10,'Mehr als 10 Teams gehen nicht.');
      const name=text(body.name,24); muss(name && !Object.values(L.teams).some(t=>t.name.toLowerCase()===name.toLowerCase()),'Dieser Teamname ist schon vergeben.');
      const id=zufall(6);
      ziel=L.teams[id]=neuesTeam(L,id,name);
    }
    if(ziel){ muss(Object.keys(ziel.mitglieder).length<5,'Das Team ist voll: fünf Rollen, fünf Personen. Gründet ein weiteres Team.'); me.team=ziel.id; ziel.mitglieder[body.pid]={name:me.name, rollen:[]}; rollenVerteilen(ziel); if(L.phase==='spiel') szenZuteilen(L,ziel); }
    speichern(); return ansicht(L,body.pid);
  }
  muss(team,'Du bist in keinem Team.');
  const ich=team.mitglieder[body.pid];
  if(a==='chat'){
    const m=text(body.text,200); muss(m,'Leere Nachricht.'); team.chat=(team.chat||[]).concat({von:ich.name, text:m}).slice(-30); speichern(); return ansicht(L,body.pid);
  }
  if(a==='einverstanden'){
    muss(L.phase==='spiel' && !L.show.aktiv,'Gerade nicht möglich.'); team.ok=team.ok||{}; if(team.ok[body.pid]) delete team.ok[body.pid]; else team.ok[body.pid]=true; speichern(); return ansicht(L,body.pid);
  }
  if(a==='beitrag'){
    muss(L.phase==='spiel' && !L.show.aktiv && !L.pause,'Gerade nicht möglich.'); const m=text(body.text,240); muss(m.length>=15,'Schreibt mindestens einen ganzen Satz (15 Zeichen).');
    team.rat=team.rat&&team.rat.q===L.quartal?team.rat:{q:L.quartal, von:{}}; team.rat.von[body.pid]=m; speichern(); return ansicht(L,body.pid);
  }
  if(a==='chal_start'||a==='chal_test') muss(CHAL_AN,'Die Design-Challenge ist ausgeschaltet.');
  if(a==='chal_start'){
    muss(L.phase==='spiel' && !L.show.aktiv && !L.pause && !abgelaufen(L),'Gerade nicht möglich.'); muss(!team.abgegeben,'Ihr habt schon abgegeben.');
    if(!chalVon(L,team)){ team.chal={q:L.quartal, los:L.los, ende:Date.now()+CHAL_SEKUNDEN*1000, versuche:[], bestes:null, sterne:0, punkte:0}; speichern(); }
    return ansicht(L,body.pid);
  }
  if(a==='chal_test'){
    muss(L.phase==='spiel' && !L.show.aktiv && !L.pause && !abgelaufen(L),'Gerade nicht möglich.'); muss(!team.abgegeben,'Ihr habt schon abgegeben.');
    muss(ich.rollen.includes('produkt'),'Den Entwurf zeigt „'+ROLLEN.produkt+'“.');
    const x=chalVon(L,team); muss(x,'Startet zuerst die Challenge.'); muss(Date.now()<=x.ende+2000,'Die Zeit ist abgelaufen.'); muss(x.versuche.length<CHAL_VERSUCHE,'Alle Versuche sind verbraucht.');
    const design=pruefeWert(L,'design',body.design), b=VH.mkBewerte(chalAufgabe(L),design);
    x.versuche.push({sterne:b.sterne, punkte:b.punkte, teile:b.teile, kosten:VH.mkKosten(design), stimmen:chalStimmen(L,b.teile)});
    if(!x.bestes||b.punkte>x.punkte){ x.bestes=b; x.sterne=b.sterne; x.punkte=b.punkte; team.d.design=design; }
    chalPunkte(team,L.quartal,x.punkte); speichern(); return ansicht(L,body.pid);
  }
  if(a==='kalk_pruefen'){
    muss(L.phase==='spiel' && !L.show.aktiv && !L.pause && !abgelaufen(L),'Gerade nicht möglich.'); muss(frei(L,'kalk'),'Die Kalkulation kommt in einer späteren Runde.');
    muss(ich.rollen.includes('controlling'),'Das rechnet „'+ROLLEN.controlling+'“.');
    const s=team.kalk&&team.kalk.q===L.quartal?team.kalk:{q:L.quartal, versuche:0, richtig:[false,false,false]};
    muss(s.versuche<3,'Die drei Versuche sind aufgebraucht.');
    const soll=kalkWerte(L,team).loesung, ist=[0,1,2].map(i=>{ const v=String((body.werte||[])[i]??'').trim().replace(/\./g,'').replace(',','.'); return v===''?NaN:+v; });
    s.antworten=(body.werte||[]).slice(0,3).map(x=>text(x,12)); s.versuche++;
    s.richtig=soll.map((x,i)=>Number.isFinite(ist[i])&&Math.abs(ist[i]-x)<=Math.max(i===2?1.5:.05,Math.abs(x)*.015));
    team.kalk=s; speichern(); return ansicht(L,body.pid);
  }
  if(a.startsWith('quiz_')){
    muss(L.phase==='spiel' && !L.show.aktiv && !L.pause && !abgelaufen(L),'Gerade läuft keine Quizshow.');
    const jetzt=team.quiz&&team.quiz.q===L.quartal?team.quiz:null;
    if(a==='quiz_start'){ muss(frei(L,'quiz'),'Die Quizshow startet in Runde 2.'); muss(!jetzt,'In dieser Runde habt ihr schon gespielt.'); team.quiz=SZ.start(L.quartal); }
    else {
      muss(jetzt&&jetzt.status==='laeuft','Es läuft kein Quiz.');
      if(a==='quiz_antwort') muss(+body.nr===jetzt.nr && SZ.antworte(jetzt,Math.round(+body.i)),'Diese Frage ist schon beantwortet.');
      else if(a==='quiz_joker') muss(SZ.joker(jetzt,String(body.art)),'Diesen Joker habt ihr nicht mehr.');
      else if(a==='quiz_stop') muss(SZ.aufhoeren(jetzt),'Hier kann man nicht aussteigen.');
      else throw new Fehler('Unbekannte Aktion.');
      if(jetzt.status==='fertig') quizGutschrift(L,team,jetzt.punkte);
    }
    speichern(); return ansicht(L,body.pid);
  }
  if(a.startsWith('verh_')){
    muss(L.phase==='spiel' && !L.show.aktiv && !L.pause && !abgelaufen(L),'Gerade kann nicht verhandelt werden.'); muss(!team.abgegeben,'Eure Entscheidungen sind schon abgegeben.');
    muss(ich.rollen.includes('werbung'),'Verhandeln darf die Rolle „'+ROLLEN.werbung+'“.');
    muss(!L.tutorial || L.quartal>=STUFEN.star,'Das wird erst in einem späteren Quartal freigeschaltet.');
    const jetzt=team.verh&&team.verh.q===L.quartal?team.verh:null;
    if(a==='verh_start'){
      const star=String(body.star); muss(Object.prototype.hasOwnProperty.call(VH.VH_STAR,star),'Unbekannter Star.');
      muss(!jetzt,'Pro Quartal ist nur eine Verhandlung möglich.'); muss(team.d.star!==star,'Diese Person steht schon bei euch unter Vertrag.');
      const h=halter(L,star,team.id);
      team.verh={q:L.quartal, v:VH.vhStart(star, h?h.d.honorar||1:0)};
    } else {
      muss(jetzt,'Es läuft keine Verhandlung.');
      if(a==='verh_frage') muss(VH.vhFrage(jetzt.v,Math.round(+body.i)),'Diese Frage geht nicht.');
      else if(a==='verh_angebot'){
        const f=Math.round((+body.faktor||0)*100)/100, star=jetzt.v.star;
        const probe=Object.assign({},team.d,{star, honorar:f}), grenze=QUARTALSBUDGET*skala(L);
        muss(ausgaben(L,probe)<=grenze,'Dieses Honorar sprengt euer Quartalsbudget.');
        muss(VH.vhAngebot(jetzt.v,f,String(body.arg)),'Ungültiges Angebot (40 bis 250 %).');
        if(jetzt.v.status==='deal'){
          const h=halter(L,star,team.id);
          if(h){ h.d.star='keiner'; h.d.honorar=1; h.ok={}; h.abgegeben=false;
            L.meldungen.push({q:L.quartal, text:VH.VH_STAR[star].n+' wechselt von Team '+h.name+' zu Team '+team.name+'!', faktor:1}); }
          team.d=probe; team.ok={};
        }
      } else throw new Fehler('Unbekannte Aktion.');
    }
    speichern(); return ansicht(L,body.pid);
  }
  if(a==='setze'||a==='abgeben') muss(!abgelaufen(L),'Die Zeit ist abgelaufen. Eure Entscheidungen sind gesperrt.');
  if(a==='rolle'){
    muss(L.phase==='lobby','Rollen werden in der Lobby verteilt.'); muss(ROLLEN[body.rolle],'Unbekannte Rolle.');
    if(!ich.rollen.includes(body.rolle)){ const anderer=Object.values(team.mitglieder).find(p=>p!==ich&&p.rollen.includes(body.rolle));
      if(anderer){ const tausch=anderer.rollen; anderer.rollen=ich.rollen; ich.rollen=tausch; } else ich.rollen.push(body.rolle); }
  } else if(a==='antwort'){
    muss(L.phase==='spiel' && !L.show.aktiv && !L.pause,'Gerade kann nichts geändert werden.'); muss(!team.abgegeben,'Eure Entscheidungen sind schon abgegeben.');
    aufgabeBeantworten(L,team,ich,body);
  } else if(a==='entwurf'||a==='waehle'){
    muss(L.phase==='spiel' && !L.show.aktiv && !L.pause,'Gerade kann nichts geändert werden.'); muss(L.quartal===ABSTIMMUNG_Q,'Entwürfe und Abstimmung gibt es nur in Runde 4.'); muss(!team.abgegeben,'Eure Entscheidungen sind schon abgegeben.');
    team.entw=team.entw||{liste:[], wahl:{}, n:0};
    const e=team.entw;
    if(a==='entwurf'){
      const design=pruefeWert(L,'design',body.design), alt=e.liste.find(x=>x.pid===body.pid);
      if(alt) alt.design=design; else e.liste.push({id:'e'+(++e.n), pid:body.pid, name:ich.name, design});
      if(Object.keys(team.mitglieder).length===1) e.wahl[body.pid]=(alt||e.liste[e.liste.length-1]).id;
      if(e.gewinner&&alt&&alt.id===e.gewinnerId) team.d=Object.assign({},team.d,{design}); /* Siegerentwurf überarbeitet */
    } else { muss(e.liste.some(x=>x.id===body.id),'Diesen Entwurf gibt es nicht.'); e.wahl[body.pid]=body.id; }
    entwurfPruefen(team);
  } else if(a==='setze'){
    if(body.feld==='design') muss(L.quartal!==ABSTIMMUNG_Q,'In Runde 4 reicht jede Person einen Entwurf ein. Danach stimmt ihr ab.');
    muss(L.phase==='spiel' && !L.show.aktiv && !L.pause,'Gerade kann nichts geändert werden.'); muss(!team.abgegeben,'Eure Entscheidungen sind schon abgegeben.');
    const rolle=Object.keys(FELDER).find(r=>FELDER[r].includes(body.feld)); muss(rolle,'Unbekanntes Feld.');
    muss(ich.rollen.includes(rolle),`Das entscheidet die Rolle „${ROLLEN[rolle]}“.`);
    muss(!L.tutorial || L.quartal>=(STUFEN[body.feld]||1),'Das wird erst in einem späteren Quartal freigeschaltet.');
    const probe=Object.assign({},team.d,{[body.feld]:pruefeWert(L,body.feld,body.wert)});
    team.gesetzt=Object.assign({},team.gesetzt,{[body.feld]:true});
    if(body.feld==='plakat' && probe.plakat!==team.d.plakat) probe.sterne=0; /* neues Plakat wird neu bewertet */
    if(body.feld==='star' && probe.star!==team.d.star){ probe.honorar=1; const h=probe.star!=='keiner'&&halter(L,probe.star,team.id); muss(!h,h?'Unter Vertrag bei Team '+h.name+'. Ihr könnt die Person nur durch eine Verhandlung abwerben.':''); }
    const grenze=QUARTALSBUDGET*skala(L);
    muss(ausgaben(L,probe)<=grenze || ausgaben(L,probe)<=ausgaben(L,team.d),'Dafür reicht euer Quartalsbudget nicht.');
    if(JSON.stringify(probe)!==JSON.stringify(team.d) && body.feld!=='strategie') team.ok={}; /* neue Pläne: neu zustimmen */
    team.d=probe;
  } else if(a==='abgeben'){
    muss(L.phase==='spiel' && !L.show.aktiv && !L.pause,'Gerade nicht möglich.'); muss(ich.rollen.includes('leitung'),'Nur die Teamleitung gibt ab.');
    if(body.zurueck) team.abgegeben=false;
    else { if(L.quartal===ABSTIMMUNG_Q&&team.entw&&!team.entw.gewinner) entwurfEntscheiden(team);
      muss(!kriseJetzt(L)||team.d.krise!=null,'Entscheidet zuerst, wie ihr mit der Krise umgeht.'); muss(L.solo||L.quartal<3||team.d.strategie.length>=40,'Schreibt eine kurze Begründung eurer Strategie (mindestens 40 Zeichen).'); if(L.quartal<=3){ const auf=(team.auf&&team.auf[L.quartal])||{}, offen=Object.keys(ROLLEN).filter(r=>!auf[r]).map(r=>ROLLEN[r]); muss(L.solo||!offen.length,'Es fehlt noch der Beitrag von: '+offen.join(', ')+'.'); } const fehlt=Object.entries(team.mitglieder).filter(([id])=>id!==body.pid && !(team.ok||{})[id]).map(([,p])=>p.name); muss(!fehlt.length,'Noch nicht einverstanden: '+fehlt.join(', ')+'. Sprecht euch ab.'); team.abgegeben=true; if(L.solo){ speichern(); auswerten(L); } }
  } else throw new Fehler('Unbekannte Aktion.');
  speichern(); return ansicht(L,body.pid);
}

const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://x');
  const ip=req.socket.remoteAddress||'', lokal=/^(::1|127\.|::ffff:127\.)/.test(ip);
  const json=(code,o)=>{ res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(o)); };
  if(req.method==='POST' && url.pathname==='/api/wettbewerb'){
    let roh='';
    req.on('data',c=>{ roh+=c; if(roh.length>60000) req.destroy(); });
    req.on('end',()=>{ try{ json(200,aktion(JSON.parse(roh||'{}'),lokal)); }catch(e){ if(!(e instanceof Fehler)) console.error(e); json(e instanceof Fehler?400:500,{error:e instanceof Fehler?e.message:'Serverfehler'}); } });
    return;
  }
  if(req.method==='GET' && (url.pathname==='/'||url.pathname==='/index.html')){
    const zip=/\bgzip\b/.test(req.headers['accept-encoding']||''), st=fs.statSync(APP);
    if(!seite||seite.zeit!==st.mtimeMs){ const roh=fs.readFileSync(APP); seite={zeit:st.mtimeMs, roh, gz:zlib.gzipSync(roh,{level:6})}; }
    res.writeHead(200,Object.assign({'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'},zip?{'Content-Encoding':'gzip'}:{})); res.end(zip?seite.gz:seite.roh); return;
  }
  res.writeHead(404); res.end('Nicht gefunden');
});
if(require.main===module) server.listen(PORT,HOST,()=>{
  console.log('\n  Kampagnen-Wettbewerb läuft.\n');
  console.log('  Lehrkraft (an diesem PC):  http://localhost:'+PORT+'/?leitung');
  adressen().forEach(a=>console.log('  Schüler im selben Netz:    http://'+a+':'+PORT+'/'));
  console.log('\n  Dieses Fenster offen lassen. Beenden mit Strg+C.\n');
});
module.exports={aktion, LOBBYS, setzeExtern, Fehler};

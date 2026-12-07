/* ---------- Verhandlung mit den Parodie-Werbegesichtern (läuft im Browser und auf dem Server) ---------- */
const VH_STAR={
  micro:{n:'Mira Wolters', rolle:'Lokal-Influencerin', liebt:'werte', hasst:'geld',
    antworten:['Ich werbe nur für Dinge, die ich selbst benutzen würde und die ehrlich hergestellt sind.','Am schlimmsten war eine Firma, die dachte, mit Geld sei alles erledigt.','Meine Leute merken sofort, wenn etwas gekauft klingt.']},
  creator:{n:'Julian Bumm', rolle:'YouTuber', liebt:'freiheit', hasst:'sicherheit',
    antworten:['Meine Videos lebe ich selbst. Drehbücher von Firmen lese ich nicht vor.','Jahresverträge? Da bekomme ich Ausschlag.','Wenn ich verrückte Ideen ausprobieren darf, rechne ich auch anders.']},
  sport:{n:'Manu Neumeier', rolle:'Torwart', liebt:'gutes', hasst:'freiheit',
    antworten:['Mir ist wichtig, dass etwas für den Nachwuchssport übrig bleibt.','Chaos mag ich nicht. Ich will wissen, was ich tun soll.','Ein Verein in meiner Heimat braucht dringend neue Tore.']},
  kult:{n:'Till Baulitz', rolle:'Sänger & Podcaster', liebt:'buehne', hasst:'werte',
    antworten:['Ich brauche den großen Auftritt: Licht, Nebel, meine eigene Edition!','Bitte keine Vorträge über Bescheidenheit.','Wenn alle hinschauen, bin ich in Bestform.']},
  pop:{n:'Helena Fischmann', rolle:'Schlagerstar', liebt:'sicherheit', hasst:'gutes',
    antworten:['Mein Management plant Jahre im Voraus. Verlässlichkeit zählt.','Spendenaktionen organisiere ich lieber privat.','Ein langfristiger Vertrag ist mir mehr wert als ein schneller Scheck.']}
};
const VH_FRAGEN=['Was ist Ihnen bei einer Partnerschaft am wichtigsten?','Was hat Sie bei früheren Angeboten gestört?','Wann sagen Sie mit Begeisterung zu?'];
const VH_ARGUMENTE={geld:'Wir zahlen sofort und mit Erfolgsbonus.', freiheit:'Sie entscheiden selbst, wie die Werbung aussieht.', werte:'Unser Produkt ist ehrlich und nachhaltig, schauen Sie sich die Herstellung an.', gutes:'Von jedem Verkauf geht ein Betrag an ein Nachwuchsprojekt.', buehne:'Wir machen daraus eine große Show mit Ihrer eigenen Edition.', sicherheit:'Wir bieten eine langfristige, planbare Zusammenarbeit.'};
function vhStart(star, halterFaktor){
  const s=VH_STAR[star], extra=halterFaktor?Math.max(0,halterFaktor-.9)+.15:0;
  const hallo=halterFaktor?'Ihr wollt mich abwerben? Ich habe schon einen Vertrag. Da müsst ihr mehr bieten.':'Hallo! Mein Management sagt, ihr habt ein Angebot für mich.';
  return {star, geduld:4, forderung:1.35+extra, minimum:.85+extra, fragen:2, gefragt:[], genutzt:[], status:'laeuft', faktor:0, log:[['star', s.n+': '+hallo]]};
}
function vhFrage(v,i){
  if(v.status!=='laeuft'||v.fragen<1||v.gefragt.includes(i)||!VH_FRAGEN[i]) return false;
  v.fragen--; v.gefragt.push(i); v.log.push(['ich',VH_FRAGEN[i]],['star',VH_STAR[v.star].antworten[i]]); return true;
}
function vhAngebot(v,faktor,arg){
  if(v.status!=='laeuft'||!VH_ARGUMENTE[arg]||v.genutzt.includes(arg)||!(faktor>=.4&&faktor<=2.5)) return false;
  const s=VH_STAR[v.star], proz=Math.round(faktor*100);
  v.genutzt.push(arg); v.log.push(['ich',`${VH_ARGUMENTE[arg]} Unser Angebot: ${proz} % des Listenhonorars.`]);
  let wort;
  if(arg===s.liebt){ v.forderung-=.22; v.minimum-=.15; wort='Oh, das trifft genau meinen Nerv. '; }
  else if(arg===s.hasst){ v.geduld-=1; wort='Damit kriegt ihr mich eher nicht. '; }
  else { v.forderung-=.04; wort='Klingt nett. '; }
  if(faktor>=v.forderung-.001 || (faktor>=v.minimum-.001 && v.geduld<=2)){
    v.status='deal'; v.faktor=faktor; v.log.push(['star',wort+'Abgemacht! Ich bin dabei.']); return true;
  }
  if(faktor<v.minimum*.75){ v.geduld-=2; wort+='So ein niedriges Angebot ist fast beleidigend. '; } else v.geduld-=1;
  v.forderung=Math.max(v.minimum, v.forderung-Math.max(0,v.forderung-faktor)*.35);
  if(v.geduld<=0){ v.status='weg'; v.log.push(['star',wort+'Ich glaube, das wird nichts. Auf Wiedersehen.']); }
  else v.log.push(['star',wort+`Unter ungefähr ${Math.ceil(v.forderung*20)*5} % sehe ich das nicht.`]);
  return true;
}
/* ---------- Materialien: Kosten, Eigenschaften, Kundengeschmack (App und Server rechnen gleich) ---------- */
/* f: Faktor auf die Herstellkosten */
const MK_MAT={
  matt:{f:.96,n:'Kunststoff matt'}, glanz:{f:1.01,n:'Hochglanz-Kunststoff'}, metall:{f:1.16,n:'Edelstahl / Alu'}, chrom:{f:1.2,n:'Chrom'},
  gummi:{f:1,n:'Gummi'}, stoff:{f:1.04,n:'Stoff / Recycling-Nylon'}, leder:{f:1.18,n:'Leder / Apfelleder'}, holz:{f:1.1,n:'Holz / Bambus'},
  kork:{f:1.07,n:'Kork'}, karton:{f:.9,n:'Karton / Papier'}, carbon:{f:1.35,n:'Carbon'}, glas:{f:1.12,n:'Glas'}
};
/* Welche Materialien bei welchem Produkt (1–20) sinnvoll sind */
const MK_ERLAUBT=[
  'matt glanz metall glas holz kork gummi','stoff gummi glanz leder','matt glanz metall karton glas','matt glanz metall chrom carbon holz gummi',
  'matt glanz metall chrom holz leder gummi carbon','stoff leder kork gummi matt','matt glanz carbon kork','glas metall karton holz kork',
  'karton metall matt glanz stoff','stoff leder gummi kork glanz','karton glas matt metall stoff','karton matt glanz glas metall',
  'matt glanz metall chrom gummi leder stoff carbon holz','matt glanz glas metall karton','karton leder stoff kork holz matt','matt glanz metall chrom holz glas carbon kork',
  'matt glanz metall chrom gummi holz carbon leder','karton matt glanz metall','gummi kork stoff matt','glas matt glanz karton metall'
].map(x=>x.split(' '));
const MK_NATUR=['holz','kork','karton','stoff','leder'], MK_EDEL=['metall','chrom','glas','carbon','leder'], MK_PLASTIK=['matt','glanz'];
function mkEigenschaften(g){
  if(!g) return [];
  const vol=g.w*g.h*g.d/1e6, e=[], m=g.mats||[];
  if((g.w+g.d)/2<=90) e.push('schlank'); if(vol>=1.15) e.push('gross'); if(vol<=.8) e.push('kompakt');
  if(m.some(x=>MK_NATUR.includes(x))) e.push('natur'); if(m.some(x=>MK_EDEL.includes(x))) e.push('edel');
  if(g.v||g.muster) e.push('besonders'); if(g.bunt) e.push('bunt'); if(g.druck) e.push('individuell');
  return e;
}
function mkMaterialFaktor(mats){ const m=(mats||[]).filter(x=>MK_MAT[x]); return m.length?m.reduce((a,x)=>a+MK_MAT[x].f,0)/m.length:1; }
function mkKosten(g){ return g?Math.pow(Math.max(.3,Math.min(3,g.w*g.h*g.d/1e6)),.55)*mkMaterialFaktor(g.mats)*(g.bf||1)*(g.muster?1.02:1)*(g.druck?1.01:1):1; }
/* Geschmack je Kaufmotiv: P Preis, Q Qualität, E Nachhaltigkeit, S Design */
function mkGeschmack(motiv,g){
  const e=mkEigenschaften(g), m=(g&&g.mats)||[], plus=[], minus=[], hat=x=>e.includes(x);
  if(g){
    if(motiv==='P'){ if(mkMaterialFaktor(m)<=1&&m.length) plus.push('günstiges Material'); if(hat('gross')) plus.push('viel fürs Geld'); if(mkMaterialFaktor(m)>1.1) minus.push('teures Material'); }
    if(motiv==='Q'){ if(hat('edel')) plus.push('hochwertiges Material'); if(m.includes('karton')||m.includes('matt')) minus.push('wirkt billig'); if(hat('bunt')) minus.push('zu verspielt'); }
    if(motiv==='E'){ if(hat('natur')) plus.push('natürliches Material'); if(m.some(x=>MK_PLASTIK.includes(x))) minus.push('Plastik'); if(m.includes('chrom')||m.includes('carbon')) minus.push('aufwendig herzustellen'); }
    if(motiv==='S'){ if(hat('besonders')) plus.push('besondere Form oder Muster'); if(hat('bunt')) plus.push('kräftige Farben'); if(hat('schlank')) plus.push('schlanke Form'); if(hat('individuell')) plus.push('eigener Schriftzug'); if(m.includes('glanz')||m.includes('chrom')) plus.push('Glanz'); if(!hat('bunt')&&!hat('schlank')&&!hat('individuell')&&!m.length&&!hat('besonders')) minus.push('sieht aus wie alle'); }
  }
  return {f:1+.07*Math.min(2,plus.length)-.07*Math.min(2,minus.length), plus, minus};
}
/* ----- Bauformen, Farben, Muster und die Design-Challenge (Spiel und Server) ----- */
/* je Produkt: Original plus vier in Blender gebaute Bauformen, Zahl = Kostenfaktor */
const MK_BAU=[
 'Klassische_Flasche:1 Sportflasche:1.05 Thermobecher:1.08 Flachflasche:1.04 Familienkanne:1.12',
 'Kapuzenjacke:1 Weste:0.88 Langer_Parka:1.18 Blouson:1.02 Regencape:0.9',
 'Tube:1 Sprühflasche:1.1 Cremedose:0.96 Roll-on:1.07 Mini_mit_Karabiner:0.94',
 'Klassik-Roller:1 Dreirad-Roller:1.15 Sitzroller:1.2 Geländeroller:1.28 Klapproller:0.93',
 'Ladeetui:1 Kopfbügel:1.18 Nackenbügel:1.05 Ei-Etui:1.04 Runde_Ladedose:1.07',
 'Tagesrucksack:1 Rolltop:1.06 Schultertasche:0.9 Hartschale:1.2 Tragetasche:0.95',
 'Rennhelm:1 Skaterhelm:0.92 Aerohelm:1.12 Visierhelm:1.22 Kappenhelm:1.08',
 'Rundes_Glas:1 Wabenglas:1.05 Quetschflasche:0.97 Tontopf:1.15 Tube:0.95',
 'Standbeutel:1 Metalldose:1.12 Faltschachtel:1.04 Kapselregal:1.18 Vakuumblock:0.93',
 'Halbschuh:1 Hoher_Sneaker:1.1 Sandale:0.84 Dämpfungsläufer:1.18 Stiefel:1.22',
 'Faltschachtel:1 Runddose:1.1 Nachfüllbeutel:0.9 Bügelglas:1.18 Becher_to_go:1.04',
 'Beutel:1 Runddose:1.12 Kinobox:1.03 Spenderautomat:1.3 Rolle:0.95',
 'Runde_Uhr:1 Eckige_Uhr:1.04 Fitnessband:0.85 Outdoor-Uhr:1.18 Ansteckuhr:0.96',
 'Standflasche:1 Pumpspender:1.1 Wellenflasche:1.07 Hängeflasche:1.05 Feste_Seife:0.9',
 'Hardcover:1 Spiralblock:0.9 Ringbuch:1.12 Klemmbrett:0.94 Rollbuch:1.15',
 'Gelenkleuchte:1 Kugelleuchte:0.96 Pilzleuchte:1.04 Ringleuchte:1.08 Drehsäule:1.15',
 'Quader:1 Stick:0.92 Solarpack:1.25 Magnet-Puck:1.1 Flach_mit_Kabel:0.95',
 'Einzelriegel:1 Dreiecksbox:1.07 Happenbecher:1.1 Doppelpack:1.15 Tafel:1.03',
 'Rollmatte:1 Faltmatte:1.06 Rundmatte:1.12 Set_mit_Blöcken:1.25 Matte_mit_Tasche:1.15',
 'PET-Flasche:1 Getränkekarton:0.94 Quetschbeutel:0.97 Dose:1.03 Mehrwegglas:1.14'
].map(z=>z.split(' ').map(x=>{ const [n,f]=x.split(':'); return {n:n.replace(/_/g,' '), f:+f}; }));
const MK_FARBEN={rot:'Rot', orange:'Orange', gelb:'Gelb', gruen:'Grün', blau:'Blau', lila:'Lila', pink:'Pink', hell:'Weiß/Creme', grau:'Grau', dunkel:'Schwarz', braun:'Braun'};
const MK_MUSTER={streifen:'Streifen', punkte:'Punkte', verlauf:'Farbverlauf', camo:'Tarnmuster', karo:'Karos'};
const MK_PROP={flach:'flach', hoch:'hoch', schlank:'schlank', breit:'breit'};
const MK_PROPMASS={flach:{w:100,h:75,d:100}, hoch:{w:100,h:125,d:100}, schlank:{w:80,h:100,d:80}, breit:{w:125,h:100,d:100}};
function mkProportion(g){ if(!g) return ''; if(g.h<=84) return 'flach'; if(g.h>=116) return 'hoch'; if((g.w+g.d)/2<=86) return 'schlank'; if(g.w>=116) return 'breit'; return ''; }
function mkFarbfamilie(hex){
  const n=parseInt(String(hex).slice(1),16); if(!/^#[0-9a-f]{6}$/i.test(hex)) return '';
  const r=(n>>16)/255, g=(n>>8&255)/255, b=(n&255)/255, mx=Math.max(r,g,b), mn=Math.min(r,g,b), l=(mx+mn)/2, d=mx-mn, s=d?d/(1-Math.abs(2*l-1)):0;
  if(l<.2) return 'dunkel'; if(l>.85) return 'hell'; if(s<.2) return l>.75?'hell':'grau';
  const h=(mx===r?((g-b)/d+6)%6:mx===g?(b-r)/d+2:(r-g)/d+4)*60;
  if(h<14||h>=350) return 'rot'; if(h<42) return l<.45?'braun':'orange'; if(h<66) return 'gelb'; if(h<170) return 'gruen'; if(h<250) return 'blau'; if(h<295) return 'lila'; return 'pink';
}
/* Gleiche Aufgabe für alle Teams: aus Rundencode, Runde und Produkt gewürfelt */
function mkChallenge(saat,los){
  let z=2166136261; for(const c of String(saat)) z=Math.imul(z^c.charCodeAt(0),16777619)>>>0;
  const wurf=n=>{ z=(Math.imul(z,1664525)+1013904223)>>>0; return (z>>>16)%n; };
  const nimm=a=>a.splice(wurf(a.length),1)[0];
  const formen=[1,2,3,4], farben=Object.keys(MK_FARBEN).filter(f=>f!=='grau'), mats=MK_ERLAUBT[(los-1)%20].slice();
  const v=nimm(formen), vK=nimm(formen), farbe=nimm(farben), farbeK=nimm(farben);
  let mat=nimm(mats), matT=nimm(mats), i=0; while(Math.abs(MK_MAT[mat].f-MK_MAT[matT].f)<.04&&mats.length&&i++<20) matT=nimm(mats);
  if(MK_MAT[mat].f>MK_MAT[matT].f) [mat,matT]=[matT,mat];
  const prop=nimm(Object.keys(MK_PROP)), muster=nimm(Object.keys(MK_MUSTER)), druck=wurf(2)===1;
  const loesung={v, prop, mat, farbe, muster, druck};
  const voll=m=>mkKosten(Object.assign({mats:[m], muster, druck, bf:MK_BAU[los-1][v].f},MK_PROPMASS[prop]));
  const grenze=voll(mat)+Math.max(.004,(voll(matT)-voll(mat))*.5);
  return {loesung, grenze, zwei:{v:wurf(2)?[v,vK]:[vK,v], farbe:wurf(2)?[farbe,farbeK]:[farbeK,farbe], mat:wurf(2)?[mat,matT]:[matT,mat]}, konkurrenz:{v:vK, farbe:farbeK}, teuer:matT};
}
/* Bewertet alles, was man am Produkt einstellen kann */
function mkBewerte(c,g){
  const l=c.loesung, mats=g.mats||[], e={};
  e.form=g.v===l.v?1:g.v===c.konkurrenz.v?.5:0;
  e.prop=mkProportion(g)===l.prop?1:0;
  e.mat=mats.length===1&&(mats[0]===l.mat||mats[0]===c.teuer)?1:0;
  e.muster=g.muster===l.muster?1:0;
  e.farbe=g.farbe===l.farbe?1:g.farbe===c.konkurrenz.farbe?.5:0;
  e.druck=!!g.druck===l.druck?1:0;
  e.kosten=mkKosten(g)<=c.grenze+1e-6?1:0;
  const s=Object.values(e).reduce((a,x)=>a+x,0)/7;
  return {teile:e, sterne:s>.999?5:Math.min(4,Math.round(s*5)), punkte:Math.round(s*10)};
}
if(typeof module!=='undefined') module.exports={VH_STAR,VH_FRAGEN,VH_ARGUMENTE,vhStart,vhFrage,vhAngebot,MK_MAT,MK_ERLAUBT,mkEigenschaften,mkKosten,mkGeschmack,MK_BAU,MK_FARBEN,MK_MUSTER,MK_PROP,mkProportion,mkFarbfamilie,mkChallenge,mkBewerte};

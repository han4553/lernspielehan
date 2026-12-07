/* ---------- Übungs-Marktdaten (frei erfunden für das Planspiel) ----------
   v: Marktvolumen in Mio. € pro Jahr (Deutschland), w: Wachstum % pro Jahr, k: Herstellkosten als Anteil am Verkaufspreis,
   mw: Umsatzsteuer %, c: Wettbewerber [Name, Preisfaktor, Marktanteil %, Stärke],
   g: je Kundengruppe [Anteil %, Preisempfindlichkeit 1–3, wichtigstes Kaufmotiv, bester Werbeweg],
   o/p/d: Öko-, Funktions- und Design-Version */
const MARKT = [
 {v:18,w:6,k:.30,mw:19,c:[['HydroMax',1.15,24,'bekannte Marke'],['BasicBottle',.55,31,'sehr günstig'],['GreenSip',1.05,9,'Öko-Image']], g:[[45,2,'Q','on'],[30,3,'S','so'],[25,1,'Q','inf']], o:'Flasche aus 90 % Recycling-Edelstahl', p:'Deckel mit Temperaturanzeige', d:'Farb-Edition mit Wunschgravur'},
 {v:34,w:3,k:.34,mw:19,c:[['AlpinPro',1.35,22,'Testsieger'],['RainEasy',.6,28,'Discounter-Preis'],['UrbanShell',1.05,14,'Mode-Design']], g:[[40,2,'Q','on'],[35,1,'Q','pl'],[25,3,'P','so']], o:'PFC-freie Membran aus Recyclingfasern', p:'eingenähte LED-Reflektoren', d:'City-Schnitt in Trendfarben'},
 {v:22,w:5,k:.24,mw:19,c:[['SolarPlus',1.1,33,'Apothekenvertrauen'],['SunBasic',.5,36,'Eigenmarke'],['OceanSafe',1.25,6,'riffschonend']], g:[[25,2,'Q','inf'],[45,2,'Q','pl'],[30,3,'P','so']], o:'riffschonende Formel in Recycling-Tube', p:'UV-Farbindikator zum Nachcremen', d:'Mini-Tube mit Karabiner im Retro-Look'},
 {v:40,w:9,k:.52,mw:19,c:[['Segway-Style X',1.25,30,'Reichweite'],['CheapRide',.7,22,'Preis'],['eFlow',1.05,18,'App & Sharing']], g:[[45,2,'Q','on'],[30,3,'P','so'],[25,1,'Q','pl']], o:'Wechselakku, reparierbar, Ersatzteile 10 Jahre', p:'Blinker, GPS-Diebstahlschutz und App', d:'Sonderlackierung mit LED-Trittbrett'},
 {v:38,w:7,k:.28,mw:19,c:[['SoundCore Q',.9,26,'gute Technik'],['PearPods',2.1,38,'Kultmarke'],['BassBuds',.5,19,'billig']], g:[[45,2,'S','so'],[35,2,'Q','on'],[20,1,'Q','inf']], o:'austauschbarer Akku, Gehäuse aus Rezyklat', p:'Echtzeit-Übersetzer und Hörschutzmodus', d:'transparentes Case, limitierte Farben'},
 {v:26,w:2,k:.32,mw:19,c:[['Ergobag-Style',1.55,29,'Ergonomie'],['Eastside',.75,33,'Kultlogo'],['BackBasic',.45,18,'Preis']], g:[[45,3,'S','so'],[40,1,'Q','pl'],[15,2,'Q','on']], o:'Gewebe aus recycelten PET-Flaschen', p:'Solarpanel mit USB-Ladeanschluss', d:'wechselbare Deckelklappen'},
 {v:20,w:6,k:.31,mw:19,c:[['HeadSafe',1.3,31,'Sicherheitssiegel'],['CycleOne',.55,25,'Preis'],['UrbanLid',1.15,13,'Design']], g:[[45,1,'Q','pl'],[30,2,'S','sa'],[25,2,'Q','on']], o:'Schale aus Pflanzenfasern', p:'Sturzsensor mit Notruf', d:'Mattfarben und Wechselschalen'},
 {v:12,w:1,k:.46,mw:7,c:[['Bienengold',.7,34,'Supermarkt-Preis'],['Imkerhof Süd',1.1,12,'regional'],['BioBlüte',1.2,15,'Bio-Siegel']], g:[[45,2,'E','pl'],[30,2,'Q','on'],[25,1,'Q','sa']], o:'Bio-zertifiziert mit Pfandglas', p:'sortenrein mit Herkunfts-QR-Code je Glas', d:'Geschenkglas mit Holzlöffel'},
 {v:36,w:4,k:.45,mw:7,c:[['Tschibert',.8,32,'Werbedruck'],['Rösterei Mond',1.35,8,'Handwerk'],['PadPoint',.65,27,'Bequemlichkeit']], g:[[50,2,'Q','pl'],[25,3,'P','so'],[25,1,'E','on']], o:'Direct Trade und kompostierbarer Beutel', p:'Röstdatum und Mahlgrad-Beratung per App', d:'wiederverwendbare Sammeldose'},
 {v:40,w:5,k:.30,mw:19,c:[['Adiflex',1.4,35,'Weltmarke'],['Pumba',1.1,24,'Sportstars'],['NoName Street',.45,15,'Preis']], g:[[45,2,'S','inf'],[30,3,'Q','on'],[25,1,'S','so']], o:'veganes Apfelleder, Sohle aus Naturkautschuk', p:'Dämpfungssohle mit Schrittzähler', d:'limitierte Drops mit Wunschfarben'},
 {v:24,w:3,k:.38,mw:7,c:[['KellOats',.85,36,'Sortiment'],['Seitenbacher-Hof',1.1,14,'Radiowerbung'],['Eigenmarke Bio',.6,26,'Preis']], g:[[40,2,'Q','on'],[35,2,'E','pl'],[25,1,'E','inf']], o:'regionale Zutaten in Papierverpackung', p:'Protein-Mix mit Portionsbeutel', d:'Sammel-Dosen mit Rezeptkarten'},
 {v:28,w:1,k:.36,mw:7,c:[['Haribärchen',1.15,52,'Kultmarke'],['Katjesa',1.2,18,'vegan'],['SüßBillig',.6,17,'Preis']], g:[[40,2,'S','sa'],[35,3,'S','so'],[25,2,'Q','pl']], o:'Bio-Fruchtsaft, Papierbeutel', p:'30 % weniger Zucker mit Vitaminen', d:'Mix-Tüte mit Sammelfiguren-Formen'},
 {v:32,w:8,k:.38,mw:19,c:[['Garmix',1.6,34,'Profi-Funktionen'],['FitBand Go',.45,29,'Preis'],['PearWatch',2.4,21,'Ökosystem']], g:[[50,2,'Q','on'],[20,1,'Q','inf'],[30,3,'P','so']], o:'reparierbar, Armband aus Ozeanplastik', p:'Solarladung und Trainingscoach', d:'Wechselarmbänder in Modefarben'},
 {v:16,w:2,k:.25,mw:19,c:[['NivSea',.85,38,'Vertrauen'],['AxeWave',.9,22,'Jugendwerbung'],['Naturkraft',1.4,11,'zertifizierte Naturkosmetik']], g:[[40,2,'E','so'],[30,1,'Q','inf'],[30,3,'S','so']], o:'Nachfüllbeutel und Flasche aus Meeresplastik', p:'pH-hautneutral, dermatologisches Siegel', d:'Duft-Editionen mit Holzdeckel'},
 {v:10,w:4,k:.28,mw:19,c:[['Leuchtberg',1.4,28,'Kultbuch'],['SchulHeft+',.35,33,'Preis'],['Molekin',1.55,19,'Design-Image']], g:[[45,3,'P','sa'],[30,2,'S','inf'],[25,1,'Q','on']], o:'Graspapier und veganer Einband', p:'digital scannbar mit App', d:'Künstler-Cover und Prägung'},
 {v:19,w:5,k:.36,mw:19,c:[['IkLamp',.55,37,'Preis'],['Dyson-Light',3.2,7,'Hightech'],['Brilliant Desk',1.1,18,'Fachhandel']], g:[[45,3,'P','so'],[35,2,'Q','on'],[20,2,'S','inf']], o:'tauschbare LED, Aluminium-Rezyklat', p:'Tageslicht-Automatik und Induktionsladen', d:'Farbarme zum Selbstkombinieren'},
 {v:21,w:4,k:.38,mw:19,c:[['Ankerr',1.0,41,'Testsieger'],['ChargeIt',.55,27,'Preis'],['SolarVolt',1.35,6,'Solarzellen']], g:[[40,2,'Q','on'],[30,2,'Q','pl'],[30,3,'S','so']], o:'Gehäuse aus Rezyklat, Akku tauschbar', p:'MagSafe-Laden und Restanzeige in Prozent', d:'transparente Retro-Edition'},
 {v:25,w:12,k:.33,mw:7,c:[['PowerBar X',1.15,29,'Sportsponsoring'],['ProteinBasic',.65,24,'Preis'],['NutriNut',1.25,10,'natürliche Zutaten']], g:[[45,2,'Q','inf'],[35,2,'Q','pl'],[20,3,'P','sa']], o:'vegan, Folie kompostierbar', p:'20 g Eiweiß ohne Süßstoffe', d:'neue Sorten als limitierte Edition'},
 {v:11,w:7,k:.30,mw:19,c:[['Liforma-Style',1.8,18,'Premium'],['Decamat',.35,44,'sehr günstig'],['EcoAsana',1.15,12,'nachhaltig']], g:[[45,3,'P','so'],[30,2,'Q','on'],[25,1,'E','inf']], o:'FSC-Kautschuk, plastikfrei versendet', p:'Ausrichtungslinien mit Übungs-App', d:'Künstlerdrucke in kleinen Auflagen'},
 {v:27,w:6,k:.42,mw:7,c:[['TrueFruit-Style',1.1,39,'witzige Flaschen'],['SaftMax',.65,31,'Preis'],['GrünPur',1.3,9,'Bio']], g:[[40,3,'S','sa'],[35,2,'Q','pl'],[25,1,'E','on']], o:'Bio-Obst in Pfandflasche', p:'mit Vitaminen und Ballaststoffen', d:'Sprüche-Etiketten zum Sammeln'}
];
const MOTIV = {P:'günstiger Preis', Q:'Qualität & Funktion', E:'Nachhaltigkeit', S:'Design & Trend'};
const WEGE = {so:'Instagram & Social Media', pl:'Plakat & Radio', inf:'Influencer', on:'Online-Anzeigen', sa:'Aktionen vor Ort'};
const SENS = ['','gering','mittel','hoch'];
const zahl = (n,d=0)=>Number(n).toLocaleString('de-DE',{maximumFractionDigits:d,minimumFractionDigits:d});
const euro = (n,d=0)=>zahl(n,d)+' €';
const preisZahl = p=>parseFloat(String(p.preis).replace(/[^\d,]/g,'').replace(',','.'))||10;

function marktHat(){ const p=produkt(); return !!(p && PRODUKTE_STANDARD[S.los-1] && p.n===PRODUKTE_STANDARD[S.los-1].n); }
function marktBalken(zeilen){
  const max=Math.max(...zeilen.map(z=>z[1]));
  return zeilen.map(([name,wert,text,eigen])=>`<div class="md-zeile"><span>${name}</span><div><i style="width:${Math.max(2,wert/max*100)}%" class="${eigen?'eigen':''}"></i></div><b>${text}</b></div>`).join('');
}
function marktPanel(verdeckt){
  const geheim='❓ Marktforschung';
  const m=MARKT[S.los-1], p=produkt(), pr=preisZahl(p);
  const rest=100-m.c.reduce((s,c)=>s+c[2],0);
  const jahre=[-4,-3,-2,-1,0].map(j=>[2026+j, m.v*Math.pow(1+m.w/100,j)]);
  const mittel=m.c.reduce((s,c)=>s+pr*c[1]*c[2],0)/m.c.reduce((s,c)=>s+c[2],0);
  return `<div class="md">
    <div class="md-kacheln">
      <div><small>Marktvolumen pro Jahr</small><b>${zahl(m.v)} Mio. €</b></div>
      <div><small>Marktwachstum</small><b>+${m.w} %</b></div>
      <div><small>Ø Preis der Konkurrenz</small><b>${euro(mittel,2)}</b></div>
      <div><small>Herstellkosten je Stück</small><b>${euro(pr*m.k,2)}</b></div>
    </div>
    <h4>Marktentwicklung (Mio. €)</h4>${marktBalken(jahre.map(([j,v])=>[j,v,zahl(v,1)]))}
    <h4>Marktanteile</h4>${marktBalken(m.c.map(c=>[c[0],c[2],c[2]+' %']).concat([['Sonstige',rest,rest+' %']]))}
    <h4>Konkurrenz</h4>
    <table><tr><th>Anbieter</th><th>Preis</th><th>Anteil</th><th>Stärke</th></tr>
      ${m.c.map(c=>`<tr><td>${c[0]}</td><td>${euro(pr*c[1],2)}</td><td>${c[2]} %</td><td>${c[3]}</td></tr>`).join('')}
      <tr><td>Sonstige</td><td>–</td><td>${rest} %</td><td>–</td></tr></table>
    <h4>Kundengruppen</h4>
    <table><tr><th>Gruppe</th><th>Anteil</th><th>Käufe pro Jahr</th><th>Preisempfindlich</th><th>Wichtig ist</th><th>Erreichbar über</th></tr>
      ${m.g.map((g,i)=>`<tr><td>${escapeHtml(p.kunden[i]||'')}</td><td>${g[0]} %</td><td>${zahl(Math.round(m.v*1e6/pr*g[0]/100/1000)*1000)}</td><td>${SENS[g[1]]}</td><td>${verdeckt?geheim:MOTIV[g[2]]}</td><td>${verdeckt?geheim:WEGE[g[3]]}</td></tr>`).join('')}</table>
    ${spKostenTabelle()}${spKanalTabelle()}
    <p class="hint">⚠️ Übungsdaten: Zahlen und Wettbewerber sind für das Planspiel frei erfunden und keine echte Marktforschung.</p>
  </div>`;
}

/* Nur auf dem Server: Runden-Chancen und Quizshows. Die Lösungen werden nie vorab an die Geräte geschickt. */
'use strict';

/* ---------- In jeder Runde eine neue Chance, verknüpft mit bekannten Werkzeugen ---------- */
/* o: [Text, Wirkung]. plus: Zusatzbonus, wenn ein bekanntes Werkzeug genutzt wurde und ihr mitmacht. */
const CHANCEN=[
  {t:'🏬 Ein Pop-up-Laden wird frei', s:'Mitten in der Fußgängerzone könnt ihr für ein paar Wochen verkaufen.',
   o:[['Groß mieten und dekorieren',{kosten:6000,absatz:1.12,bild:4}],['Kleinen Tisch mieten',{kosten:2000,absatz:1.05,bild:1}],['Nicht mitmachen',{}]],
   plus:{t:'Mit eigenem Plakat kommt mehr Laufkundschaft.', wenn:d=>!!d.plakat, e:{absatz:1.04}}},
  {t:'🎪 Die Verbrauchermesse', s:'Viele Händler und Neugierige schauen sich dort um.',
   o:[['Eigener Messestand',{kosten:8000,absatz:1.1,bild:6}],['Nur Flyer auslegen',{kosten:1500,absatz:1.03}],['Nicht mitmachen',{}]],
   plus:{t:'Eine vollständige Broschüre überzeugt am Stand.', wenn:d=>!!(d.broschuere&&d.broschuere.titel&&d.broschuere.beweis), e:{absatz:1.05,bild:2}}},
  {t:'🔬 Ein Testmagazin prüft die Branche', s:'Die Ergebnisse lesen sehr viele Menschen.',
   o:[['Muster einschicken und auf Qualität setzen',{kosten:3000,bild:3}],['Anzeige im selben Heft buchen',{kosten:5000,absatz:1.07}],['Nicht mitmachen',{}]],
   plus:{t:'Hohe Qualität bringt ein gutes Testurteil.', wenn:d=>d.qualitaet>=2, e:{bild:8,absatz:1.06}}},
  {t:'🏫 Sponsoring beim Schulfest', s:'Der Förderverein sucht Unterstützung.',
   o:[['Hauptsponsor werden',{kosten:5000,bild:9}],['Preise für die Tombola spenden',{kosten:1500,bild:4}],['Nicht mitmachen',{}]],
   plus:{t:'Aktionen vor Ort verstärken den Auftritt.', wenn:d=>d.sa>0, e:{absatz:1.05,bild:3}}},
  {t:'📦 Eine Handelskette fragt nach einer Großbestellung', s:'Viel Absatz, aber der Einkauf verlangt Zugeständnisse.',
   o:[['Annehmen und Rabatt geben',{kosten:7000,absatz:1.2,bild:-3}],['Nur eine Testmenge liefern',{kosten:1500,absatz:1.07}],['Ablehnen',{bild:1}]],
   plus:{t:'Mit Außendienst klappt die Abwicklung.', wenn:d=>d.vertreter>0, e:{absatz:1.05}}},
  {t:'📱 Ein Video-Trend passt zu eurem Produkt', s:'Wer schnell reagiert, wird gesehen. Bezahlte Beiträge müssen gekennzeichnet sein.',
   o:[['Eigene Mitmach-Aktion, klar als Werbung gekennzeichnet',{kosten:4000,absatz:1.1,bild:3}],['Beiträge bezahlen und nicht kennzeichnen',{kosten:3000,absatz:1.08,bild:-14,unfair:true}],['Nicht mitmachen',{}]],
   plus:{t:'Mit Instagram verbreitet sich die Aktion weiter.', wenn:d=>d.so>0, e:{absatz:1.05}}},
  {t:'🌱 Ein Umweltsiegel ist ausgeschrieben', s:'Die Prüfung kostet Geld und verlangt Nachweise.',
   o:[['Prüfung ehrlich durchlaufen',{kosten:6000,bild:9,absatz:1.03}],['Mit einem selbst erfundenen „Öko-Logo“ werben',{kosten:500,bild:-16,absatz:.95,unfair:true}],['Nicht mitmachen',{}]],
   plus:{t:'Die Öko-Version besteht die Prüfung besonders gut.', wenn:d=>d.version==='oeko', e:{absatz:1.07,bild:4}}},
  {t:'🌡️ Wetter-Überraschung', s:'Der Wetterdienst sagt eine außergewöhnliche Woche an. Alle reden darüber.',
   o:[['Spontane Wetter-Aktion mit eigenem Spruch',{kosten:2500,absatz:1.08}],['Preise in dieser Woche anheben',{absatz:.95,bild:-5}],['Abwarten',{}]],
   plus:{t:'Euer Slogan macht die Aktion wiedererkennbar.', wenn:d=>!!d.slogan, e:{bild:2,absatz:1.02}}},
  {t:'💝 Spendenaktion in der Stadt', s:'Für das Tierheim wird gesammelt.',
   o:[['Pro verkauftem Stück spenden und offen abrechnen',{kosten:5000,bild:10,absatz:1.04}],['Einmal groß spenden und viel darüber reden',{kosten:4000,bild:3}],['Nicht mitmachen',{}]],
   plus:{t:'Ein bekanntes Gesicht macht auf die Aktion aufmerksam.', wenn:d=>d.star!=='keiner', e:{absatz:1.06,bild:2}}},
  {t:'🧑‍💻 Kunden-App mit Treuepunkten', s:'Eine Agentur bietet euch eine App an. Sie sammelt Daten.',
   o:[['Sparsam mit Daten, mit klarer Einwilligung',{kosten:6000,absatz:1.08,bild:5}],['Alle Daten sammeln und weiterverkaufen',{kosten:2000,absatz:1.06,bild:-15,unfair:true}],['Keine App',{}]],
   plus:{t:'Der eigene Online-Shop passt gut zur App.', wenn:d=>d.kanal==='shop', e:{absatz:1.05}}},
  {t:'🔧 Eine Reklamationswelle', s:'Bei einigen Stücken löst sich ein Teil. Die Fragen häufen sich.',
   o:[['Kulant tauschen und offen informieren',{kosten:5000,bild:7}],['Nur auf Nachfrage tauschen',{kosten:2000,bild:-4}],['Reklamationen abwimmeln',{bild:-15,absatz:.9}]],
   plus:{t:'Wer gute Qualität baut, hat weniger Fälle.', wenn:d=>d.qualitaet>=1, e:{bild:3}}},
  {t:'🎁 Geschenke-Wochen', s:'Die Stadt wirbt für das Einkaufen vor Ort.',
   o:[['Geschenkverpackung und Beratung',{kosten:3500,absatz:1.09,bild:3}],['Kräftiger Rabatt-Aufkleber',{kosten:3000,absatz:1.12,bild:-4}],['Nicht mitmachen',{}]],
   plus:{t:'Ein eigenes Produktdesign macht sich gut als Geschenk.', wenn:d=>!!d.design, e:{absatz:1.05}}}
];

CHANCEN.push(
  {t:'🚧 Lieferengpass', s:'Ein wichtiges Teil kommt verspätet.',
   o:[['Teurer bei einem zweiten Lieferanten einkaufen',{kosten:5000,bild:2}],['Kundschaft offen informieren und vertrösten',{absatz:.9,bild:5}],['Lieferzeiten schönreden',{absatz:.95,bild:-10}]],
   plus:{t:'Der eigene Shop erreicht die Wartenden direkt.', wenn:d=>d.kanal==='shop', e:{absatz:1.05}}},
  {t:'✂️ Die Konkurrenz senkt die Preise', s:'Ein großer Anbieter startet eine Rabattschlacht.',
   o:[['Beim Preis bleiben und Vorteile erklären',{kosten:2500,bild:5}],['Mit einem Zusatzgeschenk kontern',{kosten:4500,absatz:1.08,bild:2}],['Abwarten',{absatz:.93}]],
   plus:{t:'Hohe Qualität rechtfertigt euren Preis.', wenn:d=>d.qualitaet>=2, e:{absatz:1.07}}},
  {t:'🎡 Stadtfest', s:'Zehntausende werden erwartet.',
   o:[['Mitmach-Stand mit Glücksrad',{kosten:5000,absatz:1.1,bild:4}],['Becher mit Logo verteilen',{kosten:2000,absatz:1.04}],['Nicht mitmachen',{}]],
   plus:{t:'Euer Instagram-Post lockt Leute an den Stand.', wenn:d=>!!d.insta, e:{absatz:1.05}}},
  {t:'😬 Ärger um ein Werbegesicht', s:'In der Branche gibt es einen Skandal um bezahlte Empfehlungen.',
   o:[['Offenlegen, wie ihr werbt und wen ihr bezahlt',{kosten:1500,bild:7}],['Echte Kundschaft zu Wort kommen lassen',{kosten:3000,bild:5,absatz:1.04}],['Gefälschte Bewertungen schreiben lassen',{kosten:2000,absatz:1.06,bild:-18,unfair:true}]],
   plus:{t:'Eine ehrliche Broschüre mit Belegen schafft Vertrauen.', wenn:d=>!!(d.broschuere&&d.broschuere.beweis), e:{bild:4}}}
);

/* ---------- Quizshows: [Frage, [Antworten], richtige Antwort, Erklärung] ---------- */
const MILLION=[
 ['Wofür stehen die vier P im Marketing-Mix?',['Product, Price, Place, Promotion','Plan, Profit, Person, Presse','Preis, Plakat, Pause, Prämie','Product, People, Paper, Post'],0,'Produkt, Preis, Vertrieb (Place) und Kommunikation (Promotion).'],
 ['Was beschreibt eine Zielgruppe?',['Die Menschen, die man ansprechen will','Alle Mitarbeitenden','Die Konkurrenzfirmen','Das Jahresziel beim Gewinn'],0,'Werbung und Angebot werden auf diese Menschen zugeschnitten.'],
 ['Wie berechnet man den Umsatz?',['Verkaufte Menge × Preis','Gewinn − Kosten','Preis − Herstellkosten','Menge × Herstellkosten'],0,'Umsatz ist das, was durch Verkäufe eingenommen wird.'],
 ['Was bedeutet Marktanteil?',['Der eigene Anteil am Absatz oder Umsatz des gesamten Marktes','Der Anteil am Firmengebäude','Die Höhe der Marktmiete','Der Gewinn je Aktie'],0,'Er zeigt, wie stark ein Anbieter im Vergleich ist.'],
 ['Was ist mit „USP“ gemeint?',['Ein einzigartiger Vorteil des Angebots','Eine Steuer auf Werbung','Ein Anschluss am Computer','Der niedrigste Preis im Jahr'],0,'USP: Unique Selling Proposition, das Alleinstellungsmerkmal.'],
 ['Welche Kosten bleiben gleich, auch wenn man mehr produziert?',['Fixkosten','Materialkosten','Verpackungskosten','Provisionen'],0,'Fixkosten wie Miete fallen unabhängig von der Menge an.'],
 ['Was zeigt der Break-even-Punkt?',['Ab welcher Menge Gewinn entsteht','Wann Werbung verboten wird','Den höchsten möglichen Preis','Den Tag der Inventur'],0,'Dort decken die Erlöse genau alle Kosten.'],
 ['Worin unterscheidet sich ein Handelsvertreter von einem Reisenden?',['Er ist selbstständig, der Reisende ist angestellt','Er verkauft nur online','Er bekommt nie Provision','Er arbeitet nur im Urlaub'],0,'Reisende bekommen Gehalt, Handelsvertreter vor allem Provision.'],
 ['Was ist Primärforschung?',['Daten selbst neu erheben','Alte Statistiken lesen','Nur die erste Seite lesen','Forschung in der Grundschule'],0,'Zum Beispiel durch eigene Befragungen oder Beobachtungen.'],
 ['Welche Frage ist suggestiv?',['„Sie finden unser Produkt doch auch toll, oder?“','„Wie oft kaufen Sie das?“','„Was ist Ihnen beim Kauf wichtig?“','„Wo kaufen Sie ein?“'],0,'Sie legt die Antwort schon in den Mund und verfälscht Ergebnisse.'],
 ['Was bedeutet das AIDA-Modell?',['Attention, Interest, Desire, Action','Angebot, Inhalt, Datum, Adresse','Analyse, Idee, Druck, Absatz','Anzeige, Internet, Display, App'],0,'Aufmerksamkeit, Interesse, Wunsch, Handlung.'],
 ['Was muss bei bezahlter Werbung auf Social Media gelten?',['Sie muss als Werbung erkennbar sein','Sie darf nur nachts erscheinen','Sie braucht immer Musik','Sie muss kostenlos sein'],0,'Schleichwerbung ist verboten.'],
 ['Was ist Skimming?',['Mit hohem Preis starten und ihn später senken','Mit niedrigem Preis starten und ihn später erhöhen','Nie den Preis ändern','Preise auswürfeln'],0,'Abschöpfungsstrategie, oft bei neuer Technik.'],
 ['Was ist eine Penetrationsstrategie?',['Mit niedrigem Preis schnell Marktanteil gewinnen','Nur Luxuskunden ansprechen','Werbung ganz weglassen','Den Preis täglich verdoppeln'],0,'Der niedrige Einstiegspreis soll viele Käufer bringen.'],
 ['Wie nennt man das Nachahmen fremder Produkte ohne eigene Verbesserung?',['Me-too-Produkt','Innovation','Monopol','Patent'],0,'Me-too-Produkte konkurrieren meist über den Preis.'],
 ['Was schützt eine technische Erfindung?',['Das Patent','Der Slogan','Der Kassenbon','Die Umfrage'],0,'Ein Patent schützt Erfindungen für begrenzte Zeit.'],
 ['In welcher Phase des Produktlebenszyklus macht man oft noch keinen Gewinn?',['Einführung','Reife','Sättigung','Wachstum'],0,'Hohe Anlaufkosten treffen auf noch kleine Verkaufszahlen.'],
 ['Was ist ein Käufermarkt?',['Das Angebot ist größer als die Nachfrage','Die Nachfrage ist größer als das Angebot','Nur Käufer dürfen verkaufen','Es gibt nur einen Anbieter'],0,'Dann müssen sich Anbieter um die Kundschaft bemühen.'],
 ['Was versteht man unter „Greenwashing“?',['Sich umweltfreundlicher darstellen, als man ist','Grüne Wäsche waschen','Nur grüne Verpackungen verkaufen','Rasen als Werbefläche mieten'],0,'Das täuscht Kundschaft und kann unlauter sein.'],
 ['Was ist ein Monopol?',['Es gibt nur einen Anbieter','Es gibt sehr viele Anbieter','Es gibt nur einen Kunden pro Tag','Zwei Firmen teilen sich eine Kasse'],0,'Ohne Wettbewerb hat der Anbieter große Preismacht.']
];
const BLITZ=[
 ['Mehr Werbung führt immer zu mehr Gewinn.',false,'Werbung kostet Geld und wirkt irgendwann schwächer.'],
 ['Der Gewinn ist der Erlös minus die Kosten.',true,'Genau so wird er berechnet.'],
 ['Wer unter den Herstellkosten verkauft, verdient an jedem Stück.',false,'Dann entsteht je Stück ein Verlust.'],
 ['Eine Marke kann den Wiedererkennungswert erhöhen.',true,'Dafür stehen Name, Logo und Auftreten.'],
 ['Der Preis hat nichts mit dem Image zu tun.',false,'Preise wirken auch als Signal für Qualität.'],
 ['Sekundärforschung nutzt bereits vorhandene Daten.',true,'Zum Beispiel amtliche Statistiken.'],
 ['Eine Befragung von drei Freunden ist repräsentativ.',false,'Die Gruppe ist zu klein und nicht zufällig gewählt.'],
 ['Zu viel produzierte Ware verursacht Lagerkosten.',true,'Lager bindet Geld und Platz.'],
 ['Vergleichende Werbung darf Konkurrenten beliebig schlechtmachen.',false,'Herabsetzende oder irreführende Vergleiche sind verboten.'],
 ['Ein Rabatt senkt den Erlös je verkauftem Stück.',true,'Er muss sich durch mehr Absatz lohnen.'],
 ['Die Umsatzsteuer darf das Unternehmen als Gewinn behalten.',false,'Sie wird an das Finanzamt abgeführt, nach Abzug der Vorsteuer.'],
 ['Die Zielgruppe hilft bei der Wahl der Werbekanäle.',true,'Man wirbt dort, wo diese Menschen sind.'],
 ['Hohe Qualität verkauft sich ganz ohne Bekanntheit.',false,'Wer das Angebot nicht kennt, kann es nicht kaufen.'],
 ['Bei Provisionen steigen die Vertriebskosten mit dem Umsatz.',true,'Provision ist ein Anteil vom Umsatz.'],
 ['Fixkosten je Stück sinken, wenn man mehr Stück herstellt.',true,'Derselbe Betrag verteilt sich auf mehr Stück.'],
 ['Ein Slogan sollte möglichst lang sein.',false,'Kurze Slogans merkt man sich leichter.'],
 ['Kundenzufriedenheit kann zu Wiederkäufen führen.',true,'Zufriedene Kundschaft kommt eher zurück.'],
 ['Marktvolumen ist der Absatz oder Umsatz aller Anbieter in einem Markt.',true,'Der Marktanteil bezieht sich darauf.']
];
const RECHNEN=[
 ['Ein Produkt kostet 11,90 € inklusive 19 % Umsatzsteuer. Wie hoch ist der Nettopreis?',['10,00 €','9,64 €','11,71 €','14,16 €'],0,'11,90 : 1,19 = 10,00 €.'],
 ['400 Stück zu je 15 €. Wie hoch ist der Umsatz?',['6.000 €','4.150 €','600 €','5.600 €'],0,'400 × 15 = 6.000 €.'],
 ['Fixkosten 3.000 €, Preis 20 €, variable Kosten 8 € je Stück. Ab wie vielen Stück sind die Kosten gedeckt?',['250','150','375','120'],0,'3.000 : (20 − 8) = 250 Stück.'],
 ['Ihr verkauft 2.000 Stück in einem Markt von 25.000 Stück. Marktanteil?',['8 %','12,5 %','5 %','0,8 %'],0,'2.000 : 25.000 = 0,08.'],
 ['Reisende: 3.000 € fest + 1 % Provision. Handelsvertreter: 500 € fest + 6 % Provision. Bei welchem Umsatz kosten beide gleich viel?',['50.000 €','25.000 €','35.000 €','100.000 €'],0,'(3.000 − 500) : (0,06 − 0,01) = 50.000 €.'],
 ['Ein Preis von 80 € wird um 25 % gesenkt. Neuer Preis?',['60 €','55 €','64 €','100 €'],0,'80 × 0,75 = 60 €.'],
 ['Erlös 12.000 €, Fixkosten 4.000 €, variable Kosten 5.000 €. Gewinn?',['3.000 €','8.000 €','7.000 €','−3.000 €'],0,'12.000 − 4.000 − 5.000 = 3.000 €.'],
 ['Der Markt wächst von 20 auf 23 Mio. €. Um wie viel Prozent?',['15 %','3 %','13 %','23 %'],0,'3 : 20 = 0,15.'],
 ['Herstellkosten 6 €, Verkaufspreis netto 10 €. Wie viel bleibt je Stück vor weiteren Kosten?',['4 €','16 €','6 €','1,67 €'],0,'10 − 6 = 4 €.']
];
const RECHT=[
 ['„Nur heute 50 % Rabatt“ – das Schild hängt seit drei Wochen. Ist das in Ordnung?',['Nein, das führt in die Irre','Ja, Werbung darf übertreiben'],0,'Falsche zeitliche Grenzen setzen Kundschaft unter Druck und sind irreführend.'],
 ['Eine Influencerin wird bezahlt und kennzeichnet den Beitrag als „Anzeige“. In Ordnung?',['Ja, die Werbung ist erkennbar','Nein, Bezahlung ist immer verboten'],0,'Bezahlte Werbung ist erlaubt, wenn sie erkennbar ist.'],
 ['Eine Firma schreibt „klimaneutral“, kann aber nichts belegen. In Ordnung?',['Nein, Umweltversprechen brauchen Belege','Ja, das merkt niemand'],0,'Unbelegte Umweltaussagen sind irreführend.'],
 ['Ein Händler vergleicht ehrlich und nachprüfbar zwei Preise für gleiche Waren. In Ordnung?',['Ja, sachlicher Vergleich ist erlaubt','Nein, Vergleiche sind immer verboten'],0,'Vergleichende Werbung ist erlaubt, wenn sie sachlich und nachprüfbar ist.'],
 ['Lockangebot: Beworben werden Geräte, von denen es nur zwei Stück gibt, ohne Hinweis. In Ordnung?',['Nein, das ist ein unzulässiges Lockangebot','Ja, wer zuerst kommt, hat Glück'],0,'Beworbene Ware muss in angemessener Menge vorhanden sein oder der Hinweis deutlich.'],
 ['Eine Firma schreibt sich selbst gute Bewertungen unter erfundenen Namen. In Ordnung?',['Nein, das täuscht Kundschaft','Ja, alle machen das'],0,'Gefälschte Bewertungen sind unlauter.']
];
const PERSONA=[
 ['„Ich vergleiche Prospekte und kaufe, was am wenigsten kostet.“ Was zählt für diese Person?',['Preis','Qualität','Nachhaltigkeit','Design & Trend'],0,'Preisorientierte Kundschaft reagiert stark auf Preise und Angebote.'],
 ['„Das muss zehn Jahre halten, dafür zahle ich gern mehr.“',['Qualität','Preis','Design & Trend','Spontankauf'],0,'Haltbarkeit und Leistung stehen hier vorn.'],
 ['„Ich will wissen, wo es herkommt und ob man es reparieren kann.“',['Nachhaltigkeit','Preis','Design & Trend','Markenprestige'],0,'Herkunft und Reparierbarkeit zeigen ein Interesse an Nachhaltigkeit.'],
 ['„Hauptsache, es sieht auf meinen Fotos gut aus.“',['Design & Trend','Preis','Qualität','Nachhaltigkeit'],0,'Aussehen und Zeitgeist sind das Kaufmotiv.'],
 ['Welcher Kanal passt am ehesten zu Jugendlichen, die viel am Handy sind?',['Social Media','Anzeige im Amtsblatt','Faxwerbung','Aushang im Seniorenheim'],0,'Man wirbt dort, wo die Zielgruppe ist.'],
 ['Wie nennt man das Aufteilen eines Marktes in Gruppen mit ähnlichen Bedürfnissen?',['Marktsegmentierung','Inventur','Skonto','Diversifikation'],0,'Segmentierung hilft, Angebote passend zuzuschneiden.'],
 ['Eine Firma bietet neben Flaschen jetzt auch Helme an. Wie heißt das erweiterte Angebot?',['Sortiment','Monopol','Rabattstaffel','Marktlücke'],0,'Alle Angebote einer Firma bilden ihr Sortiment.'],
 ['Ein Produkt wird in einer neuen Farbe zusätzlich angeboten. Das ist eine …',['Produktdifferenzierung','Produkteliminierung','Preissenkung','Marktforschung'],0,'Eine zusätzliche Variante heißt Differenzierung.']
];
const FORMATE=['million','blitz','rechnen','recht','persona'];
const FORMAT={million:{n:'Die Marketing-Millionenshow', anzahl:5, stufen:[1,2,3,4,5]}, blitz:{n:'Blitzrunde: Richtig oder falsch?', anzahl:6, stufen:[1,2,3,3,4,5]}, rechnen:{n:'Das Rechenduell', anzahl:3, stufen:[2,3,5]}, recht:{n:'Gericht der Werbung: Darf man das?', anzahl:3, stufen:[2,3,5]}, persona:{n:'Der Zielgruppen-Detektiv', anzahl:4, stufen:[1,2,4,5]}};

const mischen=a=>{ for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; };
function fragen(format,q){
  const n=FORMAT[format].anzahl, runde=Math.floor((q-1)/FORMATE.length);
  const topf=format==='million'?MILLION:format==='blitz'?BLITZ.map(([f,r,e])=>[f,['Richtig','Falsch'],r?0:1,e]):format==='recht'?RECHT:format==='persona'?PERSONA:RECHNEN;
  return Array.from({length:n},(x,i)=>topf[(runde*n+i)%topf.length]);
}
/* Antworten für dieses Team mischen; Richtig/Falsch bleibt in fester Reihenfolge */
function stelle(v){
  const [f,a,r,e]=fragen(v.format,v.q)[v.nr];
  const folge=v.format==='blitz'?[0,1]:mischen(a.map((x,i)=>i));
  v.frage={f, a:folge.map(i=>a[i])}; v.geheim={r:folge.indexOf(r), e}; v.weg=[]; v.publikum=null; v.anruf='';
}
function start(q){
  const format=FORMATE[(q-1)%FORMATE.length];
  const v={q, format, titel:FORMAT[format].n, nr:0, anzahl:FORMAT[format].anzahl, stufen:FORMAT[format].stufen, punkte:0, sicher:0, status:'laeuft', joker:format==='million'?{halb:true,publikum:true,anruf:true}:{}, letzte:null};
  stelle(v); return v;
}
function antworte(v,i){
  if(v.status!=='laeuft'||!(i>=0&&i<v.frage.a.length)) return false;
  const ok=i===v.geheim.r;
  v.letzte={frage:v.frage.f, wahl:v.frage.a[i], loesung:v.frage.a[v.geheim.r], richtig:ok, e:v.geheim.e};
  if(ok){ v.punkte=v.stufen[v.nr]; if(v.format==='million'&&v.nr===1) v.sicher=v.punkte; }
  else if(v.format==='million'){ v.punkte=v.sicher; v.status='fertig'; return true; }
  if(v.format!=='million'){ v.treffer=(v.treffer||0)+(ok?1:0); v.punkte=v.treffer?v.stufen[v.treffer-1]:0; }
  if(++v.nr>=v.anzahl) v.status='fertig'; else stelle(v);
  return true;
}
function joker(v,art){
  if(v.status!=='laeuft'||!v.joker[art]) return false;
  v.joker[art]=false; const r=v.geheim.r;
  const falsch=mischen(v.frage.a.map((x,i)=>i).filter(i=>i!==r&&!v.weg.includes(i)));
  if(art==='halb') v.weg=falsch.slice(0,2);
  else if(art==='publikum'){ const haupt=45+Math.floor(Math.random()*30), rest=100-haupt, offen=falsch.length||1; v.publikum=v.frage.a.map((x,i)=>i===r?haupt:falsch.includes(i)?Math.floor(rest/offen):0); }
  else { const tipp=Math.random()<.85||!falsch.length?r:falsch[0]; v.anruf=`Ich tippe auf „${v.frage.a[tipp]}“. Ziemlich sicher bin ich, aber entscheiden müsst ihr.`; }
  return true;
}
function aufhoeren(v){ if(v.status!=='laeuft'||v.format!=='million') return false; v.status='fertig'; return true; }
const oeffentlich=v=>Object.assign({},v,{geheim:undefined});
module.exports={CHANCEN, FORMATE, FORMAT, start, antworte, joker, aufhoeren, oeffentlich};

# Roadmap – Transport Empire

Claude arbejder på én milepæl ad gangen og i denne rækkefølge. En milepæl er
først færdig, når alle punkter under "Færdig når" er opfyldt, projektet bygger,
alle tests er grønne, og der er skrevet en liste over, hvad ejeren skal afprøve.
Status opdateres her, når en milepæl er nået.

Status: ⬜ ikke startet · 🟨 i gang · ✅ færdig

Spil den seneste version: https://stilling-svg.github.io/transport-empire/

---

## Milepæl 1 – Projektopsætning og kortgenerator ✅
**Mål:** Et kort ud fra et seed, som kan ses og udforskes i browseren på iPhone.

Indhold:
- Projekt med TypeScript, Vite, PixiJS og Vitest. Mappestruktur som i CLAUDE.md.
- Automatisk udgivelse til GitHub Pages ved hvert push til main.
- Seedet RNG og kortgenerator efter GDD afsnit 3 (højder, vand, floder, terræn,
  byer og industrier som simple markører).
- Isometrisk visning med placeholder-grafik, pinch-zoom og pan med touch og mus.
- Knap til nyt tilfældigt kort. Seed og kortstørrelse vises på skærmen.

Færdig når:
- [x] Samme seed og indstillinger giver identisk kort (test)
- [x] 1.000 seeds pr. kortstørrelse genereres uden fejl (test)
- [x] Alle kort består valideringen i GDD 3.3 (test)
- [x] Et large-kort genereres på under 3 sekunder
- [x] Spillet kan åbnes på ejerens iPhone via GitHub Pages-linket

## Milepæl 2 – Vejbyggeri og første bus ✅
**Mål:** Spilleren bygger en vej og ser et køretøj køre på den.

Indhold:
- Spilløkke med fast tick-rate (simulationen adskilt fra rendering), pause og 1x/2x/4x.
- Værktøjslinje med tilstandene Se, Vej og Nedrivning.
- Træk-for-at-bygge vej med forhåndsvisning og pris (uden penge endnu). Fortryd.
- Busstoppested, vejdepot og én bus, der kører mellem to stoppesteder med A*.
- Byerne får et simpelt gadenet, som spilleren må bruge gratis.
- Veje kan krydse floder på en lige bro ($1.000 pr. felt). Broer over søer kommer senere.
- Busser kører gennem hinanden indtil milepæl 3 (kø og overhaling kommer der).

Færdig når:
- [x] Vej kan bygges og rives ned med fingeren på iPhone
- [x] En bus kører frem og tilbage mellem to stoppesteder uden at køre forkert (test)
- [x] Ruteplanlægningen er testet med forhindringer og manglende forbindelse
- [x] 60 fps med 100 busser på medium-kort (simulationen er testet: 30 dage med 100 busser tager under 0,1 sek.)

## Milepæl 3 – Økonomi og varekæder 🟨 (venter på test på iPhone)
**Mål:** Penge tjenes og bruges, og alle fire varekæder fungerer på vej.

Indhold:
- Penge, priser på anlæg og køretøjer, månedlig drift, lån og renter (GDD 5–6).
- Industrier med produktion, opland og omdannelse (GDD 4).
- Hauler Truck og Courier Van. Ruteordrer med "Vent på fuld last".
- To slags stop: busstoppested (passagerer og post) og læsseplads (gods).
- Gods har ingen bestemt destination: det betales ved ethvert stop, hvor varen modtages.
- Køretøjer holder kø bag hinanden (ingen overhaling endnu); højst 2 læsser ved et stop ad gangen.
- Betalingen ganges med 0,3 (balancetal i src/data/economy.json; 0,1 var for lidt til at en lastbilrute kunne betale sig).
- Betalingsformlen med tidsfaktor.
- Simpelt økonomipanel og top-bar med penge og dato.

Færdig når:
- [x] Betalingsformlen er testet for alle varetyper
- [x] Alle fire kæder kan køres fra kilde til aftager (test)
- [x] En simuleret bot-spiller kan tjene penge på et standardkort (test på 5 kort over 2 år)

## Milepæl 3½ – Køretøjsinfo, tilfældige hændelser og depotgrænse 🟨 (venter på test på iPhone)
**Mål:** Tilfældigheder gør spillet spændende, og spilleren har styr på sine køretøjer.

Indhold:
- Tryk på et køretøj: status, pålidelighed, fortjeneste, ruten tegnet på kortet; rediger rute, send til service, sælg.
- Nedbrud og service (GDD 12.1), maks. 8 køretøjer pr. depot.
- Industrier lever: produktion op/ned, lukning med varsel, nye industrier (GDD 12.2).
- Korte begivenheder: fund/rekordhøst, strejke, byfest, lavkonjunktur, brændstofpriser (GDD 12.3).
- Nyhedslinje og nyhedsarkiv. Ingen negative hændelser det første år.

Færdig når:
- [x] Nedbrud, service og depotgrænse er testet
- [x] Lukning varsles 3 måneder før og aflyses ved betjening (test)
- [x] Samme seed og handlinger giver samme hændelser (test)
- [x] Ingen negative hændelser det første år (test på 3 kort)
- [ ] Ejeren har afprøvet køretøjspanel, ruteredigering og nyheder på iPhone

## Ekstra – Terræntyper og startskærm ✅
**Mål:** Spilleren vælger, hvordan verden skal se ud.

Indhold:
- Ørken, jungle og bjerge med sne (GDD 3.2) – både udseende og gameplay.
- Startskærm med korttyper (tempereret, ørken, jungle, bjerge, øer) og skydere i % (GDD 2).
- Øer forbindes med landtanger, så alle kort kan spilles.
- Note: én verden med blandet terræn og de samme industrier – ikke separate klimaer
  (de står stadig under "Efter v1.0"). En lille udgave af startskærmen fra milepæl 6.

Færdig når:
- [x] Alle korttyper og 150 tilfældige blandinger giver gyldige kort (test)
- [x] Målte terrænandele ligger tæt på de valgte (test)
- [x] Ejeren har prøvet startskærmen og korttyperne på iPhone

## Milepæl 4 – Jernbane og tog 🟨 (venter på test på iPhone)
**Mål:** Tog fragter gods og passagerer over længere afstande.

Indhold:
- Træk-for-at-bygge spor ($200/felt) med forhåndsvisning, broer og overkørsler – også over byernes gader.
- Banegårde på 2–6 lige felter (opland 4, alle varer); parallelle perroner bliver én banegård.
  Også for enden af et spor, og trukket ud på bar jord lægges sporet med.
  Eksisterende banegårde kan udvides med ét felt ad gangen.
- Togdepot (maks. 8 tog). Kestrel + 1–11 vogne med samme vare; toget skal passe til perronerne.
  Vogne kan tilføjes og fjernes på et tog i drift: toget skifter dem i depotet.
- Reservation af hele vejen til næste ledige perron; tog venter, hvis sporet er optaget.
  Mødesteder via banegårde med to perroner. Nyhed, hvis et tog sidder fast i 30 dage.
- 30 % langsommere op ad bakke, vending ved endestationer, nedbrud og service.
- Værktøjslinjen skifter mellem 🚗 vej og 🚂 jernbane.
- Ikke med: diagonaler, signaler, elektrificering, oplåsning af nye lokomotiver (milepæl 5).

Færdig når:
- [x] To tog kan dele en strækning uden at gå i baglås (test)
- [x] Et kultog fra mine til kraftværk giver overskud (bot-test på 3 kort)
- [x] Simulationen klarer 200 køretøjer i alt på et medium-kort (test)
- [ ] Ejeren har prøvet spor, banegård, togdepot og tog på iPhone (60 fps)

## Milepæl 5 – Byvækst, tilskud, mål og konkurs 🟨 (venter på test på iPhone)
**Mål:** Et komplet spil, som kan vindes og tabes.

Indhold:
- Sværhedsgrad på startskærmen: Easy, Normal, Hard og Sandbox (GDD 6.3).
- Mål 2/3/5 mio. i fortjeneste inden 1960 (30 år), fremskridt i top-baren,
  sejr, "tiden er gået" og konkurs med vinduer. Man kan spille videre (GDD 7).
- Byvækst med nye huse og gader i et gitter. Byerne bygger aldrig på spillerens anlæg (GDD 4.3).
- Tilskud med panel 🏆 og omdømme pr. by (GDD 6.4).
- Nye køretøjer efter historiske årstal: Falcon 1955, Metro Coach 1965, Swift 1975.
- Produktionsændringer fandtes allerede fra milepæl 3½. Fabrikker og kraftværker,
  der får leveret gods, tæller nu som betjente, så de ikke lukker.

Færdig når:
- [x] En bot-spiller kan nå målet på Normal på de fleste seeds (42 af 50 kort, test)
- [x] Konkurs og sejr udløses korrekt (test)
- [ ] Ejeren har spillet et helt spil igennem og givet feedback

## Milepæl 6 – UI, gem/indlæs og tutorial 🟨 (venter på test på iPhone)
**Mål:** Spillet kan bruges af en ny spiller uden hjælp.

Indhold:
- Hovedmenu med Continue, New game, Load game og Tutorial (GDD 2).
- ☰-menu i spillet med gem, indlæs og lister over køretøjer, stationer og byer (GDD 8).
- Autosave hver måned og når Safari skjules, plus tre gemmepladser i IndexedDB,
  versioneret med migreringer (GDD 9).
- Tutorial i 9 trin på et fast kort: vej, busstop, depot, bus, kullastbil (GDD 9½).

Færdig når:
- [x] Gemte spil overlever genindlæsning af siden og en ny version af spillet (test:
  et indlæst spil fortsætter identisk, og en gemt fil fra version 1 kan altid indlæses)
- [ ] Ejeren har prøvet menu, gem/indlæs og tutorial på iPhone
- [ ] 3 testspillere gennemfører tutorialen uden hjælp

## Milepæl 7 – Grafik, lyd og polering 🟨 (grafik, animationer og lyd er klar til test på iPhone; balancering og ydelse mangler)
**Mål:** Spillet ser ud og lyder som et færdigt produkt.

Indhold:
- ✅ Placeholder-grafik er skiftet ud med original pixel-art, som Claude tegner med
  kode (stilen er godkendt af ejeren): terræn, byer, industrier, spor, stationer,
  køretøjer og tog.
- ✅ Animationer: vand, røg, bomme, bytrafik og fodgængere, læsning og losning samt
  beløb ved levering. Kan slås fra i ☰.
- ✅ Skrå veje og spor (ønsket af ejeren).
- ✅ Kyster med strand og klipper samt havnefront ved byer tæt på vand (ønsket af ejeren).
- ✅ Ingen skov omkring gårde, og kun industrier i drift ryger (ønsket af ejeren).
- ✅ Menuer og paneler i 1930'er-jernbanestil med egne ikoner og egen pixelskrift (godkendt af ejeren).
- ✅ Broer med forskelligt udseende efter stedet (ønsket af ejeren).
- ✅ Stop og perroner side om side bliver til én større station (ønsket af ejeren).
- ✅ Tunneler til vej og tog gennem bakker og bjerge (ønsket af ejeren).
- ✅ Lange broer over søer og hav, op til 10 felter (ønsket af ejeren).
- ✅ Overdækket banegårdshal, når perroner ligger side om side (ønsket af ejeren).
- ✅ Årstider, vejr med lille virkning og lette skyer (ønsket af ejeren).
- ✅ Byggepile til vej og spor ved siden af at trække med fingeren (ønsket af ejeren).
- ✅ Lave felter fyldes op under veje, spor og perroner, og trin tegnes som ramper (ønsket af ejeren).
- ✅ Byer lægger aldrig nye gader klods op ad en anden vej (ønsket af ejeren).
- ✅ Musik i 1930'er-stil (valgt af ejeren) og lydeffekter, lavet i koden, med til/fra-knapper.
- ✅ Kameraet kan følge et køretøj (ønsket af ejeren).
- ✅ Kulbrud med gravemaskine ved kulminerne (ønsket af ejeren).
- ✅ Elektricitet: byer køber strøm fra kraftværker via elledninger (ønsket af ejeren).
- ✅ Transformatorstation, når et ledningsnet skal forsyne flere byer (ønsket af ejeren).
- ✅ Nyheder kan trykkes, så kortet hopper til stedet (ønsket af ejeren).
- ✅ Industrikort med mærker og filter, så industrierne hurtigt kan findes (ønsket af ejeren).
- ✅ Olieindustri: oliefelt, raffinaderi og brændstof til byerne (ønsket af ejeren).
- ✅ Stålkæde: jernmine, stålværk (kul + malm) og bilfabrik med biler til byerne (ønsket af ejeren).
- ✅ Glidende terrænovergange, hævede depoter, køretøjer der hælder på bakker og mindst
  10 felter fra råvare til aftager (ønsket af ejeren).
- ✅ Banegårde forlænges ét felt ad gangen, og tog kan skifte vogntype og vare uden at blive solgt (ønsket af ejeren).
- ✅ Vigespor: eget værktøj, og tog venter selv på et modkørende tog (ønsket af ejeren).
- ✅ Automatiske signaler ved vigespor, og spor der krydser hinanden tegnes som kryds (ønsket af ejeren).
- ✅ Skrå spor kan ligge side om side uden at smelte sammen (ønsket af ejeren).
- ✅ Korte skrå spor over hinanden bliver til kryds, også når to spor bytter plads (ønsket af ejeren).
- ✅ Gul grænse viser, hvilke byer og industrier et stop eller en station når (ønsket af ejeren).
- ✅ Lyssignaler, som spilleren selv placerer, og som togene retter sig efter (ønsket af ejeren).
- ✅ Jernbanebroer over spor og veje med automatiske ramper (ønsket af ejeren).
- ✅ Sværhedsgrader testet med computerspillere: lavere passagertakst og højere mål (godkendt af ejeren).
- Balancering ud fra rigtige spiltests og ydelsesoptimering.

Færdig når:
- [x] Ingen placeholders tilbage på kortet
- [ ] 60 fps på iPhone 12 i et sent spil
- [ ] Mindst 5 testspillere har spillet et helt spil igennem

## Udvidelser valgt af ejeren (28. december 2026) ✅
**Mål:** Alle 13 forslag bygges i syv etaper. Hver etape udgives for sig, og ejeren godkender
en plan før hver af dem.

1. ✅ Lettere at styre: kopiér køretøjer, fælles ruter, udskiftning, grafer og rutehjælp
2. ✅ Lettere at lære: tutorialen fortsætter med tog, og køretøjer overhaler på veje
3. ✅ Mål undervejs: kontrakter, selskabets niveau og hovedkontor; køretøjer sænker farten op ad bakke
4. ✅ Flere måder at spille på: fem scenarier med medaljer og en daglig udfordring (uden fælles rangliste)
5. ✅ Dybere jernbane: passagerer med rejsemål og skift, køreledninger og el-lokomotivet Heron (1940)
6. ✅ Skibe og havne: færge, fragtskib og tankskib, værft, klapbroer og olieplatforme fra 1940
7. ✅ AI-rivaler: 0–3 selskaber med egen farve, økonomi og personlighed, som kører lastbiler og busser

Senere ønsker:
- ✅ Postvogne i passagertog (ønsket af ejeren)
- ✅ Lufthavne og fly: tre fly fra 1935, 1948 og 1958 (ønsket af ejeren)
- ✅ Overblik over køretøjer, der bør skiftes ud (ønsket af ejeren)
- ✅ Nyere busser, postbiler, lastbiler, stålvogne og skibe (ønsket af ejeren)
- ✅ Varehuse ved siden af vejen i stedet for læssepladser (ønsket af ejeren)

Milepæl 8 venter, til ejeren beder om den.

## Milepæl 8 – iOS-app og beta ⬜
**Mål:** Spillet ligger i TestFlight og er klar til App Store.

Indhold:
- Spillet pakkes som iOS-app med Expo, og appen bygges i skyen med EAS.
- Gemte spil virker i appen. Haptik ved byggeri og leveringer.
- Ikon, opstartsskærm, privatlivsoplysninger og butiksside.

Færdig når:
- [ ] Appen er installeret via TestFlight på ejerens iPhone
- [ ] Beta med 50+ testere er gennemført, og de største fejl er rettet

Kræver ejeren: Apple Developer-konto og arbejde i App Store Connect.

---

## Efter v1.0 (ikke startet – byg ikke før ejeren beder om det)
Flere klimaer · avancerede togsignaler · flere sprog · Android

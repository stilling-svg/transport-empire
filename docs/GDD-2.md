# Game Design Document, del 2 – Transport Empire (MVP)

Fortsættelse af `docs/GDD.md`, som har afsnit 1–5. Her er afsnit 6–13. De samme regler gælder:
alle tal er starttal, de ligger i `src/data/`, og dokumentet opdateres før et regelsæt ændres.

---

## 6. Økonomi

### 6.1 Indtægt pr. levering
```
betaling = basistakst × mængde × afstand × tidsfaktor × tilskud × sværhedsmultiplikator
```
- **afstand** = Manhattan-afstand i felter mellem afhentnings- og leveringsstation.
- **tidsfaktor** = 1,0 indtil hurtig-grænsen. Derefter falder den lineært. Varer
  med høj følsomhed rammer gulvet på 0,25 efter 3 × grænsen, varer med lav
  følsomhed efter 6 × grænsen.
- **tilskud** = 1,0 normalt, 1,5 eller 2,0 på en aktiv tilskudsrute.
- **sværhedsmultiplikator** = 1,25 / 1,0 / 0,8 (Easy / Normal / Hard).
- **betalingsfaktor** = 0,3 (balancetal i `src/data/economy.json`), så en lastbil- eller
  busrute tjener sig hjem på 1–5 år.

### 6.2 Udgifter
Anlæg og køretøjer betales ved køb. Driften af køretøjer trækkes månedligt.
Vedligehold af infrastruktur koster 2 % af anlægsprisen om året. Renter af lån
trækkes månedligt.

### 6.3 Penge og lån

| | Easy | Normal | Hard |
| --- | --- | --- | --- |
| Startkapital | $300.000 | $200.000 | $100.000 |
| Maks. lån | $500.000 | $300.000 | $200.000 |
| Rente pr. år | 3 % | 5 % | 8 % |
| Betalingsmultiplikator | 1,25 | 1,0 | 0,8 |

Lån optages og tilbagebetales i trin af $10.000.

### 6.4 Tilskud og omdømme
- Hver 3. spilmåned (i gennemsnit) udlover en by eller industri et tilskud på en
  bestemt rute (vare A → B, 15–60 felter). Tilbuddet gælder i 1 år. Der er højst
  4 åbne tilbud ad gangen.
- Den, der først leverer på ruten, får ×1,5 i 2 år (×2,0 på Easy). Det gælder
  leverancer, hvor godset er hentet ved en station med A i oplandet og afleveres
  ved en station med B i oplandet.
- Tilbud og vundne tilskud står i nyhederne og i panelet 🏆, hvor ruten kan vises
  på kortet.
- Hver by har et omdømme (0–100) over for spilleren, startende på 50. Hver måned
  med betjening (passagerer/post hentet eller fødevarer/planker/brændstof/biler/strøm leveret) giver +2.
  Uden betjening glider det 1 point om måneden tilbage mod 50. Hvert skovfelt, der
  fældes inden for 10 felter af byens centrum, giver −3.
  Under 20 må spilleren ikke bygge stationer eller stop med byen i oplandet.

### 6.5 Kontrakter
En by eller industri beder om en mængde af en vare inden en frist, fx "240 t kul til Ashden
Power Station inden 12 måneder". Tal ligger i `src/data/company.json`.
- Spilleren vælger selv, om tilbuddet tages. Fristen løber fra den dag. Et tilbud gælder i 6
  måneder. Det første kommer i marts 1930, derefter i gennemsnit hver 4. måned. Der er højst
  3 tilbud og 3 kontrakter i gang ad gangen.
- **Til tiden:** en bonus oven i den normale betaling. **For sent:** en bøde på halvdelen af
  bonussen (valgt af ejeren). Tre måneder før fristen kommer en påmindelse. Lukker industrien,
  bortfalder kontrakten uden bøde.
- Varen må komme hvorfra som helst, men passagerer og post skal komme fra en anden by. Gods
  tæller også, når det hentes ved et stop, der selv når byen (fx fra en fabrik lige ved siden af).
  Kontraktens panel viser, hvilke af spillerens stop der tæller. Kun det,
  der leveres efter aftalen, tæller, og en last tæller kun for én kontrakt.
- Der tilbydes kun noget nyt: varer, som selskabet ikke har bragt til stedet det seneste år,
  og som kan hentes inden for 60 felter. Fabriksvarer tilbydes, når en fabrik er i gang, eller
  fra niveau 3.
- Bonus = takst × mængde × 30 felter × 0,3 × niveauets faktor × sværhedsgrad.

| Niveau | Mængde | Frist | Faktor | Typisk bonus (Normal, kul) |
| --- | --- | --- | --- | --- |
| 1 | 120–240 | 12 mdr. | 1,5 | $7.500 |
| 2 | 250–450 | 12 mdr. | 1,2 | $11.500 |
| 3 | 450–800 | 15 mdr. | 0,8 | $13.500 |
| 4 | 800–1.300 | 18 mdr. | 0,65 | $18.500 |
| 5 | 1.300–2.200 | 24 mdr. | 0,5 | $23.500 |

Klarer man hver eneste kontrakt, giver det på Normal højst ca. $600.000 inden 1945 (målt på 6
spil); målet er $3.000.000. Mål og priser er derfor uændrede. Tutorialen har ingen kontrakter.

### 6.6 Selskabets niveau og hovedkontor

| Niveau | Navn | Leveret i alt | Byer betjent | Kontrakter klaret |
| --- | --- | --- | --- | --- |
| 1 | Local haulier | – | – | – |
| 2 | Regional carrier | 1.500 | 2 | 1 |
| 3 | County transport company | 15.000 | 4 | 3 |
| 4 | National carrier | 60.000 | 6 | 7 |
| 5 | Transport empire | 200.000 | 8 | 12 |

- Leveret er tons, sække og passagerer lagt sammen. Har kortet færre byer, er alle byer nok.
- Niveauet falder aldrig. Fordelen er større kontrakter (valgt af ejeren) og et større kontor.
- **Hovedkontor:** gratis, 2 × 2 felter på plan, tom jord, og kan flyttes gratis. Det vokser fra
  træhus over murstenskontor og rådhusagtig bygning til en art deco-skyskraber. Det kan ikke
  rives ned. Rydning af skov nær en by koster omdømme som ellers.

## 7. Mål, sejr og nederlag

- **Mål:** nå en samlet fortjeneste (indtægter minus udgifter, akkumuleret) inden
  et bestemt år.

| Sværhedsgrad | Mål | Frist |
| --- | --- | --- |
| Easy | $2.000.000 | 1. jan. 1960 |
| Normal | $3.000.000 | 1. jan. 1960 |
| Hard | $5.000.000 | 1. jan. 1960 |

Fortjenesten er alle indtægter minus alle udgifter siden start (byggeri og nye
køretøjer tæller som udgifter). Top-baren viser fremskridtet (🎯 41 %), og et tryk
viser detaljerne.

Målene er kalibreret med computerspillere på medium kort (december 2026):

| Computerspiller | Easy | Normal | Hard |
| --- | --- | --- | --- |
| Kun få godsbaner | næsten altid | 42 af 50 kort | aldrig |
| Kun lastbiler | altid, ca. 1943 | altid, ca. 1949 | aldrig |
| Kun busser | altid, ca. 1943 | 9 af 10 kort, ca. 1951 | sjældent |
| Kun passagertog | – | altid, ca. 1946 | 6 af 10 kort, ca. 1954 |
| Dygtig, bruger alt | altid, ca. 1938 | altid, ca. 1941 | 9 af 10 kort, ca. 1948 |

Hard kræver altså, at spilleren bruger flere slags transport og vælger gode ruter.
Passagertaksten var 4, men så vandt fire passagertog alene Normal omkring 1937.

- **Sejr:** målet er nået. Spilleren kan vælge at spille videre i fri tilstand.
- **Tiden er gået:** er målet ikke nået 1. januar 1960, kan spilleren vælge at
  spille videre uden mål eller starte et nyt spil.
- **Nederlag (konkurs):** kassebeholdningen er negativ, og lånet er maksimalt.
  Spilleren advares efter 1 og 3 måneder. Efter 6 måneder i træk er spillet tabt.
- **Fri sandkasse:** samme regler og penge som Normal, men uden mål og frist.
- Når sejr, tid eller konkurs indtræffer, sættes spillet på pause, og et vindue
  forklarer, hvad der er sket. Ved konkurs stopper spillet, men kortet kan ses.

## 7½. Scenarier og daglig udfordring

Et fast kort, én opgave, et antal år og tre medaljer. Tal ligger i
`src/data/challenges.json`. De erstatter det almindelige mål; alle andre regler er som i
Normal. Konkurs gælder stadig.

| Scenarie | Kort | År | Opgave | Bronze | Sølv | Guld |
| --- | --- | --- | --- | --- | --- | --- |
| Coal Rush | Tempereret | 6 | Lever kul | 10.000 t | 22.000 t | 40.000 t |
| Island Hopper | Øer | 3 | Betjen byer | 5 | 8 | 10 |
| Desert Oil | Ørken | 10 | Få én by til at vokse | 25 % | 50 % | 80 % |
| Mountain Line | Bjerge | 12 | Samlet fortjeneste | $300.000 | $900.000 | $1.800.000 |
| Steel Age | Tempereret | 15 | Lever biler til byerne | 8.000 t | 20.000 t | 35.000 t |

- **Oplåsning (valgt af ejeren):** bronze i ét scenarie åbner det næste.
- Et scenarie slutter, når guld er nået, eller når tiden er gået.
- **Daglig udfordring:** datoen på telefonen bestemmer kort, landskab og opgave, så alle får
  det samme den dag. Den varer altid alle fem spilår (valgt af ejeren).

| Dagens opgave (skifter på tur) | Bronze | Sølv | Guld |
| --- | --- | --- | --- |
| Samlet fortjeneste | $20.000 | $100.000 | $200.000 |
| Passagerer | 15.000 | 35.000 | 55.000 |
| Gods (alt undtagen passagerer og post) | 6.000 t | 15.000 t | 30.000 t |
| Post | 4.000 | 10.000 | 18.000 |

- Passagerer og post tæller kun, når de kommer til en anden by.
- Medaljerne er sat ud fra simple computerspillere: de når mindst bronze i alle fem scenarier
  og typisk sølv i passagerer, gods og post. Fortjeneste er sværest i bjerge og ørken.
- Top-baren viser vejen mod næste medalje. Bedste resultat gemmes i browseren, og resultatet
  kan kopieres som tekst. Der er ingen fælles rangliste (kræver en server).
- Udfordringer har deres eget autosave, så det almindelige spil aldrig overskrives.
  Hovedmenuen viser en ekstra knap, når en udfordring er i gang.

## 7¾. Rivaler
Valgt af ejeren den 28. december 2026. Tal og navne ligger i `rivals.json`.

- **Antal:** 0–3 vælges på startskærmen; et nyt spil foreslår 1. Scenarier, den daglige
  udfordring, tutorialen og ældre gemte spil har ingen. Kortet er det samme med og uden rivaler.
- **Samme regler:** Rivaler har samme startpenge, lån, priser, betaling, vedligehold og nedbrud som
  spilleren. De kører kun lastbiler og busser, ikke tog, skibe eller post.
- **Personlighed:** *Forsigtig* låner lidt, åbner sjældent ruter og holder sig fra steder, andre
  betjener. *Støt* går efter god fragt. *Aggressiv* låner alt, hvad den kan, udvider hurtigt og
  går efter de byer og industrier, spilleren betjener. Med tre rivaler er der én af hver.
- **Hver måned** køber en rival flere vogne, hvor der hober sig gods op, udskifter gamle, bygger en
  forsvunden vej igen og lukker ruter, der giver underskud efter 18 måneder.
- **Størrelse:** Højst 16, 28 eller 40 køretøjer pr. rival på et lille, mellem eller stort kort.
- **Konkurrence:** Henter flere selskaber på samme sted, deles varerne ligeligt mellem selskaberne og
  derefter mellem hvert selskabs stop. Et tilskud går til den, der leverer først, og kun vinderen får bonus.
- **Veje er gratis for alle.** Ingen kan fjerne andres veje, stop eller depoter eller sætte stop på
  andres veje. Fortryd fjerner kun spillerens eget byggeri.
- **Omdømme, kontrakter, niveau og mål** tæller kun spillerens egne leverancer. Byer og
  industrier vokser også af rivalernes kørsel.
- **Konkurs:** Seks måneder med minus og fuldt lån. Vogne, stop og depoter forsvinder, og vejene må
  alle bruge og fjerne.
- **Overblik:** ☰ → Companies viser en rangliste med værdi, årets resultat og antal køretøjer. Tryk på en
  rival for at se dens ruter. Rivalernes farver er blå, violet og gul. Nyheder fortæller om deres første rute,
  ruter ved spillerens steder, vundne tilskud og konkurs.

## 8. Styring og UI (touch først)

- **Tilstande:** Se · Vej · Jernbane · Station · Depot · Tunnel · Elledning · Nedrivning. Tilstanden
  vælges i en værktøjslinje nederst, hvor tommelfingeren når. En knap 🚗/🚂/⚡/🚢/✈
  skifter mellem vejværktøjer (vej, busstop, varehus, depot),
  jernbaneværktøjer (spor, banegård, vigespor, bro, signal, togdepot) og strøm (elledning, transformator, køreledninger) og skibe (havn, værft) og fly (lufthavn). Tunnel findes ved
  både vej og jernbane. Kraftværkets panel har også knappen "Build power line".
- **Se-tilstand:** træk med én finger for at panorere, knib for at zoome, tryk
  for at se info om et felt, et køretøj eller en by.
- **Byggetilstande:** træk med fingeren for at bygge. En gennemsigtig
  forhåndsvisning viser prisen, før man slipper. Panorering sker med to fingre.
- **Byggepile (vej og spor):** et tryk på et felt viser otte pile rundt om det. Et
  tryk på en pil bygger ét felt i den retning (to felter for de fire skrå pile), og
  pilene flytter med til den nye ende. Holdes pilen nede, bygges der videre, til
  man slipper, noget er i vejen, eller linjen møder en vej eller et spor. Over
  vand bygger ét tryk hele broen (prisen står ved pilen), men en pil, der holdes
  nede, stopper før vandet. Overkørsler krydses i ét hug. Pile, der ikke kan
  bruges, er grå, og et tryk på dem fortæller hvorfor. Alt fra ét tryk fortrydes
  samlet. Regler og priser er de samme som ved træk, og pilene står også for
  enden, når man har trukket en linje. Kortet glider, så pilene bliver under fingeren.
- **Rotation:** kortet kan drejes 90° ad gangen, så det ses fra fire sider. Det sker
  med knapperne ⟲ ⟳ i top-baren, ved at dreje to fingre på skærmen eller med
  tasterne Q/E. Rotationen ændrer kun visningen, ikke selve spillet.
- **Følg et køretøj:** knappen 🎥 Follow i køretøjets panel. Kameraet glider tæt på og
  holder bussen, lastbilen eller midten af toget midt på skærmen, også gennem
  tunneler og i depotet. Man kan stadig zoome og dreje kortet. En linje nederst
  viser navn og status; et tryk på den åbner panelet. Det stopper med ✕, når man
  trækker i kortet, bygger, redigerer en rute eller sælger køretøjet.
- **Vælg rute:** stoppene står på én lav række, som man stryger sidelæns i, så kortet altid kan ses og
  trykkes på, uanset hvor mange stop ruten har. Et tryk på et stop i rækken ændrer eller fjerner det.
  Ligger telefonen ned, skjules værktøjslinjen imens.
- **Fortryd** (Undo, knappen ↶ ved siden af teksten over værktøjslinjen) af de seneste 10 byggehandlinger. Fortryd refunderer hele
  prisen.
- **Top-bar:** ☰-menu, dato, hastighed (pause/1x/2x/4x), rotation, penge,
  fremskridt mod målet (🎯), kontrakter og tilskud (🏆) og nyheder (📰).
- **Kontrakter:** 🏆 eller ☰ → Contracts viser kontrakter i gang og tilbud. De står også i
  panelet for byen eller industrien. ☰ → Company viser niveauet, kravene til det næste og
  knappen til hovedkontoret; det samme gør et tryk på hovedkontoret.
- **☰-menuen:** gem, indlæs, lister over køretøjer, stationer og byer (tryk for at
  hoppe derhen på kortet), økonomi, selskab, kontrakter, tilskud, nyheder, mål, til/fra for bevægelse,
  vejr, musik og lyde, kopiér kortlink, nyt spil og hovedmenu.
- **Industrikort:** knappen 🗺 under top-baren (også i ☰) gør kortet mørkere og sætter et
  mærke på hver industri, som kan ses uanset zoom. Farven viser varekæden (rød: kul og
  strøm, gul: korn og fødevarer, grøn: træ og planker, sort: olie og brændstof, blå: jern, stål og biler). Runde mærker leverer råvarer,
  firkantede modtager dem. En grøn prik betyder, at industrien er med i en rute i drift.
  Nederst vælger man én slags; så peger mærker ved skærmens kant mod dem, der ligger
  udenfor. Et tryk på et mærke hopper derhen og åbner panelet. Kortet kan være åbent,
  mens man bygger (uden mørklægning).
- **Nyheder:** et tryk på en overskrift med 🔍 Show hopper til stedet og åbner panelet for
  det, der ligger der (kraftværk, by osv.). I nyhedsarkivet (📰) kan de seneste 12
  nyheder trykkes på samme måde. Nyheder uden et sted, fx om brændstofpriser, åbner arkivet.
- **Paneler:** køretøjsliste, stationsoversigt, økonomi (månedsregnskab og graf over årenes
  indtægter, udgifter og fortjeneste; de seneste 10 år eller alle),
  tilskud og byer.
- **Udseende:** et jernbaneselskab fra 1930'erne. Top-bar og værktøjslinje er
  flaskegrøn lak med messing, paneler er cremefarvet køreplanspapir med et rødt
  stationsskilt som overskrift, og tal står på mørke skilte. Alt har samme hårde
  pixelkanter som kortet. Skrifttypen "Empire" og alle ikoner er projektets egne
  (`tools/build-font.py` og `src/art/icons.ts`). Længere tekst står med telefonens
  almindelige skrift, så den er let at læse.
- Trykmål er mindst 40 punkter brede (36 på de smalleste telefoner) og 44 høje. Farver kombineres altid med ikoner.

## 9. Gem og indlæs

- **Autosave:** hver spilmåned og når appen lukkes eller skjules. Continue i
  hovedmenuen indlæser det. Eksempelkortet bag menuen og tutorialen gemmes ikke.
- Scenarier og daglig udfordring har deres eget autosave (afsnit 7½).
- Tre manuelle gemmepladser (☰ → Save game). Hver plads viser største by, dato,
  penge, kortstørrelse, sværhedsgrad og hvornår der blev gemt.
- Gemte spil ligger i browserens database (IndexedDB) på den enhed, de er gemt på.
- Gemte spil indeholder seed, indstillinger, versionsnummer og fuld spiltilstand
  (også tilfældighedernes tilstand), så et indlæst spil fortsætter præcis som før.
  Fortryd-listen gemmes ikke.
- Gemte spil fra ældre versioner skal kunne indlæses (migrering ved versionsskift).
  En gemt fil fra version 1 ligger i testene og skal altid kunne indlæses.

## 9½. Tutorial

Et fast, håndlavet kort (40×36, Easy) med to byer, Ashby og Brookfield, en
kulmine og et kraftværk. En gul boks øverst guider spilleren i 17 trin og går
selv videre, når trinnet er udført:
velkomst og styring → vej mellem byerne → to busstop → depot → køb bus og
giv den en rute → se den køre → vej og varehuse ved mine og kraftværk →
køb kullastbil med fuld last → skift til jernbane → to banegårde → spor →
togdepot → køb kultog med 3 vogne → første levering → vigespor midtvejs →
kopiér toget → afslutning med tip om signaler, broer og ☰-menuen.
Man kan springe over når som helst. Til sidst kan man spille videre på kortet
eller starte et rigtigt spil. Det tager omkring 10 minutter.

## 10. Grafik og lyd

- **Endelig stil:** isometrisk pixel-art i 90'er-stil med animationer (røg fra
  damplokomotiver, blinkende signaler, kraner). Det skal ligne et levende
  modeltogsanlæg.
- **Sådan laves den:** al grafik er original og tegnes af projektets eget værktøj.
  Hver ting er en lille 3D-model i `src/art/`, som `npm run art` tegner som
  pixel-art fra alle fire sider med fælles palet, lys og skygge. Resultatet er ét
  billede (`src/assets/atlas.png`) plus en liste over, hvor hver ting ligger.
  Vil man bruge en grafikers billeder, udskiftes de i det billede.
- Huse vokser fra landsbyhuse til etagehuse, jo større byen er, og jo tættere de
  ligger på centrum. Byer over 500 indbyggere har en kirke.
- Køretøjer viser deres last, følger svingene og kører bag huse, træer og bakker.
- Spillerens selskabsfarve bruges på køretøjer og stationer.
- **Levende verden (kun pynt, påvirker aldrig spillet):** bølger på vandet, røg fra
  damptog, fabrikker og huse, private biler og fodgængere i byerne (flest i store
  byer) og bomme, der går ned, når et tog kommer. Bybiler holder tilbage for
  spillerens køretøjer og sinker dem ikke.
- **Røg fra industrier:** skorstenene ryger kun, når industrien er i drift: et
  køretøj med en rute (vej eller bane) forbinder den med en aftager eller
  leverandør af varen. Så kan man se på kortet, hvad der er koblet på.
- **Kulbrud (kun udseende):** ved siden af kulminen ligger en åben udgravning i trin med
  kullag, minespor og en gravemaskine, der arbejder, når minen er i drift. Den ligger
  på frit, fladt land. Bygger spilleren der, flytter eller forsvinder den. Priser er
  uændrede. Enkelte miner har ikke plads til en.
- **Overgange (kun udseende):** ørken, græs, jungle, marker, klipper og sne løber ujævnt
  ind i hinanden. Ryddet jord under veje, spor og stop ligner landet omkring, så en vej
  gennem ørkenen ligger på sand.
- **Bakker:** busser, lastbiler, tog og byens biler hælder op eller ned på ramper.
- **Olie:** oliefeltet har et boretårn af træ, en tank og to nikkende pumper, der kun
  bevæger sig, når feltet er i drift. Raffinaderiets flamme brænder også kun i drift.
  Olie køres i sorte tankbiler og tankvogne, brændstof i creme og røde.
- **Stål:** jernminen har sit eget brud med rød malm. Stålværket ryger og gløder kun, når
  både kul og malm køres dertil. Bilfabrikken har nye biler på pladsen, og de biler, en by
  får, kører bagefter i dens gader: trafikken kan blive godt dobbelt så stor (kun pynt).
- **Elmaster:** stålmaster på hvert andet felt med hængende ledninger, også skråt.
- **Kyster (kun udseende, ingen ændrede priser):** ved hav og søer skifter kysten i
  strækninger mellem strand (sand, lavt vand og skum), klipper med sten i vandet og
  grønne skrænter med siv. Høje kyster og bjerge får altid klipper, og ørken får
  strand. Floder har de samme bredder uden skum og lavt vand.
- **Havnefront (kun udseende):** byer med vand tæt på husene får en havnefront, og
  den bliver større, når byen vokser. Under 500 indbyggere: trædæk, en træbro og
  joller. Fra 500: stenkaj med gelænder, lygter, bænke og både. Fra 900: også
  pakhuse og en kran. Byens folk går tur på kajen. Bygger spilleren på kajen,
  viger pynten.
- **Broer (kun udseende, samme pris):** vejbroer er af træ, sten, mursten eller
  stål, og togbroer er træbukke, stenbuer eller stålgitter. Stedet bestemmer:
  sten eller mursten ved byer, stål i bjerge, træ i skove og ellers tilfældigt.
  Lange broer er af stål eller sten.
- **Banegårdshal (kun udseende):** ligger to eller flere perroner side om side i
  samme station, får de et buet tag af jern og glas med ur i gavlen. Togene kan ses
  gennem glasset. En enkelt perron er stadig åben.
- **Skibe:** hvide færger, fragtskibe med synlig last og tankskibe, med røg og skum bag sig.
  Klapbroer løfter to halvdele, og havnen har kran og pakhus.
- **Tunnelåbninger:** af sten til veje og af mursten til tog. Køretøjerne forsvinder
  ind i mørket og kommer til syne på den anden side.
- **Læsning og losning:** vognene tømmes og fyldes én ad gangen, mens varer og
  passagerer flyttes mellem vogn og perron. Ventende varer og passagerer kan ses
  ved stoppene. Betalingen svæver op, når varerne er losset.
- Alt dette står stille på pause og kan slås fra i ☰ (✨ Motion). Vejr og skyer har
  deres egen knap (🌧 Weather, afsnit 13).
- **Musik:** fire egne numre i rolig 1930'er-swing (klarinet, klaver, bas og
  whiskers). De spilles i tilfældig rækkefølge med 18–45 sekunders stilhed imellem.
- **Effekter:** dunk ved byggeri, brag ved nedrivning, mønt ved betaling, fløjt og
  dampstød fra damptog, horn fra andre tog og skibe, hvinende dæk og bremser, når fly lander, en bus eller lastbil i ny og næ, klokke
  ved vigtige nyheder og fanfare, når målet er nået. Knapper siger et lille klik.
- **Omgivelser:** regn, torden efter lyn, fugle ved skov (ikke i regn, sne og vinter)
  og svag bymummel ved store byer.
- Man hører kun det, der er på skærmen, og svagere jo længere der er zoomet ud. Den
  samme lyd gentages ikke tæt efter sig selv, så mange køretøjer ikke larmer.
- På pause høres kun musik, knapper og eget byggeri. Lyden stopper, når spillet er
  skjult. Musik og lyde kan slås til og fra hver for sig i ☰ og i hovedmenuen, og
  valget huskes. Telefoner tillader først lyd efter det første tryk.
- Alt laves i koden, og lydene påvirker aldrig selve spillet.

## 11. Åbne spørgsmål (besvares senere)

- Endeligt navn på spillet.
- Lokalisering til flere sprog end engelsk.

## 12. Tilfældige hændelser

Formålet er spændende beslutninger, ikke straf. Tre regler:
1. **Varsel før det slemme** (lukning varsles 3 måneder før, strejke 1 måned før).
2. **Spilleren kan gøre noget** (service mod nedbrud, betjening mod lukning,
   flere ruter mod uheld på én).
3. **Rolig start:** ingen negative hændelser det første år.

Alt styres af en seedet RNG, så samme seed og samme handlinger giver samme forløb.
Tal ligger i `src/data/events.json`. Hændelser vises i en nyhedslinje og et
nyhedsarkiv (📰), hvorfra man kan hoppe til stedet på kortet. Små nyheder (nedbrud,
slut på strejke/boom) vises ikke som overskrift. Målt på 3 kort giver det ca. 3–4
overskrifter om året (ca. hvert 2. minut ved 1x).

### 12.1 Nedbrud og service
- Pålidelighed starter på 100 % og falder 0,35 %-point om dagen (dobbelt så hurtigt
  efter 25 år), ned til 20 %.
- Risiko for nedbrud pr. dag = (1 − pålidelighed)² × 4 %. Et nedbrud stopper
  køretøjet 2–4 dage på vejen, og køretøjer bag det holder i kø, til de kan overhale.
- Hver 120. dag kører køretøjet selv til sit depot til service (1 dag), og
  pålideligheden bliver 100 % igen (85 % for køretøjer over 25 år).
  Spilleren kan også sende et køretøj til service.
- Hvert depot har plads til 8 køretøjer. Et depot med køretøjer kan ikke rives ned.

### 12.2 Industrier lever
- Produktion kan stige (12 % chance pr. måned, ×1,25, op til 4× start) ved god betjening og falder (×0,8, ned
  til ¼) ved dårlig betjening. Ubetjente industrier får lov at være i fred.
- En industri tæller som betjent, når der hentes gods fra den, eller når den får
  leveret gods (fabrikker og kraftværker).
- En industri, der har været helt ubetjent i 36 måneder, kan (1,5 % pr. måned)
  varsle lukning om 3 måneder. Der går mindst 8 måneder mellem to varsler. Begynder spilleren at betjene den, aflyses lukningen.
  Den sidste industri af en slags lukker aldrig.
- Nye industrier åbner (ca. 4 % chance pr. måned, mere hvis der er færre end ved
  start) på ledige pladser på kortet.

### 12.3 Korte begivenheder (ca. 12 % chance pr. måned)
| Begivenhed | Virkning | Varighed |
| --- | --- | --- |
| Fund / rekordhøst / fint tømmer / ny oliebrønd / ny malmåre | Dobbelt produktion, oftest hos en betjent industri | 3–6 mdr. |
| Strejke | Ingen produktion hos en betjent industri (varsles en måned før) | 1 md. |
| Byfest | Dobbelt så mange passagerer i en by | 1 md. |
| Lavkonjunktur | Leveringer betaler 25 % mindre | 6 mdr. |
| Brændstofpriser | Driftsudgifter ±20 % | 12 mdr. |

## 13. Årstider og vejr

Årstid og vejr følger af datoen og kortets seed. Samme spil får altid samme vejr.
Tal ligger i `src/data/weather.json`.

### 13.1 Årstider
En årstid varer ca. 90 sekunder ved 1x. Farverne glider over i hinanden i 24 dage
omkring 1. marts, 1. juni, 1. september og 1. december.

| Årstid | Udseende | Korn fra gårde |
| --- | --- | --- |
| Forår (mar–maj) | Lysegrønt græs, blomstrende træer, spirende marker | 75 % |
| Sommer (jun–aug) | Mørkere grønt, gult korn | 100 %, august 175 % |
| Efterår (sep–nov) | Orange træer, gulgrønt græs, høstede marker | sep–okt 175 %, nov 100 % |
| Vinter (dec–feb) | Sne på jord, træer og tage; veje og spor er fri | 50 % |

Over et helt år giver en gård det samme som før. Kort med mindst 40 % ørken og
jungle får ingen sne. Spillet starter 1. januar 1930 med forårsfarver.

### 13.2 Vejr
- Hver 30 dage er der højst én periode på 8–18 dage med regn, tordenvejr eller sne
  (chance: vinter 55 %, forår 45 %, sommer 30 %, efterår 60 %; meget mindre i ørken).
- **Snevejr** gør vejkøretøjer 20 % langsommere, **tordenvejr** 10 %. Almindelig regn
  gør ikke noget. Tog kører altid med fuld fart.
- **Roligt første år:** i 1930 sinker vejret ingen, og gårde giver mindst 100 %.
- Vejret står som ikon ved datoen. Et tryk på datoen viser årstid, vejr og virkning.

### 13.3 Skyer
Et par lette, gennemsigtige skyer driver af og til forbi med en svag skygge. De
forsvinder, når man bygger, redigerer en rute eller zoomer tæt på, og de fanger
aldrig tryk. Regn, sne og skyer kan slås fra i ☰; virkningen på spillet er den samme.

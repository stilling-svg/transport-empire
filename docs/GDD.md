# Game Design Document – Transport Empire (MVP)

Dette dokument beskriver reglerne for version 1.0. Alle tal er **starttal til
balancering**. De ligger i `src/data/` og justeres efter spiltest. Ændres et
regelsæt, så opdateres dette dokument først.

---

## 1. Overblik

- **Genre:** Transport-tycoon-strategi i realtid med pause og hastigheder (1x/2x/4x).
- **Kerne-loop:** Spilleren aflæser kortet, bygger forbindelser, sætter køretøjer
  ind og tjener penge. Byer og industrier vokser af det, og pengene bruges til at
  udvide netværket.
- **Et spil varer** 30 spilår (1930–1960): ca. 3 timer ved 1x, 45 minutter ved 4x.
  Man kan spille videre bagefter.
- **Spilstart:** år 1930. Nye køretøjer bliver tilgængelige med tiden.
- **Tid:** 1 spildag = 1 sekund ved 1x. 1 år ≈ 6 minutter ved 1x.

## 2. Spilstart og indstillinger

Når spilleren åbner spillet, vises hovedmenuen oven på et eksempelkort:
**Continue** (stor knap, når der findes et autosave), **New game**, **Load game**
**Scenarios**, **Daily challenge** og **Tutorial**. "New game" åbner startskærmen med indstillingerne herunder. Et
delt link med seed starter direkte på det kort, medmindre der findes et autosave.
Så vises menuen med knappen **Play the shared map**, så intet spil overskrives.

| Indstilling | Valg | Standard |
| --- | --- | --- |
| Korttype | 🌳 Tempereret · 🏜 Ørken · 🌴 Jungle · 🏔 Bjerge · 🏝 Øer · ✏️ Custom | Tempereret |
| Terræn i % (skydere) | Vand, bjerge, skov, jungle, ørken; græs er resten | efter korttype |
| Kortstørrelse | Small 64x64 · Medium 128x128 · Large 256x256 | Medium |
| Sværhedsgrad | Easy · Normal · Hard · Sandbox (fri, uden mål) | Normal |
| Antal byer | Few · Normal · Many | Normal |
| Rivaler | 0 · 1 · 2 · 3 | 1 |
| Seed | Tilfældigt (🎲) eller indtastet | Tilfældigt |

Korttyperne (andel af hele kortet i %):

| Korttype | Vand | Bjerge | Skov | Jungle | Ørken | Græs |
| --- | --- | --- | --- | --- | --- | --- |
| Tempereret | 22 | 8 | 20 | 0 | 0 | 50 |
| Ørken | 8 | 10 | 2 | 0 | 55 | 25 |
| Jungle | 18 | 6 | 10 | 45 | 0 | 21 |
| Bjerge | 15 | 40 | 20 | 0 | 0 | 25 |
| Øer | 55 | 5 | 15 | 5 | 0 | 20 |

Grænser: højst 60 % vand og højst 85 % i alt uden græs. Flyttes én skyder over
grænsen, bliver de andre mindre. Søer og floder kommer oven i vandet, så målt vand
kan være lidt højere. Seed, korttype og terræn gemmes i linket.

## 3. Kortgenerering

### 3.1 Pipeline
1. **Seed** → én seedet RNG (fx mulberry32 eller sfc32). Samme seed og samme
   indstillinger giver altid præcis det samme kort.
2. **Højdekort:** lagdelt simplex-støj (fBm). Felterne rangeres efter højde: de
   laveste (vand-%) bliver hav, de højeste (bjerg-%) bliver bjerge i højde 6–15,
   resten lavland i højde 1–5.
3. **Vand:** havet hænger sammen med kanten. Søer dannes i lavninger. Floder løber
   fra højt terræn mod havet (flere på våde kort, færre i ørken).
4. **Terræn:** lavlandet fordeles efter "fugtighed": det tørreste bliver ørken, det
   vådeste jungle, derefter skov i klynger; resten er græs og ujævnt land.
   Øer forbindes med fastlandet med smalle landtanger.
5. **Byer:** placeres på fladt land nær vand og med god afstand til hinanden.
6. **Industrier:** placeres efter terræn (miner i bakker, skov i skovområder,
   gårde på sletter, olie i ørken eller på lavt, åbent land) og nær relevante
   aftagere. Olie og derefter stålkæden placeres sidst.
   **Afstand:** kul- og jernminer, oliefelter, olieplatforme, gårde og skove har mindst 10 frie felter til
   alle industrier, der kan modtage deres vare. Det gælder også industrier, der åbner senere.
7. **Landbrugsjord:** lægges rundt om gårde i en afstand af 3 felter. Skov og jungle
   vokser hverken på markerne eller på felterne lige op ad dem. Det gælder også
   gårde, der åbner senere i spillet.
8. **Validering** (afsnit 3.3). Fejler kortet, rettes det, eller der genereres
   igen med et afledt seed.

### 3.2 Terræn

| Terræn | Byggepris (multiplikator) | Note |
| --- | --- | --- |
| Græs | 1,0 | Billigst og mest almindeligt |
| Ujævnt land | 1,2 | |
| Landbrugsjord | 1,5 | Skal ryddes |
| Skov | 1,0 + rydning $50/felt | Rydning nær en by koster omdømme (afsnit 6.4) |
| Klipper/bjerge | 3,0 | Stejlt og dyrt; sne på toppene |
| Ørken | 1,2 | Sand. Ingen gårde eller skove; byer undgår ørken |
| Jungle | 1,0 + rydning $100/felt | Tæt skov; skovindustrier ligger gerne her; ingen gårde |
| Vand | Kræver bro | Landtransport kan ikke krydse vand uden bro |

**Hældning:** at bygge på skrånende felter koster ×1,5, og lave felter, der hæves,
koster $150 ekstra pr. trin (afsnit 5.1). Tog kører 30 % langsommere
op ad bakke. Lastbiler og busser kører 20 % langsommere op ad bakke (tal i `src/data/vehicles.json`).

### 3.3 Valideringsregler
Et kort er spilbart, når alle reglerne er opfyldt:
- Mindst 4 / 8 / 14 byer (small / medium / large).
- Mindst 70 % af landfelterne hænger sammen i ét landområde.
- Alle seks varekæder har mindst én kilde og én aftager inden for 40 felter af
  hinanden på samme landområde.
- Ingen byer eller industrier ligger på vand eller oven i hinanden.
- Byer ligger mindst 12 felter fra hinanden.

## 4. Byer og industrier

### 4.1 Varer

| Vare | Enhed | Basistakst | Hurtig-grænse (dage) | Følsomhed for tid |
| --- | --- | --- | --- | --- |
| Passagerer | personer | 2 | 10 | Høj |
| Post | sække | 5 | 8 | Høj |
| Fødevarer | ton | 5 | 15 | Høj |
| Kul | ton | 3 | 40 | Lav |
| Korn | ton | 3 | 30 | Middel |
| Træ | ton | 3 | 40 | Lav |
| Planker | ton | 4 | 30 | Lav |
| Råolie | ton | 3 | 40 | Lav |
| Brændstof | ton | 5 | 25 | Middel |
| Jernmalm | ton | 3 | 40 | Lav |
| Stål | ton | 4 | 40 | Lav |
| Biler | ton | 6 | 25 | Middel |

### 4.2 Varekæder og industrier

| Industri | Producerer | Modtager | Grundproduktion pr. måned |
| --- | --- | --- | --- |
| Kulmine | Kul | – | 60 t |
| Kraftværk | – | Kul | (aftager alt) |
| Gård | Korn | – | 50 t |
| Fødevarefabrik | Fødevarer | Korn | Omdanner 1:1 |
| Skov | Træ | – | 50 t |
| Savværk | Planker | Træ | Omdanner 1:1 |
| Oliefelt | Råolie | – | 50 t |
| Olieplatform (fra 1940) | Råolie | – | 80 t |
| Raffinaderi | Brændstof | Råolie | Omdanner 1:1 |
| Jernmine | Jernmalm | – | 50 t |
| Stålværk | Stål | Kul og jernmalm | 1 t kul + 1 t malm → 2 t stål |
| Bilfabrik | Biler | Stål | Omdanner 1:1 |
| By | Passagerer, Post | Passagerer, Post, Fødevarer, Planker, Brændstof, Biler | Passagerer: indbyggere / 8, post: indbyggere / 20 |

**Olie:** small/medium/large har 2/3/6 oliefelter og 1/2/4 raffinaderier fra 1930.
Hvert oliefelt har et raffinaderi inden for rækkevidde, og raffinaderier ligger nær en
by og helst ved vand. I gemte spil fra før olien åbner de med tiden med en nyhed.
Olieplatforme til havs åbner fra 1940 (afsnit 5.4).

**Stål og biler:** small/medium/large har 1/3/6 jernminer, 1/2/4 stålværker og 1/2/4
bilfabrikker fra 1930. Stålværket kræver både kul og jernmalm; er der for lidt af det
ene, bliver resten af det andet på lageret, og panelet viser, hvad der mangler. Kul kan
altså køres til kraftværket eller stålværket. Når et stop når begge, får den med mindst
på lager kullet. Jernminer ligger helst i bakker, og bilfabrikker nær en by. I gemte spil
fra før stålet åbner de med tiden (en industritype, der helt mangler, kommer først og
oftere).

**Produktionsændringer:** Hver måned vurderes hver kilde. Transporteres mindst
60 % af produktionen, er der en chance for, at produktionen stiger. Betjenes en
industri dårligt (under 20 %), er der risiko for fald. Industrier kan lukke og nye
kan åbne – se afsnit 12.

### 4.3 Byvækst
En by vokser hurtigere, når den
- har en station med passager- og/eller posttrafik,
- har fået fødevarer leveret den seneste måned,
- har fået planker leveret den seneste måned,
- har fået brændstof leveret den seneste måned,
- har fået biler leveret den seneste måned,
- har fået strøm den seneste måned (afsnit 4.4).

Byer bygger nye huse og veje automatisk. De river aldrig spillerens anlæg ned.

**Sådan vokser en by (milepæl 5, tal i `src/data/towns.json`):**
- Hver måned vokser indbyggertallet 0,05 %, plus 0,25 %, hvis byens passagerer
  eller post blev hentet sidste måned, plus 0,15 % for fødevarer og 0,15 % for
  planker, 0,15 % for brændstof, 0,15 % for biler og 0,15 % for strøm sidste
  måned (højst 1,05 % om måneden).
- Der bor ca. 50 personer pr. hus, højst 100. Byen bygger op til 2 nye huse om
  måneden ved siden af sine gader, så tæt på centrum som muligt. Er der ikke
  plads, forlænger den en gade udad i et gitter med en gade for hvert 3. felt.
- **Aldrig to veje side om side:** en ny gade må ikke ligge klods op ad en anden vej i
  samme retning, hverken byens egen, nabobyens eller spillerens. Mellem nye
  gader er der plads til to rækker huse (én række i den gamle bykerne). Gader, der mødes, bliver koblet sammen.
- Byer bygger kun på fri jord (ikke klipper, landbrugsjord, vand eller noget,
  spilleren ejer) og højst 10 felter fra centrum.
- Byens panel viser indbyggertal, vækst og hvad byen mangler.

### 4.4 Elektricitet
Kul, der leveres til et kraftværk, kan sælges videre til byerne som strøm. Betalingen
kommer oven i den almindelige betaling for kullet. Tal ligger i `src/data/power.json`.

- **Ledninger:** spilleren trækker en elledning fra kraftværket til byen for $500 pr.
  felt, ens overalt. Den går over veje, spor, skov, vand og huse. En ledning når
  det, den rører eller ligger lige ved siden af, og kan have sidegrene.
- **Transformatorstation ($10.000):** et ledningsnet forsyner kun én by, nemlig den
  nærmeste målt langs ledningen. Med en transformatorstation et vilkårligt sted på
  nettet får alle byer på det strøm. Den bygges oven på en ledning på åben jord, og man
  trækker selv ledningerne videre til byerne. Der kan ikke bygges andet på feltet.
  I ældre gemte spil med flere byer på nettet går lyset ud i de andre byer efter 10
  dage, og en nyhed fortæller hvorfor.
- **Forbrug:** en by vil have strøm for 50 tons kul om måneden pr. 1.000 indbyggere.
- **Pris:** $12 pr. ton kul × sværhedsgrad (og 25 % mindre i en lavkonjunktur). Byerne
  betaler den 1. i måneden. Det står som "Electricity sold" i økonomien.
- **Lager:** et kraftværk gemmer op til 300 tons kul. Er der for lidt, deles strømmen
  efter byernes størrelse. Under strejke leverer kraftværket ikke strøm.
- **Lys:** byer med strøm får lys i vinduerne og elektriske gadelygter. Efter 10 dage
  helt uden strøm går lyset ud. Første gang en by får strøm, er det en stor nyhed.
- Strøm tæller som betjening og giver +2 i omdømme om måneden (afsnit 6.4).
- Ledninger kan fjernes og fortrydes som alt andet, og vedligehold er som for veje.
  Ligger der en af spillerens veje under ledningen, fjernes vejen først.
- Byer bygger ikke huse under en ledning, men gerne gader.

### 4.5 Passagerer med rejsemål
Hver passager vil til en bestemt by og stiger kun på en bus eller et tog, der bringer dem
tættere på. Tal ligger i `src/data/travel.json`.
- **Rejsemål (valgt af ejeren):** kun byer, selskabet kan køre dem til fra stoppet. Store byer
  trækker flest. Ingen vil til den by, de er i, så ture inden for én by har ingen passagerer.
- **Skift (valgt af ejeren):** folk skifter, hvor to ruter bruger samme station (bus og tog side
  om side er én station), højst 3 ture pr. rejse. De vælger rejsen med færrest skift.
- **Flere byer, flere rejsende:** 10 % flere passagerer for hver ekstra by, der kan nås fra
  stoppet, højst 50 %.
- **Betaling:** hver tur betales for, hvor meget tættere på målet den bringer folk. En omvej
  giver ikke mere, og mange korte ture regnes ikke som én hurtig.
- Fjernes en rute, går de ventende hjem i løbet af en dag, og folk ombord står af ved næste stop.
- Stationens panel viser, hvor folk vil hen, og hvor de skifter. Køretøjets panel viser, hvor
  passagererne skal hen.
- I ældre gemte spil får ventende passagerer et rejsemål den første dag.
- Post har ikke noget rejsemål.
- Målt med computerspillere er fortjenesten på enkle buslinjer næsten uændret, og et net med
  skift tjener ikke mere pr. bus end direkte linjer. Mål og medaljer er derfor uændrede.

## 5. Transport

### 5.1 Infrastruktur

| Anlæg | Pris pr. felt (på græs) | Note |
| --- | --- | --- |
| Vej | $100 | Byernes egne veje må bruges gratis |
| Jernbane | $200 | Lige stykker, sving og skrå stykker |
| Bro (vej/bane) | $1.000 pr. vandfelt | Over floder, søer og hav, højst 10 vandfelter |
| Jernbanebro over spor og veje | $2.000 pr. brofelt | Plus spor og ramper; højst 10 brofelter |
| Tunnel (vej/bane) | $2.000 | Lige, højst 20 felter med åbningerne |
| Busstoppested / læsseplads | $800 | Opland 3 felter; på lige vej eller for enden af en vej |
| Elledning | $500 | Ens overalt; går over alt andet (afsnit 4.4) |
| Transformatorstation | $10.000 | På en elledning; nødvendig for mere end én by (afsnit 4.4) |
| Signal | $1.500 | På lige spor; styrer togene (se nedenfor) |
| Køreledninger | $300 | Over spor, også i tunneler og på broer; nødvendige for el-tog |
| Banegård | $1.500 pr. perronfelt | Opland 4 felter, 2–6 felter på lige spor; tager alle varer |
| Havn | $5.000 | I vandet ved kysten; opland 4 felter, tager alle varer (afsnit 5.4) |
| Lufthavn | $40.000 | 6 × 3 felter, fra 1935; opland 6 felter, kun passagerer og post (afsnit 5.5) |
| Værft | $5.000 | Her købes og vedligeholdes skibe; maks. 8 skibe pr. værft |
| Depot (vej/tog) | $1.000 | Her købes og vedligeholdes køretøjer; maks. 8 køretøjer pr. depot |

**Opland:** En station kan kun hente fra og levere til industrier og huse
inden for sit opland.

**Gul grænse om oplandet:** trykker man på et stop eller en station, viser en gul linje
oplandet, og de huse og industrier, det når, lyser gult. Med værktøjerne *Bus stop*,
*Freight* og *Station* ses grænsen om alle stationer af samme slags. Holdes fingeren på
kortet, ses grænsen for det nye stop, og teksten nederst nævner de byer og industrier, det
når. Slippes fingeren, bygges det; glider den væk først, bygges intet (gælder busstop og
læsseplads). Busstop viser kun byer. Ellers er grænserne skjult, så kortet er roligt.

**Skrå veje og spor:** trækkes fingeren skråt, bliver vejen eller sporet en lige,
skrå linje. Prisen pr. felt er den samme som ellers, men linjen er kortere end at
køre rundt om hjørnerne (0,71 felt pr. felt), så køretøjerne kommer hurtigere
frem. Stop, perroner, broer og overkørsler skal ligge på lige stykker. Teknisk er
en skrå linje en trappe af sving på det almindelige grid.
Linjen bliver ved med at være lige, hvor et depot eller en sidevej går fra; indkørslen
svinger ind fra begge retninger.

**Broer:** en bro er lige og går fra land til land, højst 10 vandfelter. De to
bredder skal være i samme højde eller have ét trins forskel, og broen ligger vandret
i højde med den højeste. Høje broer står på piller. Broer kan ikke krydse hinanden
eller have sving, stop og kryds. Fjernes ét felt, fjernes hele broen, og det kan man
ikke, mens der er køretøjer på den. Broer over dale er ikke med endnu.

**Dæmninger og ramper:** går en vej, et spor eller en perron hen over lave felter
mellem to højere, hæves de lave felter til samme niveau (til den laveste af de to
sider). Det gælder dale på højst 5 felter og 3 trin; større dale følges som de er.
Det koster $150 pr. trin pr. felt oven i prisen, også når det lave felt allerede har
vej, og først hæves, når der bygges op på den anden side. Et lille lavt felt på en
lang skråning ned og op igen regnes som en del af den store dal. Perroner er altid
vandrette: de hæves til deres højeste felt (eller til stationen, de forlænger), og
sporet ved siden af følger med op i trin på ét. Byens gader, huse, overkørsler,
stop, tunnelåbninger og felter med sideveje hæves ikke. Terrænet selv ændres ikke:
fjernes vejen, er jorden som før. En ny tunnel kan ikke begynde på et hævet felt.
Forskelle på ét trin tegnes som en rampe på det laveste felt, også på byernes gader,
og køretøjerne følger den. Stop, depoter og overkørsler ligger altid vandret. To
trin på én gang er for stejlt.

**Depoter** hæves op i niveau med vejen eller sporet ved siden af (højst 3 trin) til samme
pris pr. trin. Kan indkørslen vende mod flere sider, vælges den, der kræver mindst
hævning. Depoter i ældre gemte spil er hævet gratis.

**Tunneler:** vej eller spor kan gå lige igennem en bakke eller et bjerg. Man
trækker fra bakkens fod mod den anden side, og tunnelen kommer selv ud, hvor
jorden igen er i samme højde. Prisen er $2.000 pr. felt med begge åbninger, og en
tunnel er højst 20 felter lang. Alt ovenpå bliver stående: skov, marker, huse, veje
og spor. Tunneler kan ikke gå under vand eller krydse hinanden. Ved en åbning kan
der kun bygges lige ud, og stop, perroner og depoter kan ikke ligge i den.
Køretøjer er skjult i tunnelen, kører på fladt spor og går stadig i stykker (skiltet
ses på bakken ovenover). En tunnel fjernes helt ved at fjerne den ene åbning.

**To slags vejstop:** busstoppesteder tager passagerer og post (busser og
postvogne); læssepladser tager gods (lastbiler). Gods har ingen bestemt
destination: det betales ved ethvert stop, hvor varen modtages. Industrier og
byer lægger kun gods ved stop, som et køretøj med den vare har i sin rute.

**Fælles stationer:** stop og perroner, der ligger side om side, er én station,
uanset om det er busstop, læssepladser eller perroner. Stationen har ét navn og ét
fælles lager, og oplandet er alt, hvad delene når hver for sig (3 felter fra stop,
4 fra perroner). Busser og tog deler altså de ventende passagerer. Hvert køretøj
bruger kun de dele, der passer til det, og kører til det nærmeste med plads. En
station kan højst blive på 12 felter. Fyldes hullet mellem to stationer, bliver de
til én, og ruterne følger med. Stationer fra ældre gemte spil lægges sammen med
knappen "Join into one station" i stationens panel. Det er gratis og kan fortrydes.

**Spor og huse:** spor river aldrig huse ned. Et spor kan krydse byens gader,
men ikke køre gennem husene.

**Overkørsler:** spor må køre lige hen over en vej, også over byernes gader,
gadeender, sving og kryds, så længe sporet krydser vejen og ikke kører langs den.
Huse er stadig i vejen, og spor kan ikke krydse en vejbro eller et vejstop. En vej
bygget hen over et spor skal krydse lige i ret vinkel. Vejkøretøjer venter, når et tog er inden for 3 felter; et tog venter, hvis et
vejkøretøj holder på overkørslen.

**Banegårde:** en perron bygges ved at trække 2–6 felter i en lige linje, enten
på bar jord (sporet lægges automatisk) eller langs et lige spor, også på
sporets sidste felter. Trækker man videre ud på bar jord, lægges sporet
automatisk med, og man betaler for både spor og perron. En ny perron
lige ved siden af (eller i forlængelse af) en banegård bliver en del af den, så
en banegård med to parallelle perroner også fungerer som vigespor. En ny banegård
kræver mindst 2 felter, men en eksisterende kan udvides med ét felt ad gangen:
i forlængelse af perronen (sporet lægges med) eller ved siden af på et felt, der
allerede har spor. Man trækker videre fra perronen eller trykker *Add platform
tiles* i banegårdens panel, som viser de mulige felter. En perron må højst være
6 felter lang. Spor kan bygges videre
ud fra enden af en perron.

**Vigespor:** værktøjet *Passing track* lægger et spor parallelt med et lige spor, når
man trækker langs det, med et skifte i hver ende. Det ligger på den side, fingeren
glider ud til, ellers på den billigste side. Det koster det samme som almindeligt
spor. Man kan også selv lægge det med sporværktøjet: alle steder, hvor to spor
forbinder de samme to skifter, virker som vigespor, når hele toget kan stå mellem
skifterne. Mindst 4 felter. Et ventende tog holder før svinget ind mod hovedsporet; er der
ikke plads til det, følger lokomotivet svinget.

**Signaler:** ved hver ende af begge spor i et vigespor står der automatisk og gratis et
signal. Rødt og vandret arm betyder, at toget skal vente, eller at et andet tog har skiftet;
grønt og løftet arm, at der er fri bane. Signalerne viser kun, hvad togene gør, og styrer
dem ikke.

**Egne signaler:** værktøjet *Signal* sætter et lyssignal på et lige spor for $1.500 (plus
vedligehold), ved kryds eller ude på strækningen. Første tryk gælder tog, der kører mod det
nærmeste skifte eller kryds; næste tryk vender signalet, tredje gør det gyldigt begge veje
(gratis). Gule pile viser retningen, mens værktøjet er valgt. Et signal kan ikke stå ved
perroner, skifter, sving, skrå spor, overkørsler, broer og tunnelåbninger. *Remove* med ét
tryk fjerner kun signalet; sporet bliver. Der kan ikke bygges skifte, vej eller perron på
feltet, før signalet er væk.
- Et tog tager kun sporet frem til næste signal, hvor hele toget kan stå uden at spærre
  skifter, kryds, overkørsler eller perroner. Dér venter det (rødt), til vejen til næste
  ventested er fri (grønt). Så kan flere tog følge efter hinanden, og et kryds er kun
  spærret, mens et tog kører over det.
- Tog fra den anden side må gerne køre forbi. Har et spor kun signaler for den anden
  retning, bruger tog det kun, hvis de sparer over 40 felter. Sådan laves et dobbeltspor.
- Et tog kører kun frem til et signal, hvis alle tog stadig kan komme videre. To tog, der
  mødes på ét spor, skal stadig bruge et vigespor.

**Køreledninger:** værktøjet *Rail wires* (under ⚡) hænger ledninger over spor. Et tryk på et
spor tager alt, der er forbundet med det; trækker man, gælder det kun de felter. Prisen ses,
mens fingeren holdes nede. Felter med ledninger koster ikke igen, og depoter har altid strøm.
Ledninger følger med op på en ny bro og forsvinder med sporet. Nyt spor skal have sine egne.
El-lokomotiver kører kun under ledninger; mangler der et stykke, venter toget, og panelet siger
hvorfor. Damp- og dieseltog kan bruge samme spor. El-tog i ældre gemte spil får ledningerne gratis.

**Krydsende spor:** to spor kan krydse hinanden, også skråt, og tegnes som et kryds. Tog
kører lige over. De kan også dreje fra det ene spor til det andet dér; kurven tegnes kun,
når et tog har den på sin rute. Spillet husker, hvordan linjerne er
trukket, så også korte, skrå linjer over hinanden bliver til kryds og ikke skifter, for
eksempel når to spor bytter plads. Slutter en linje på et andet spor, kobles de sammen med
et skifte. Spor fra ældre gemte spil bedømmes stadig på formen.

**Jernbanebroer over spor og veje:** værktøjet *Bridge* bygger en bro, når man trækker lige
hen over spor eller veje. Broen ligger 3 trin højere end det, den går over, så tog og
vejkøretøjer kører under den uden at vente, og sporene er ikke forbundet.
- Ramperne laves automatisk: to hævede felter på hver side på fladt land. Trækkes der
  længere, lægges der spor hele vejen, og spor i samme linje kobles på.
- Prisen er $2.000 pr. brofelt plus almindeligt spor og $150 pr. trin for ramperne. Over ét
  spor på græs er det $3.700.
- Broen er lige, højst 10 felter og kun over land. Den kan gå over flere spor og veje på én
  gang, også byernes gader. Ligger der et spor eller en vej, hvor rampen skulle være, bliver
  broen længere.
- Det, der er under broen, skal krydse lige. Perroner, stop, signaler, depoter, huse, skifter,
  skrå spor og andre broer kan ikke ligge under den, og der kan ikke bygges skifte på toppen
  af rampen.
- Trækkes *Bridge* hen over et gammelt kryds eller en overkørsel, løftes sporet i
  trækkets retning op på broen (ikke mens et tog bruger det).
- *Remove* på broen eller toppen af rampen fjerner bro og ramper; det nedenunder bliver.
- Tog kører 30 % langsommere op ad rampen, som på andre bakker.

**Skrå spor side om side:** to skrå spor kan ligge klods op ad hinanden. De deler hvert
andet felt, men er to adskilte spor: tog kan køre på begge samtidig og kan ikke skifte
mellem dem dér. Hvert spor koster fuld pris. Slutter man et spor på et felt i det andet,
bliver de koblet sammen. Et spor på tværs af dem begge krydser som normalt. Fjernes et
delt felt, fjernes begge spor på feltet. Sammensmeltede skrå spor i ældre gemte spil
skilles ad gratis.

### 5.2 Køretøjer (fiktive navne)

| Køretøj | Type | Fra år | Kapacitet | Fart | Pris | Drift/år |
| --- | --- | --- | --- | --- | --- | --- |
| Rambler Bus | Vej | 1930 | 30 passagerer | 56 km/t | $12.000 | $1.200 |
| Courier Van | Vej | 1930 | 20 sække post | 64 km/t | $10.000 | $1.000 |
| Hauler Truck | Vej | 1930 | 20 t (vælg vare) | 48 km/t | $15.000 | $1.500 |
| Metro Coach | Vej | 1965 | 45 passagerer | 90 km/t | $25.000 | $2.000 |
| Kestrel (damp) | Lokomotiv | 1930 | – | 80 km/t | $50.000 | $5.000 |
| Heron (el) | Lokomotiv | 1940 | – | 110 km/t | $80.000 | $3.000 |
| Falcon (diesel) | Lokomotiv | 1955 | – | 120 km/t | $90.000 | $7.000 |
| Swift (el) | Lokomotiv | 1975 | – | 160 km/t | $140.000 | $5.000 |
| Personvogn | Vogn | 1930 | 40 passagerer | – | $6.000 | $400 |
| Postvogn | Vogn | 1930 | 30 sække | – | $6.000 | $400 |
| Åben godsvogn | Vogn | 1930 | 30 t kul/korn/træ/malm/stål | – | $5.000 | $300 |
| Lukket godsvogn | Vogn | 1930 | 25 t fødevarer/planker | – | $7.000 | $400 |
| Tankvogn | Vogn | 1930 | 25 t råolie/brændstof | – | $7.000 | $400 |
| Biltransportvogn | Vogn | 1930 | 25 t biler | – | $7.000 | $400 |
| Seagull Ferry | Skib | 1930 | 100 passagerer | 50 km/t | $40.000 | $4.000 |
| Mariner Freighter | Skib | 1930 | 150 t gods eller post (vælg vare) | 36 km/t | $50.000 | $5.000 |
| Pelican Tanker | Skib | 1930 | 150 t råolie/brændstof | 36 km/t | $55.000 | $5.000 |
| Lapwing | Fly | 1935 | 12 passagerer og 4 sække post | 180 km/t | $55.000 | $16.000 |
| Cormorant | Fly | 1948 | 36 passagerer og 8 sække post | 280 km/t | $130.000 | $72.000 |
| Kittiwake Jet | Fly | 1958 | 80 passagerer og 16 sække post | 420 km/t | $400.000 | $220.000 |

Heron og Swift kræver køreledninger (afsnit 5.1). Heron er billig i drift og hurtigere end
Kestrel; Falcon er lidt hurtigere, dyrere i drift og klarer sig uden ledninger.
Inden fristen i 1960 kommer Heron (1940, valgt af ejeren) og Falcon (1955). Metro
Coach og Swift kommer, hvis man spiller videre. Der kommer en nyhed, når et nyt
køretøj kan købes, og man vælger lokomotiv, når der er flere at vælge imellem.

**Tog (milepæl 4):** et tog er ét lokomotiv plus 1–11 vogne, som alle kører med
samme vare (undtagen postvogne i passagertog, se nedenfor). Toget fylder 1 felt pr. 2 vogne (lokomotivet medregnet) og skal
kunne holde ved den længste perron på hver station i ruten. De andre lokomotiver
låses op med årstallet (se ovenfor). Tog kører 30 % langsommere op ad bakke.

**Postvogne i passagertog (ønsket af ejeren):** et passagertog kan have 1–4 postvogne ud over
mindst én passagervogn, højst 11 vogne i alt. Kun passagerer og post kan blandes (valgt af
ejeren). Antallet vælges ved købet og kan ændres med *Change wagons*. Toget henter og
afleverer begge dele på de samme stationer og får betaling for hver. "Vent på fuld last"
gælder kun passagererne. Postvognene kører lige bag lokomotivet.

**Andre vogne:** i togets panel vælges både antal vogne og hvad de skal køre med.
Toget kører selv til sit depot (som ved service), får vognene skiftet og
fortsætter sin rute. Nye vogne betales fuldt; de gamle sælges for 75 %. Passer den
nye vare til de samme vogne, er skiftet gratis. Toget skal stadig passe til
perronerne på ruten. Lasten ombord forsvinder, når varen skiftes, og spilleren
advares før valget, hvis ruten ikke både leverer og køber den nye vare.

**Kopiér:** knappen *Copy* i køretøjets panel køber flere af samme slags med samme vare,
vogne og rute, til fuld pris. De forlader depotet med 3 dages mellemrum. Er depotet fuldt
(8 køretøjer), bruges andre depoter, som køretøjet kan nå.

**Udskift:** knappen *Replace* bestiller en nyere model eller en ny af samme slags, til ét
køretøj eller alle af samme slags med samme vare. Køretøjet kører selv til depotet, bliver
skiftet og fortsætter ruten; et togs vogne bliver. Prisen er det nye minus 25 % af det
gamles pris (valgt af ejeren; sælger man selv, får man 75 %) og betales ved skiftet. Er
der ikke penge nok, kommer der en nyhed, og alt bliver som før. Venter køretøjet på fuld
last, kører det til depotet alligevel, også ved almindelig service sendt af spilleren.

Køretøjer har en levetid på 25 år. Derefter går de oftere i stykker (afsnit 12).

### 5.3 Ruter og ordrer
- Spilleren giver et køretøj en rute ved at trykke på stationerne i rækkefølge.
- Tryk på et køretøj for at se status, pålidelighed, fortjeneste og ruten tegnet på
  kortet. Ruten kan redigeres: stop kan tilføjes, fjernes og sættes til fuld last.
- Hver ordre kan sættes til **"Vent på fuld last"**.
- **Fælles rute:** køretøjer med samme vare og præcis samme ordrer hører sammen. Panelet
  viser hvor mange, og *On this route* viser dem alle med samlet fortjeneste. Rettes ruten
  for et af dem, spørger spillet hver gang, om det gælder alle eller kun det ene.
- **Rutehjælp:** panelet siger med det samme, hvis ingen stop på ruten har eller køber varen.
  Taber køretøjet penge efter mindst 90 dage, får man op til tre grunde: venter på fuld last
  eller frit spor, kører halvtomt, kommer for sent, for korte ture, mange nedbrud eller
  tomme ture. Grænserne ligger i `src/data/advice.json`. Tabsgivende køretøjer har en rød
  prik i køretøjslisten.
- Køretøjer finder vej med A* på vej- og sporgrafen.
- **Tog i MVP:** et tog reserverer hele vejen til næste ledige perron, før det
  kører. Er sporet optaget, kører toget frem til det fjerneste ledige vigespor og
  venter dér, til det modkørende tog er forbi; ellers venter det, hvor det er. Tog i
  samme retning fylder aldrig alle spor i et vigespor. Før et tog kører, ser spillet
  frem, om de andre tog på strækningen stadig kan komme videre. Låser de alligevel
  hinanden, bakker et af dem efter 20 dage, hvis det kan løse knuden. Helt overfyldte
  strækninger kan stadig gå i stå. Tog kan også mødes på en banegård med to perroner. Sidder et tog fast i 30
  dage, kommer der en nyhed. Ved endestationer vender toget. Spillerens
  egne signaler deler sporet op, så tog kun reserverer frem til næste signal (afsnit 5.1).
- Vejkøretøjer holder kø bag hinanden i deres vognbane og kører ikke gennem hinanden.
  Højst 2 køretøjer læsser på et stopfelt ad gangen.
- **Overhaling (valgt af ejeren):** en bus eller lastbil kører selv uden om et langsommere
  eller defekt køretøj, også flere på stribe, når den kan nå tilbage i sin egen vognbane
  inden for 14 felter. Stykket skal være lige eller skråt og uden sving, kryds, stop,
  overkørsler, broer og tunneler, og ingen modkørende må kunne nå frem imens. Lige hurtige
  køretøjer overhaler ikke hinanden. Modkørende, der kommer til senere, venter før
  stykket. Et køretøj går ikke i stykker midt i en overhaling. Tal ligger i
  `src/data/overtaking.json`. Målt med computerspillere ændrer det næsten ikke
  sværhedsgraden: busspillerens fortjeneste ændrer sig mellem -1 % og +3 %.
- Køretøjer kan sælges for 75 % af købsprisen.

### 5.4 Skibe og havne
Tal ligger i `src/data/ships.json`, `costs.json` og `vehicles.json`.
- **Farvand:** skibe sejler på hav og søer, ikke på floder. Kortene er ikke ændret (valgt af
  ejeren), så skibe er mest nyttige på økort; på andre kort er vandet delt i mindre søer og bugter.
- **Havn:** bygges i vandet lige ved land (højst 2 trin højere) med frit vand foran. Et tryk på
  land tager vandet ved siden af. En havn må ikke lukke en passage. Rører den et busstop eller
  en banegård, bliver de én station, så passagerer kan skifte mellem skib, bus og tog.
- **Plads:** ét skib ad gangen pr. havn; andre venter udenfor. Flere havne side om side er én
  station med flere pladser, og skibene fordeler sig.
- **Ruter, service, nedbrud, kopiering og udskiftning** virker som for vejkøretøjer. Skibe finder
  selv vej, holder lidt afstand til kysten og sejler forbi hinanden. Vejret sinker dem ikke.
- **Klapbroer (valgt af ejeren):** en bro over hav eller sø åbner i ét felt nær midten, hvor der er
  frit vand på begge sider. Når et skib nærmer sig, stopper trafikken, feltet tømmes, og broen
  åbner. Broer side om side åbner sammen. Den er åben højst 5 dage og nede mindst 2 dage, så
  ingen vej bliver spærret for altid. Gælder alle broer, også gamle, uden ekstra pris. Er der ikke
  frit vand på begge sider, spærrer broen for skibe.
- **Olieplatforme (valgt af ejeren):** fra 1940 kan der åbne platforme på åbent vand mindst 3
  felter fra land: højst 1/2/4 på small/medium/large. Der er altid et raffinaderi, som en havn ved
  samme vand kan nå; ellers åbner der først et. Platformen har sin egen anløbsplads. Kun skibe
  kan hente olien, så platforme indgår ikke i tilskud og kontrakter.
- **Målt på 20 kort:** en færge på en god rute tjener sig hjem på 2–4 år, og et fragtskib på 2–8 år.
  Afstanden betales i lige linje, så en lang omvej rundt om land giver ikke mere.

### 5.5 Lufthavne og fly
Ønsket af ejeren. Tal ligger i `src/data/planes.json` og `vehicles.json`.
- **Lufthavn:** én størrelse (valgt af ejeren) på 6 × 3 felter med landingsbane, fire standpladser,
  terminal og hangar. Spillet vender den selv, så terminalen peger mod nærmeste by, hvis der er
  plads. Jorden skal være fri; lave felter hæves til samme niveau for $150 pr. trin, højst 3 trin.
- **Opland:** 6 felter fra terminalen, kun byer. Terminalen bliver én station med busstop og
  banegårde klods op ad, så passagerer kan skifte.
- **Hangar:** her købes og vedligeholdes op til 8 fly. Service, kopiering, udskiftning og salg
  virker som for andre køretøjer.
- **Flytyper:** kommer i 1935, 1948 og 1958 (valgt af ejeren). De tager passagerer og har et lille postrum.
- **Flyvning:** lige linje over bjerge og vand. Banen tager ét fly ad gangen. Fly i luften går før
  dem, der vil starte, og kredser, til der er en fri bane og standplads.
- **Vejr:** i tordenvejr og sne venter hver start 1,5 dage.
- **Fejl:** et fly går aldrig i stykker i luften og styrter ikke ned. Fejlen repareres i 2–4 dage før næste start.
- **Rutens ændring:** forsvinder en lufthavn, mens et fly er på vej, flyver det videre til næste stop
  eller hjem. En lufthavn kan ikke fjernes, mens den har fly, eller et fly står der.
- **Målt på 12 kort** mellem to store byer: Lapwing tjener ca. $15.000 om året og Cormorant ca. $30.000–70.000 på
  mellemstore kort, så de tjener sig typisk hjem på 2–5 år. Én jet mellem to store byer tjener over
  $100.000; tre jetfly på samme rute mangler passagerer. På små kort giver Cormorant og jetfly ofte underskud.
- Rivaler har ikke fly.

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
- Varen må komme hvorfra som helst, men passagerer og post skal komme fra en anden by. Kun det,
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
  skifter mellem vejværktøjer (vej, busstop, læsseplads, depot),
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
giv den en rute → se den køre → vej og læssepladser ved mine og kraftværk →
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
  dampstød fra damptog, horn fra andre tog og skibe, en bus eller lastbil i ny og næ, klokke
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

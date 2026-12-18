# Idébank – Tibber Grid Rewards för Homey

Samlade idéer på förbättringar. Fyll på under "Nya idéer"; de sorteras in under rätt rubrik vid nästa städning.

Idéerna har numrerats om sex gånger, senast 2026-12-06. `#12` är ett nuvarande nummer; `l#`, `k#`, `j#`, `i#`, `h#` och `g#` är nummer från äldre serier (`k#` gällde 2026-12-02 till 2026-12-05, `l#` från 2026-12-05 till 2026-12-06; numren under [Klart](#klart) är `k#` till och med 2026-12-05 och `l#` därefter; se [Gamla nummer](#gamla-nummer)). Numren ligger fast till nästa omnumrering, och ett nytt nummer tas ur *Nästa lediga nummer* under *Nya idéer*.

**Värde:** ★ = trevligt, ★★ = bra, ★★★ = stor skillnad
**Insats:** S = timmar, M = en kväll eller två, L = större arbete

---

## Prioriterat

Rekommenderad ordning bland de öppna idéerna: först sådant som ger fel eller har ett datum, sedan det som behövs före nästa släpp, sedan nya funktioner. **Det mesta som är byggt sedan 2026-11-29 är oprovat på Homey.** Vad som ska kontrolleras står sist under [Klart](#klart); kontrollera helst över månadsskiftet 1 januari 2027.

**Först: prova och släpp**

1. **Prova bygget 2026-12-15 på Homey och släpp 0.7.0** (★★★, S): kör `homey app install`, gå igenom *Efter bygget 2026-12-15* under [Klart](#klart) och släpp sedan enligt [SLAPP.md](SLAPP.md). Läs översättningarna av butiktexten (no, da, de, nl, sv) före släppet. Sex grupper om 35 punkter är byggda utan att ha körts på Homey.

**Sist**

2. **#15 Automatisk paus**, steg 2 (★★★, L): störst nytta men störst risk. Bara efter uttryckligt godkännande och med villkoren i minnesanteckningen. Kräver bland annat att nettot är provat på Homey över en månad.

Skärmbilderna till README (k#15) och testgruppen på Homey Community (k#16) togs bort ur listan på begäran 2026-12-05.

---

## Kategorier

Öppna idéer, sorterade efter kategori. Nya idéer läggs först under *Nya idéer* och sorteras hit vid nästa städning.

### Siffror och statistik

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

### Historiksidan

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

### Flow-kort och notiser

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

### Bilen

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

### Batteriet

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 15 | **Automatisk paus när det inte lönar sig** | ★★★ | L | Använd brytpunkten (vad en kWh från batteriet måste ge för att löna sig, `breakEven` i `lib/profit.js`) till att lägga batteriet i grundläge (`BASIC`) när den ligger över vad ersättningen brukar vara, och tillbaka till `SMART_EARNINGS` när det lönar sig igen. Tibber bestämmer ersättningen, så vänta tills nettot är provat på Homey över en månad. Kräver ett tydligt val för användaren, en spärr mot att växla för ofta och ett larm vid varje byte. Störst nytta men också störst risk. | **Steg 1 (bara observera) är byggt 2026-12-06**; steg 2, det automatiska bytet, kräver ditt uttryckliga godkännande (se minnesanteckningen om stegen).

### Widgets och visning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

### Data och integrationer

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

### Stabilitet och felsökning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

### Kom igång och publicering

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

---

## Nya idéer

<!-- Mall: | nr | **Namn** | ★★ | S | Kort beskrivning, varför och hur. | Nästa lediga nummer: 37. -->

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

---

## Parkerat

| # | Idé | Varför parkerad |
|---|---|---|
| 25 | **Undvik att spara lösenordet** | Utrett 2026-11-17 med `tools/inspect-login.js`. Inloggningen ger en `refreshToken`, men förnyelse mot `thewall.tibber.com/connect/token` ger `invalid_client`: den kräver Tibber-appens klienthemlighet, som bara finns på Tibbers server. Någon dokumenterad förnyelse via `app.tibber.com` finns inte. Tas upp igen om en sådan dyker upp (t.ex. i Home Assistant-integrationen). |
| 26 | **Färre dubbla hämtningar** | Utrett 2026-12-05: det var ingen dubbelhämtning. Raderna `[REC]` (nätbelöningen) och `[REC-VEHICLE]` (bilen) loggar uppdateringar som Tibber skickar själv över en prenumeration (`GridRewardSubscription`, `onVehicleState`), inte anrop från appen. Tibber skickade samma värden tre gånger på fem sekunder. Appens egna läsningar (batteriet, bilens plan) har redan en minsta paus (`POLL_SOON_MIN_GAP_MS`, `CAR_PLAN_MIN_GAP_MS`). Det enda som kunde sparas är att hoppa över en uppdatering som är lika med den förra, men `_onStatus` räknar tid och sparar läget, så vinsten är liten mot risken. Tas upp igen om loggen visar att uppdateringarna kommer i tusental. |

---

## Klart

En rad per bygge. Hela texten, med val, risker och vad som inte är kontrollerat, står i [IDEBANK-KLART.md](IDEBANK-KLART.md) (oförändrad, samma datum och nummer). Användarnas version av ändringarna står i [CHANGELOG.md](../CHANGELOG.md). **Inget byggt 2026-11-29 eller senare är provat på Homey än**; det mesta är provat bara med påhittade värden.

**2026-11-17 till 2026-11-28**
- Rätt siffror efter avräkningen, bil och batteri som egna enheter, statistik, historik och flödeskort, widgetar, översättningar till sex språk (g#16), färre skrivningar (2026-11-17).
- Larm när smart styrning stängs av (g#3), batteriet hämtas snabbare (g#27), batteriets plankurva (g#15), 7-dagarswidget (g#8), historik per hem (g#20), CSV-export (g#10), en WebSocket per konto (g#22), rekord, andel av månadens intjäning (g#67) och tillgänglighet i procent (g#30, g#68) (g#31, g#66, g#69, g#71, g#73) (2026-11-20).
- Inkopplingspåminnelse (g#74), koll mot laddboxen (g#72), batteriets timmar och kWh (g#29, g#48), ersättning igår (g#24), uppskattning under session (g#44), orsaker per månad (g#17), Tibbers avräkning per session (g#56), tid för senaste uppdateringen (g#57), widgetar via händelser (2026-11-21).
- Bilens eget läge och åtgärdskortet för laddnivå (g#85) (2026-11-23).
- Spotpris med personlig token och lönsamhet per session (g#87), rätt netto över midnatt (g#88) (2026-11-24 och 2026-11-25).
- Vilken laddbox som har valt bilen, och säkrare med flera bilar (version 0.4.0, 2026-11-28).

**2026-11-29**
- Kartläggning av API:t (h#43), besparingen uppdelad (h#35).
- Ur prioriteringslistan: gårdagens batteribesparing (h#66), kontroll av kWh (h#36), senaste fel och stängningskod (h#48), kopiera diagnostik (h#47), bilens laddstatus (h#29), månadsöversikt (h#7), notistext (h#11), prognos (h#1), månadsmål (h#4).

**2026-11-30**
- Bilens inkopplingstid (i#22), missad ersättning (i#1), batteriets driftläge.

**2026-12-01**
- Fel: "idag" kunde visa hela förra månaden (i#4), missad nollställning (i#60), session över nollställningen (i#61), "idag" efter ett uppehåll (i#62), misslyckad skrivning (i#63), dag utan data sparad som 0 kr (i#64), väntande session efter avbrott (i#65). Valt: bilens "idag" räknas som hemmets.
- Bilens laddplan som widget (del av i#27), okända koder (i#46), exempelflöden (del av j#21), batteriets aktivitet (i#30, i#31), inkopplad sedan (i#24), jämförelse med förra månaden (i#2).

**2026-12-02**
- Första listan: kontrollerat i#67, tester för nätverksstrul (i#52), vanliga frågor (i#55), inspelning från inställningssidan (i#48), säkerhetskopia (i#42), lönsamhet i Flow (i#21), spotpris i Flow (i#20), tyst period (i#15).
- Andra listan: öresavrundning (i#66), minnesbevakning (i#51), kom igång-koll i parningen (i#54), anslutning per dag (i#49), larm vid instabil anslutning (i#43), tidslinjen (i#11).
- Tredje listan: flera trösklar för tyst period (i#69), laddboxens effekt (i#26), nollställ räknare (i#50), slumpad väntetid (i#45), spotpris i batteriplanen (i#34), nytta idag (i#3), batteriets plan i Flow (i#29), återställning i delar (i#68).
- Fjärde listan: årssammanfattning (i#14), veckosammanfattning (i#12), session pågått X minuter (i#19), uppdatera nu (i#10), bilens laddplan (i#27), bästa tiderna (i#5), kalendervy (i#6).
- Femte listan: valfri period (j#1), milstolpar (j#3), semesterläge (j#6), uppdateringsintervall (j#10), kompakt widget (j#12), alla hem i en widget (j#13), diagram som bildtoken (j#5), elpriset som sammanhang (j#14).
- Åttonde listan: kontroll av slutdatum (j#38), semesterläge på enheten (j#39), jämför med perioden före (j#40), diagram för perioden (j#41).
- Nionde listan: kontroll av tidszon (j#19), batteriets brytpunkt (j#11), kontrollsida (#4).

**2026-12-05**
- Tolfte listan (#22): vinst och slitage tydligare. Block överst på Sessioner-fliken med ersättning, prisskillnad, slitage, effektavgift och netto (månad, alla, per månad med stapel), slitagets andel, andel sessioner med plus, bästa och sämsta; nettot märkt "ca" och delarna bakom en fäll per session; omräkningen visar netto utan slitage, snitt per kWh mot det som behövs, varning vid slitage 0 eller över 5 och en slitagekalkylator. Varje session sparar slitage och effektavgift för sig. Inte provat på Homey.
- Nätavgift per köpt kWh och nätnytta per såld kWh (på hemmet) och batteriförlust i procent (på batteriet), efter frågan om extra tariff; se [Klart](IDEBANK-KLART.md). Inte provat på Homey.
- Elfte listan: kort när månadens ersättning har ökat med minst X (#9, en summa per belopp), Period-fliken räknar hela månader ur månadsarkivet (#21), *Räkna om nettot* med annat slitage och annan effektavgift (#8; varje session sparar delarna av sin kostnad, bara nya sessioner kan räknas om). Inte provat på Homey.
- Verktyg som kontrollerar Tibbers fält (#1): tidszonen stämmer; elkostnaden är utan nätavgift.
- Tionde listan: kort när nettot är klart (#11), energi sedd i två hämtningar (#12), effektavgift (#10), session delas vid midnatt (#13), gemensam minuttick (#18), demoläge med användarnamnet `demo` (#14). Inte provat på Homey.
- Resten av nionde listan: tidszonsvärde (#2), kort för brytpunkten (#3), månadsarkiv för längre historik (#5, #19), jämför två perioder (#6), brytpunktskurva (#7). Inte provat på Homey.
- Fel: batteriets *Laddat*, *Urladdat* och netto per session var 0 eller saknades (h#36). Rättat och provat med ett riktigt svar. Kvar: *Sparat inkl. Grid Rewards* är `–` för dagen.

**2026-12-05, senare**
- Förklara en svag session (l#3): sessioner med netto på noll eller under, eller under en fjärdedel av ersättningen, får en rad "Varför den blev svag" i sessionslistan. Orsaken kommer från de delar av kostnaden som sessionen sparat (prisskillnad, slitage, effektavgift, förlust; en andra del nämns om den tar en tredjedel eller mer) och "kort session" under tio minuter. Om smart styrning var på sparas inte per session, så det är ingen orsak. Sessioner från före delarna får "orsaken kan inte visas".
- Med och utan Grid Rewards (l#4): ett block i översikten. Utanför programmet är både ersättning och extra kostnad 0, så nettot är det deltagandet gav. Blocket visar om deltagandet gav mer eller kostade mer, hur många gånger ersättningen täckte kostnaden och hur många månader som slutade under noll. **Begränsning:** vad batteriet eller bilen hade tjänat på egen hand (till exempel på spotpris) är inte känt och ingår inte; det är mindre än idén först sa. Inte provat på Homey.

**2026-12-06**
- Automatisk paus steg 1 (bara observera), bilens energi från laddboxens mätare, årsunderlag med netto, högsta slitage som ger plus, kort för svaga sessioner, orsak när nettot saknas, kostnadens delar i CSV, brytpunkt med batteriets verkliga effekt, varning när Tibber ändrar API:t, 26 nya frågor, riktiga testsvar, batteriets verkliga förlust, förslag på bilens laddeffekt, diagram över pausobservationen, bilens energi i sessionen (l#6–l#21 och #12–#21).
- Fel: tabellen *Batteriets dagar* var bredare än sidan; den ligger nu i en rullruta.

**Läst från Homey 2026-12-06** (värden och Insights, inget ändrat):
- Batteriets kWh över midnatt stämmer: *Laddat idag* och *Urladdat idag* nollställdes vid midnatt (32,97 och 19,51 kWh den 5 december, sedan 3,3 och 0,3 första timmen). Dagarna före 5 december står kvar med 0,0, som väntat.
- En session över midnatt: den började kl. 23:55, pågick över midnatt, behöll hela sin ersättning och räknades på den nya dagen; *Sessioner idag* gick från 14 till 0 och sedan till 1.
- Tidszonskontrollen visar *Stämmer med Tibber* på hemmet.
- Summan stämmer: hemmets netto den här månaden (2,39 kr) är batteriets (20,43) plus bilens (−18,04).
- *Batteribesparing idag inkl. Grid Rewards* är fortfarande tom för dagen (känd lucka; veckan och månaden har värden).

**2026-12-15** (tre grupper, inte provade på Homey)
- Bil och batteri visar när hemmet inte läses av (#33; en varning, enheterna förblir tillgängliga), årssammanfattningen väntar på nettot (#32) och inspelningen skriver bara nya rader i en fil (#29).
- Släpplista, `Docs/SLAPP.md` (#24), och omskriven butiktext på sex språk (#23).
- Månaden mot Tibber (#1), netto i dags- och veckokortet (#9, #8), larm när mätarflödet tystnar (#14) och filter på orsak i sessionslistan (#5).

**2026-12-18** (fyra idéer, inte provade på Homey)
- Mätarlarmet kräver att bilen laddar (#36), dag- och veckonettot väntar inte men utelämnas när det skulle bli för lågt (#34), månadsjämförelsen strax efter midnatt (#35) och månadsmål för nettot (#10). Se [IDEBANK-KLART.md](IDEBANK-KLART.md).

**2026-12-18, andra gruppen** (fem idéer, inte provade på Homey)
- Felstatistik per dag (#22), batteriets lagrade värde (#18), prognos för månadens netto som spann (#3), nettovy i den kompakta widgeten (#19) och nätavgift med dag- och nattpris (#2). Se [IDEBANK-KLART.md](IDEBANK-KLART.md).

**2026-12-18, tredje gruppen** (nio idéer, inte provade på Homey)
- Tidslinje för en session (#4), misstänkta sessioner (#6), anteckning på en session (#7), villkorskortet *senaste sessionen var svag* (#11), CSV för månaderna (#20), glesare omladdning av widgetarna (#27), mindre batteridiagram i widgeten (#28), färre skrivningar av sessionsläget (#30) och färre avläsningar av batteriets driftläge (#31). Se [IDEBANK-KLART.md](IDEBANK-KLART.md).

**Att titta närmare på** (sett i värdena, inte fel som är bevisade):
- Bilens netto den här månaden är −18,04 kr på 18,23 kr ersättning: kostnaden är dubbelt så stor som ersättningen. Bilens energi är minuter × laddeffekt (`car_kw`, standard 11 kW). Jämför med laddboxens verkliga effekt (Zappi) innan du tror på siffran.
- Batteriet har 237 kr i ersättning men bara 20 kr netto den här månaden. Titta i *Räkna om* på nettot utan slitage och på slitagets andel.
- Brytpunkten (1,3 kr/kWh) räknar med 5 kW, men batteriets egen plan visar 1,9 kW för nästa urladdning. Se l#15.
- Hemmets ersättning den här månaden är 256,35 kr, bilens och batteriets summerar till 255,34 kr. Skillnaden på ungefär 1 kr är inte förklarad.
- Hemmet och batteriet står som *delivering* medan batteriets aktivitet är *Vilar – redo för Grid Rewards*. Det kan vara fördröjning (batteriet hämtas var 5:e minut) men titta om det upprepas.

**Kvar att kontrollera själv på Homey** (kräver utrustning eller att du ser sidan): demohemmet, flödeskortet som ändrar batteriets driftläge, laddboxens bilval med två riktiga bilar, kontrollen i parningen, diagrambilderna i flöden, storleken på en återställning, och hur Sessioner-fliken, *Batteriets dagar* och Frågor-fliken ser ut i webbläsaren. Netto per session över midnatt (att delen före och efter midnatt får var sin dags priser) syns bara på Sessioner-fliken.

**Efter bygget 2026-12-18** (inte provat på Homey; tre grupper om 18 punkter):

- Sessionslistan: spara en anteckning på en session, sök på ett ord i den, och kontrollera att den följer med i CSV:n (sist) och i en säkerhetskopia som återställs.
- Misstänkta sessioner: titta på riktiga sessioner och se om några får en orange rad som inte stämmer. Sessioner vid överskott och där batteriet laddade ska inte flaggas.
- Tidslinjen: efter en ny batterisession (inte äldre) ska diagrammet under *Netto* visa pris och energi per kvart.
- Villkorskortet *Senaste sessionen var svag eller negativ* i ett flöde: ger fel innan någon session har ett netto, annars rätt svar.
- Export av *Månadssummor* öppnas i kalkylbladet med rätt kolumner.
- Widgetarna uppdateras fortfarande direkt vid en ändring nu när omladdningen är var 15:e minut. Om en widget står still: sätt `INTERVAL_MS` tillbaka till 5 minuter i de fem widgetarna.
- Byt batteriets driftläge i Tibbers app och se efter hur lång tid det tar tills appen visar det (upp till tre avläsningar).
- Starta om appen mitt i en session och se att sessionen och månadssiffran är kvar.
- Mätarlarmet, dag- och veckonettot, månadsmålet, felstatistiken, lagrat värde, nettoprognosen, nettovyn i widgeten och nattavgiften: se texterna under Klart 2026-12-18.

**Efter bygget 2026-12-15** (inte provat på Homey):

- Logga ut Tibber-kontot tillfälligt (eller ändra lösenordet) och se att bilen och batteriet får en varning om hemmets inloggning (men förblir tillgängliga), och att varningen försvinner när hemmet loggar in.
- Starta en inspelning på inställningssidan, vänta några minuter och kopiera den: den ska ha rader, och raden *Inspelning* ska visa antal. Kontrollera helst efter ett dygn att den inte blev full.
- Kopiera en stor inspelning (upp till 2 MB) på Homey: kontrollera att knappen *Kopiera* fungerar och att `/userdata` går att skriva till (raden *Inspelning* visar `file` eller `settings`). Sidan hämtar nu bara status (`GET /recording?text=0`), inte texten.
- Årsskiftet 31 december till 1 januari 2027: om en session slutar sent på kvällen ska kortet *Årssammanfattning* komma först när sessionens netto är klart.

**Efter kodgenomgången 2026-12-12** (grenen `review-fixes-minor`, inte provad på Homey):

- Vänta minst tre timmar: antalet ovanliga avbrott ska inte öka på grund av kod 4403, och kortet för ovanlig kod ska inte köras då.
- ~~Kortet *Batteriets dag* kommer runt 00:30, och dess kWh stämmer med Tibbers app.~~ **Kontrollerat på Homey 2026-12-14** (dagen 13 december): Tibber lämnar ut hela gårdagen i efterhand.
- Widgetarna uppdateras direkt när något ändras, särskilt bilens laddplan när bilen kopplas in eller ur.
- Historiksidan visar förklaringen för spotpris och brytpunkt vid batteriplanen som förut.
- En säkerhetskopia går att hämta och återställa, och batteriets dagar finns kvar efteråt.

---

## Gamla nummer

Kod, kommentarer och dokument från 2026-12-05 till 2026-12-06 (och raderna under [Klart](#klart) från *2026-12-05, senare*) använder `l#`-serien; där står numret som `l#` eller bara `#`. Kod, kommentarer och dokument från 2026-12-02 till 2026-12-05 (också [Klart](#klart) och [IDEBANK-KLART.md](IDEBANK-KLART.md)) använder `k#`-serien, men numret står oftast som bara `#`; den gällde mellan omnumreringarna 2026-12-02 och 2026-12-05. Kod och commit-meddelanden före commit `b7bda5e` använder `g#`-serien, och det som kom i `b7bda5e`, `aa4d75e` och `648d717` använder `h#`-serien. Från commit `3b75ed4` till och med `100065a` används `i#`-serien. Från commit `60e8519` och i allt arbete före omnumreringen 2026-12-02 används `j#`-serien. I alla de fallen kan numret stå som bara `#`.

Idéerna har numrerats om sex gånger, senast 2026-12-06, när de 24 öppna idéerna och de två parkerade fick nya nummer 1–26, sorterade efter kategori. Tabellen visar numren från de tidigare serierna för idéer som var öppna eller parkerade vid omnumreringen 2026-11-29 och vad som hände med dem sedan. Kolumnen *Nu* är det nya numret; *byggd* och *borttagen* har inget. *l#* är numret från 2026-12-05 till 2026-12-06, *k#* numret från 2026-12-02 till 2026-12-05, *j#* serien före den, och så vidare bakåt.

| Nu | l# | k# | j# | i# | h# | g# |
|---|---|---|---|---|---|---|
| (byggd) | – | – | – | i#1 | h#2 | g#2 |
| (byggd) | – | – | – | i#2 | h#3 | g#5 |
| (byggd) | – | – | – | i#3 | h#5 | g#12 |
| (byggd) | – | – | – | i#4 | h#71 | – |
| (byggd) | – | – | – | i#5 | h#6 | g#4 |
| (byggd) | – | – | – | i#6 | h#8 | g#36 |
| (byggd) | – | – | j#1 | i#7 | h#9 | g#60 |
| (byggd) | – | k#8 | j#2 | i#8 | h#10 | g#95 |
| (byggd) | – | – | j#3 | i#9 | h#12 | g#7 |
| (byggd) | – | – | – | i#10 | h#13 | g#9 |
| (byggd) | – | – | – | i#11 | h#14 | g#13 |
| (byggd) | – | – | – | i#12 | h#15 | g#18 |
| (byggd) | – | k#9 | j#4 | i#13 | h#16 | g#21 |
| (byggd) | – | – | – | i#14 | h#17 | g#37 |
| (byggd) | – | – | – | i#15 | h#18 | g#39 |
| (byggd) | – | – | j#5 | i#16 | h#19 | g#46 |
| (borttagen) | – | – | – | i#17 | h#20 | g#47 |
| (byggd) | – | – | j#6 | i#18 | h#21 | g#54 |
| (byggd) | – | – | – | i#19 | h#22 | g#59 |
| (byggd) | – | – | – | i#20 | h#23 | g#91 |
| (byggd) | – | – | – | i#21 | h#24 | g#92 |
| (byggd) | – | – | – | i#22 | h#25 | g#38 |
| (borttagen) | – | – | – | i#23 | h#26 | g#49 |
| (byggd) | – | – | – | i#24 | h#27 | g#65 |
| (borttagen) | – | – | – | i#25 | h#28 | g#86 |
| (byggd) | – | – | – | i#26 | h#30 | g#93 |
| (byggd) | – | – | – | i#27 | h#65 | – |
| (borttagen) | – | – | – | i#28 | h#67 | – |
| (byggd) | – | – | – | i#29 | h#31 | g#14 |
| (byggd) | – | – | – | i#30 | h#32 | g#25 |
| (byggd) | – | – | – | i#31 | h#33 | g#26 |
| (byggd) | – | – | j#10 | i#32 | h#34 | g#50 |
| (byggd) | – | – | – | i#33 | h#37 | g#94 |
| (byggd) | – | – | – | i#34 | h#38 | g#96 |
| (byggd) | – | – | j#12 | i#35 | h#39 | g#42 |
| (byggd) | – | – | j#13 | i#36 | h#40 | g#53 |
| (byggd) | – | – | j#14 | i#37 | h#41 | g#19 |
| (byggd) | – | k#10 | j#15 | i#38 | h#42 | g#87 |
| (byggd) | – | k#11 | j#16 | i#39 | h#68 | – |
| (byggd) | – | k#12 | j#17 | i#40 | h#69 | – |
| (byggd) | – | k#13 | j#18 | i#41 | h#70 | – |
| (byggd) | – | – | – | i#42 | h#45 | g#97 |
| (byggd) | – | – | – | i#43 | h#46 | g#33 |
| (borttagen) | – | – | – | i#44 | h#49 | g#76 |
| (byggd) | – | – | – | i#45 | h#50 | g#77 |
| (byggd) | – | – | – | i#46 | h#51 | g#78 |
| (byggd) | – | – | – | i#47 | h#52 | g#79 |
| (byggd) | – | – | – | i#48 | h#53 | g#80 |
| (byggd) | – | – | – | i#49 | h#54 | g#81 |
| (byggd) | – | – | – | i#50 | h#55 | g#82 |
| (byggd) | – | – | – | i#51 | h#56 | g#83 |
| (byggd) | – | – | – | i#52 | h#57 | g#84 |
| (byggd) | – | k#14 | j#20 | i#53 | h#58 | g#41 |
| (byggd) | – | – | – | i#54 | h#59 | g#52 |
| (byggd) | – | – | – | i#55 | h#60 | g#58 |
| (borttagen) | – | k#15 | j#21 | i#56 | h#61 | g#62 |
| (borttagen) | – | – | – | i#57 | h#62 | g#63 |
| (borttagen) | – | k#16 | j#23 | i#58 | h#63 | g#64 |
| 25 | l#1 | k#17 | j#24 | i#59 | h#64 | g#23 |
| 26 | l#2 | k#20 | – | – | – | – |
| (byggd) | – | k#1 | j#42 | – | – | – |
| (byggd) | – | k#3 | j#43 | – | – | – |
| (byggd) | – | k#4 | j#44 | – | – | – |
| (byggd) | – | k#5 | j#45 | – | – | – |
| (byggd) | – | k#6 | j#46 | – | – | – |
| (byggd) | – | k#7 | j#47 | – | – | – |
| (byggd) | – | k#2 | j#48 | – | – | – |
| (byggd) | l#3 | – | – | – | – | – |
| (byggd) | l#4 | – | – | – | – | – |
| (byggd) | l#6 | – | – | – | – | – |
| (byggd) | l#7 | – | – | – | – | – |
| (byggd) | l#8 | – | – | – | – | – |
| (byggd) | l#9 | – | – | – | – | – |
| (byggd) | l#11 | – | – | – | – | – |
| (byggd) | l#13 | – | – | – | – | – |
| (byggd) | l#15 | – | – | – | – | – |
| 15 | l#14 | – | – | – | – | – |
| 2 | l#5 | – | – | – | – | – |
| 4 | l#10 | – | – | – | – | – |
| 19 | l#12 | – | – | – | – | – |
| (byggd #16) | l#16 | – | – | – | – | – |
| (byggd #12) | l#17 | – | – | – | – | – |
| 14 | l#18 | – | – | – | – | – |
| 8 | l#19 | – | – | – | – | – |
| 3 | l#20 | – | – | – | – | – |
| (byggd #17) | l#21 | – | – | – | – | – |
| 11 | l#22 | – | – | – | – | – |
| 1 | l#23 | – | – | – | – | – |
| (byggd #13) | l#24 | – | – | – | – | – |
| 9 | l#25 | – | – | – | – | – |
| 18 | l#26 | – | – | – | – | – |
| 10 | l#27 | – | – | – | – | – |
| 6 | l#28 | – | – | – | – | – |
| 7 | l#29 | – | – | – | – | – |
| 5 | l#30 | – | – | – | – | – |
| 20 | l#31 | – | – | – | – | – |
| (byggd #21) | l#32 | – | – | – | – | – |
| 22 | l#33 | – | – | – | – | – |
| 24 | l#34 | – | – | – | – | – |
| 23 | l#35 | – | – | – | – | – |

Byggda eller sammanslagna idéer behåller sitt senaste nummer: l#-numret om de byggdes efter omnumreringen 2026-12-05, k#-numret om de byggdes mellan 2026-12-02 och 2026-12-05, j#-numret om de byggdes efter den förra omnumreringen 2026-12-02 (de står under [Klart](#klart)), annars i#-numret (eller h#-numret, om de byggdes före 2026-11-29). Idéer som lades till efter den förra omnumreringen och fortfarande är öppna (j#42–j#48) står sist i tabellen. De som också har ett g#-nummer: h#1 (g#1), h#4 (g#11), h#7 (g#35), h#11 (g#6), h#29 (g#90), h#35 (g#55), h#36 (g#89), h#43 (g#51), h#44 (g#61), h#47 (g#40), h#48 (g#75).

Sammanslagna före första omnumreringen: g#28 ingår i i#46, g#32 ingår i h#48, g#43 ingår i i#29, g#70 ingår i h#11. g#34 och g#45 valdes bort. Mellan omnumreringarna slogs h#44 ihop med h#7, och h#42 delades i det som nu är #15 och #16–#18. Idéer som byggdes före första omnumreringen har kvar sina g#-nummer under [Klart](#klart).

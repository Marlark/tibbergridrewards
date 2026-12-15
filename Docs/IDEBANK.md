# Idébank – Tibber Grid Rewards för Homey

Samlade idéer på förbättringar. Fyll på under "Nya idéer"; de sorteras in under rätt rubrik vid nästa städning.

Idéerna har numrerats om sex gånger, senast 2026-12-06. `#12` är ett nuvarande nummer; `l#`, `k#`, `j#`, `i#`, `h#` och `g#` är nummer från äldre serier (`k#` gällde 2026-12-02 till 2026-12-05, `l#` från 2026-12-05 till 2026-12-06; numren under [Klart](#klart) är `k#` till och med 2026-12-05 och `l#` därefter; se [Gamla nummer](#gamla-nummer)). Numren ligger fast till nästa omnumrering, och ett nytt nummer tas ur *Nästa lediga nummer* under *Nya idéer*.

**Värde:** ★ = trevligt, ★★ = bra, ★★★ = stor skillnad
**Insats:** S = timmar, M = en kväll eller två, L = större arbete

---

## Prioriterat

Rekommenderad ordning bland de öppna idéerna: först sådant som ger fel eller har ett datum, sedan det som behövs före nästa släpp, sedan nya funktioner. **Det mesta som är byggt sedan 2026-11-29 är oprovat på Homey.** Vad som ska kontrolleras står sist under [Klart](#klart); kontrollera helst över månadsskiftet 1 januari 2027.

**Byggt 2026-12-15 (ur första gruppen, se [Klart](#klart)):** #33, #32 och #29.

**Byggt 2026-12-15 (ur andra gruppen):** #24 och #23.

**Byggt 2026-12-15 (ur tredje gruppen):** #1, #9 och #8, #14 och #5.

**Sedan: före nästa släpp**

(Båda byggda, se ovan.)

**Därefter: mer nytta av siffrorna**

(Alla fyra byggda, se ovan.)

**Sist**

10. **#15 Automatisk paus**, steg 2 (★★★, L): störst nytta men störst risk. Bara efter uttryckligt godkännande och med villkoren i minnesanteckningen.

Skärmbilderna till README (k#15) och testgruppen på Homey Community (k#16) togs bort ur listan på begäran 2026-12-05.

---

## Kategorier

Öppna idéer, sorterade efter kategori. Nya idéer läggs först under *Nya idéer* och sorteras hit vid nästa städning.

### Siffror och statistik

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 2 | **Nätavgift med olika pris dag och natt** | ★★ | M | Nätavgiften per köpt kWh är i dag ett enda värde. Lägg till en tidstariff: ett pris för dagtimmar och ett för natten (eller en lista med timintervall). Då blir kostnaden för batteriförlusten och nettot per session rätt för dem som har tidsstyrd nätavgift. Berör `lib/profit.js` (`gridFee` ska bli ett pris per tidpunkt), inställningarna på batteriet och omräkningen i `lib/recalc.js`. Sparade sessioner har redan sin kostnad uträknad med ett enda värde, så bara nya sessioner får rätt värde. |
| 3 | **Prognos för månadens netto** | ★★ | M | Som månadsprognosen för ersättningen (`grid_reward_forecast_month`), men för nettot, och en mening om hur långt det är kvar till plus. Nettot är ojämnt (en session kan vara −8 kr), så visa ett spann i stället för ett tal, och inget alls före ungefär 10 sessioner. |

### Historiksidan

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 4 | **Tidslinje för en session** | ★★ | M | Ett litet diagram per session med spotpris och batteriets energi per kvart, så att man ser varför en urladdning blev dyr. Batteriets energi per kvart finns i tidslinjen (`actual`), men den sparas inte med sessionen; den måste sparas eller hämtas om. Se till att diagrammet inte gör sessionsdata mycket större (gräns på 100 sessioner). |
| 6 | **Misstänkta sessioner** | ★★ | M | Flagga sessioner där siffrorna ser fel ut: hög ersättning men 0 urladdad kWh, eller en ersättning per kWh långt utanför det vanliga för batteriet (jämför med den nedre kvartilen i `lib/autoPause.js`). Visa en markering i sessionslistan, och räkna dem inte bort, bara visa dem. |
| 7 | **Anteckning på en session** | ★ | S | En rad text per session (till exempel *bilen var full*), sparad i historiken och sökbar. Hör till säkerhetskopian och måste klara att den återställs (`clean()` i `lib/backup.js`). Begränsa längden och visa texten med `esc()`. |

### Flow-kort och notiser

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 10 | **Månadsmål för nettot** | ★★ | S | Månadsmålet (`month_goal_reached`) gäller ersättningen. Låt det också gälla nettot, med ett val per mål, eftersom det är nettot som spelar roll. Utlösaren kan få ett token som säger vilket mål som nåddes. |
| 11 | **Villkorskort: senaste sessionen var svag** | ★ | S | Ett villkor (*och*-kort) som svarar om den senaste sessionens netto var negativt eller svagt (`weakCard` i `lib/explain.js`), så att ett flöde kan fråga det utan att lyssna på utlösaren. Kräver att den senaste sessionens svaghet sparas eller räknas om från historiken. |

### Bilen

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

### Batteriet

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 15 | **Automatisk paus när det inte lönar sig** | ★★★ | L | Använd brytpunkten (vad en kWh från batteriet måste ge för att löna sig, `breakEven` i `lib/profit.js`) till att lägga batteriet i grundläge (`BASIC`) när den ligger över vad ersättningen brukar vara, och tillbaka till `SMART_EARNINGS` när det lönar sig igen. Tibber bestämmer ersättningen, så vänta tills nettot är provat på Homey över en månad. Kräver ett tydligt val för användaren, en spärr mot att växla för ofta och ett larm vid varje byte. Störst nytta men också störst risk. | **Steg 1 (bara observera) är byggt 2026-12-06**; steg 2, det automatiska bytet, kräver ditt uttryckliga godkännande (se minnesanteckningen om stegen).
| 18 | **Batteriets lagrade värde** | ★★ | S | En rad: *Laddnivån 74 % är värd ungefär 38 kr till brytpunkten*. Laddnivå × kapacitet × brytpunkten (`battery_break_even`). Bara en känsla, inte ett belopp som kan tas ut, så säg det. Kräver laddnivå och kapacitet. |

### Widgets och visning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 19 | **Widget för nettot** | ★★ | M | En widget med månadens netto och hur långt det är kvar till plus. Kontrollera först vilka widgetar som finns (de för ersättningen visar inte nettot, men det är inte verifierat). Månadens netto finns i `profit.monthValues`. |

### Data och integrationer

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 20 | **CSV för månaderna** | ★ | S | Samma export som för sessionerna (`lib/csv.js`), men en rad per månad: ersättning, netto och kostnadens delar (`months` i `breakdown`). Praktiskt för kalkylbladet. Ett underlag, inte skatteråd. |

### Stabilitet och felsökning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 22 | **Tibbers felstatistik per dag** | ★★ | S | Bredvid tabellen över anslutningen (`conndays`): hur många gånger per dag Tibbers frågor gav fel, till exempel *Circuit breaker open* den 1 december, uppdelat på tillfälliga fel och fel som hållit i sig. Visar om ett fel är Tibbers eller appens. Räkna där felen redan fångas (`_batteryFailed`, prenumerationens fel). |

### Kom igång och publicering

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

---

## Nya idéer

<!-- Mall: | nr | **Namn** | ★★ | S | Kort beskrivning, varför och hur. | Nästa lediga nummer: 34. -->

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 27 | **Glesare reservladdning i widgetarna** | ★ | S | Widgetarna laddar om var 5:e minut även om appen säger till vid ändringar. 15 minuter skulle ta bort ungefär 8 omladdningar i timmen per widget (uppskattat). Nackdel: en missad signal syns längre. Prova först på Homey att signalen kommer fram med vad som ändrats. |
| 28 | **Mindre batteridiagram i widgeten** | ★ | S | Cirka 3,6 kB av 19 kB är texterna som visas när man håller muspekaren över en stapel (mätt 2026-12-12 med påhittad plan). De används knappast på en mobil. |
| 30 | **Färre skrivningar av sessionsläget** | ★ | S | Att vänta 5 minuter med ändringar som inte rör en session gav 72 skrivningar i stället för 108 på en riktig inspelning. Nackdel: upp till 5 minuter kan gå förlorade vid en krasch. Batteriets skrivningar (drygt 600 per dygn) kan ses över samtidigt. |
| 31 | **Läs batteriets driftläge mer sällan** | ★ | S | Varje avläsning gör två anrop till Tibber. Driftläget var tredje gång ger 384 anrop per dygn i stället för 576 vid 5 minuter. Nackdel: ett byte av läge i Tibber syns senare. |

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
- Automatisk paus, steg 1 (l#14, bara observera): inställningen *Automatisk paus (test)* på batteriet med läget *Bara observera*. Jämför brytpunkten med den nedre kvartilen av vad batteriets egna sessioner gav per kWh (`lib/autoPause.js`; minst 8 sessioner, band 10 %, en timmes hållning, högst sex byten per dygn). Säger när den skulle pausa eller återuppta: loggrad, flödeskortet *Appen skulle pausa eller återuppta batteriet* och en rad i diagnostiken med timmarna den skulle ha pausat. Skriver aldrig något till Tibber. **Steg 2 (det automatiska bytet) är inte byggt** och kräver ditt uttryckliga godkännande efter att kortet *Sätt batteriets driftläge* har körts live och det finns en månads observationer. Steg 2 ska bara ångra det appen själv gjort, ha en längsta paus, kontrollera läget vid varje appstart och skicka notis vid varje byte.
- Bilens energi från laddboxens mätare: nytt flödeskort *Laddboxens mätare visar X kWh* (`lib/chargerMeter.js`). Energin i en bilsession blir mätaren vid slut minus mätaren vid start, i stället för minuter × `car_kw`. Orsak: Zappi mätte 15 kWh den 5 december men appen räknade ungefär 23 kWh. Utan mätvärden som täcker sessionen räknas det som förut. Kräver ett flöde: *När* Zappis laddenergi (`meter_power`) ändras, *Då* kortet.
- Årsunderlag med netto och kostnader (l#13): årssammanfattningen (flödeskortet *Årssammanfattning*) har fem nya tokens (netto, prisskillnad, batterislitage, effektavgift, förlust) och en mening till i meddelandet. Räknas från månadssummorna i `lib/breakdown.js` (`yearOf`), alltså bara sessioner som sparat sina siffror; 0 när det inte finns några. Inget påstående om skatt.
- Högsta slitage som ger plus (l#7): *Räkna om nettot* säger vid vilket slitage per kWh sessionerna som räknas hamnar på netto 0 (nettot utan slitage delat med batteriernas urladdade kWh, avrundat nedåt). Svaret beror inte på det slitage man provar. Står som en mening under resultatet; `maxWear` i `lib/recalc.js`.
- Flödeskort för svaga sessioner (l#8): utlösaren *En session blev svag eller negativ* med val av bara negativa eller även svaga, och tokens netto, ersättning, längd, orsak och andel av kostnaden. Orsaken kommer från `weakCard` i `lib/explain.js`.
- Visa varför nettot saknas (l#9): när en session släpps utan netto sparas orsaken på sessionen (spotpriser saknas, batteriets energi saknas eller var inte klar, bilen eller batteriet är inte längre känt, eller beräkningen misslyckades gång på gång) och Sessioner-fliken visar den under sessionen. Äldre sessioner har ingen sparad orsak och visar inget. Orsakskoderna kommer från `lib/profit.js`, inte från loggtexten. Inte provat på Homey.
- Kostnadens delar i CSV-exporten (l#11): fyra nya kolumner sist i sessionsexporten (prisskillnad, batterislitage, effektavgift, batteriförlust), samma uppdelning som listan visar. Äldre kolumner ligger kvar på sina platser. Sessioner från före delarna sparades lämnas tomma.
- Brytpunkt med batteriets verkliga effekt (l#15): brytpunkten räknade timmarna som kapaciteten räcker med 5 kW. Nu används den högsta urladdningseffekten som setts i Tibbers kvartar (högsta värdet per dag, 14 dagar, minst 0,5 kW), annars 5 kW. Värdet och om det är uppmätt står i *Kopiera diagnostik*. Med en långsammare urladdning än 5 kW blir brytpunkten lägre än förut. Inte provat på Homey.
- Varning när Tibber ändrar API:t (l#6): fältet eller typen som saknas namnges och läggs under *Okända koder* (och i diagnostiken); en okänd sort i batteriets tidslinje likaså (det som hände när ACTUAL blev HISTORICAL). Ny inställning på hemmet, *Meddela när Tibber ändrar sitt API* (av som standard), skickar en notis per fält och dag från batteriet och övriga enheter. Prenumerationen har redan sin egen notis. Inte provat på Homey.
- Frågor-fliken: 13 nya frågor (nr 9–21) i alla sex språk: nettot ("ca"), slitage, sessioner utan netto, sessioner med stjärna, svaga sessioner, med och utan Grid Rewards, bilens energi, månadsskiftet, appens summa mot Tibbers, gamla sessioner, hur ofta siffrorna uppdateras, varför lösenord behövs och demoläget. Svaren bygger på hur koden fungerar. Intervallen i fråga 19 är lästa i koden men inte kontrollerade mot appen.
- Frågor-fliken, andra omgången: 13 frågor till (nr 22–34) i alla sex språk: semesterläget, larmet när smart styrning stängs av, vad appen får skriva på Tibber-kontot, vald på laddbox, bilens kontaktvarning, bilens laddnivå, nätavgift/nätnytta/batteriförlust, effektavgiften, brytpunkten, nollställ räknare, missat idag, okända koder och anonym inspelning. Namnen på kort, knappar och egenskaper är hämtade ur respektive språkfil. Svar 7 (batteriets energisiffror) är rättat: energin kommer från Tibbers tidslinje i Wh per kvart och är kontrollerad mot ett riktigt svar; äldre sparade dagar kan visa 0,0 kWh. README (rad 115, 160 och 197) är rättad på samma sätt.
- Byt syntetiska testsvar mot riktiga inspelningar (#21): två nya riktiga fixturer från månadsskiftet 2026-11-30 → 12-01, anonymiserade och kontrollerade (inga id:n eller namn): `real-2026-12-01-month-change.jsonl` (månadssiffran faller till 0, totalen står still) och `battery-real-2026-12-01-midnight.json` (fem batterisvar runt midnatt: perioder utan siffror, gårdagen summerar, den nya dagen saknar kvartar strax efter midnatt, förlusten för 30 november blir rimliga 4–5 %). Det påhittade svaret i `test/battery.test.js` använder nu Tibbers egna ord (`SEK`, `HISTORICAL`, `EARNING_SAVINGS`, `GRID_REWARD_INCL_VAT`, riktiga typnamn), och ett test fallerar om det får ett fält eller ett ord som de riktiga svaren saknar.
- Mät batteriets verkliga förlust (#16): `lib/batteryLoss.js` räknar 1 − (urladdat + ändrad laddnivå × kapacitet) / laddat, bara kvartar med laddnivå i båda ändar (samma parning som kontrollen av energins enhet). Ett prov per dag i 30 dagar (`lossSamples`). Visas som *Uppmätt förlust* under inställningen *Batteriförlust* och i diagnostiken; kräver minst 5 dagar och 20 kWh, kapacitet ifylld och att enhetskontrollen stämmer med Wh, annars en förklaring. Inställningen ändras aldrig. Inte provat på Homey.
- Föreslå bilens laddeffekt från mätaren (#13): laddeffekt per dag ur mätarvärdena (mittvärdet av fönster på minst 15 minuter och 1 kWh, så att ett flöde som körs sent inte lyfter den), 14 dagar (`chargePeaks`), mittvärdet visas som *Uppmätt laddeffekt* under *Laddeffekt* och i diagnostiken. Inställningen ändras aldrig och används inte automatiskt. Inte provat på Homey; kräver en riktig laddning.
- Diagram över pausobservationen (#17): på Batteri-fliken en tabell per dag (högst 14) med timmarna appen skulle ha pausat, dagens högsta brytpunkt och referensen, och vad den skulle göra just nu. Brytpunkten och referensen per dag sparas från och med nu (`levels` i `autoPause`); äldre dagar har bara timmar. Inget ändras på batteriet. Inte provat på Homey.
- Visa bilens energi i sessionen (#12): bilens del i sessionen sparar energin (`charged`) och om den var mätt (`energyMeasured`); raden *Bilens energi* i sessionens delar säger *mätt av laddboxen*, *uppskattad (minuter × laddeffekt)* eller *0 kWh, bilen laddade inte*. Äldre sessioner har ingen rad. Inte provat på Homey.
- Fel: tabellen *Batteriets dagar* var bredare än sidan (rubrikerna bröts inte); den ligger nu i en rullruta med rubriker som bryts.

**Läst från Homey 2026-12-06** (värden och Insights, inget ändrat):
- Batteriets kWh över midnatt stämmer: *Laddat idag* och *Urladdat idag* nollställdes vid midnatt (32,97 och 19,51 kWh den 5 december, sedan 3,3 och 0,3 första timmen). Dagarna före 5 december står kvar med 0,0, som väntat.
- En session över midnatt: den började kl. 23:55, pågick över midnatt, behöll hela sin ersättning och räknades på den nya dagen; *Sessioner idag* gick från 14 till 0 och sedan till 1.
- Tidszonskontrollen visar *Stämmer med Tibber* på hemmet.
- Summan stämmer: hemmets netto den här månaden (2,39 kr) är batteriets (20,43) plus bilens (−18,04).
- *Batteribesparing idag inkl. Grid Rewards* är fortfarande tom för dagen (känd lucka; veckan och månaden har värden).

**2026-12-15** (grenen `priority-1-3`, inte provad på Homey)
- Visa att bil och batteri inte läses av (#33): när hemmets inloggning misslyckas, eller Tibber har ändrat sitt API, får hemmets bilar och batterier en varning med orsaken. Enheterna förblir tillgängliga med flit: Homey kör inte flödeskort på en otillgänglig enhet, och flöden som *laddboxens mätare* måste fortsätta fungera under ett avbrott. Varningen försvinner när hemmet läser igen. Raderas hemmet blir enheten otillgänglig. Nya texter `error.home_auth` och `error.home_api_changed` på alla sex språk. Det gamla felet var att de behöll gamla värden och såg ut att läsas.
- Årssammanfattningen väntar på nettot (#32): när december slutar och någon av årets sessioner ännu väntar på sitt netto sparas ett väntläge (`yearwaiting`, inte i säkerhetskopian), och kortet går när ingen av årets sessioner väntar längre, eller efter 8 timmar (6 timmar är längsta väntan för en session, plus 2). Kollas varje minut. Bara december-vägen väntar; år som missades under ett avbrott går som förut.
- Inspelningen skriver bara nya rader (#29): raderna läggs till i en fil (`/userdata/recording.jsonl`) med en liten skrivning per uppdatering, i stället för att hela inspelningen skrivs om i appens inställningar. Gränsen är 2 MB och 6 000 rader (förut 400 kB och 3 000). Namn på id och sluttid ligger kvar i inställningarna och sparas direkt när ett nytt namn delas ut. Går filen inte att använda flyttas raderna tillbaka till inställningarna och inget går förlorat (`storage` och `fileError` i svaret från API:t). Rader som en äldre version lagt i inställningarna flyttas till filen vid start.

**2026-12-15 (andra gruppen)** (grenen `priority-4-5`)
- Släpplista (#24): `Docs/SLAPP.md` listar stegen före en ny version: vad som kommer med, versionsnummer på alla ställen, texter på sex språk, tester och validering, vad som sägs till användaren (inget oprovat lovas), släppet med ja från ägaren, och kontrollen efteråt.
- Butikstexten (#23): `README.txt` och de fem andra språkfilerna är omskrivna. De nämner nu nettot per session och orsaken till svaga sessioner, bilens energi från laddboxens mätare, fem widgetar (stod tre), vecko- och årssammanfattning, semesterläge, säkerhetskopia och inspelning, och att appen bevakar när Tibber ändrar sitt API. Texten lovar ingen vinst. `description` i `.homeycompose/app.json` är oförändrad.
- Att läsa själv: de fem översättningarna (no, da, de, nl, sv) är skrivna av mig och bör läsas av någon som kan språket före ett släpp.

**2026-12-15 (tredje gruppen)** (grenen `priority-6-9`, inte provad på Homey)
- Stämmer månaden med Tibber (#1): tabellen *Per månad* har en mening under varje månad. En färdig månad med alla dagar sparade är *Stämmer* om skillnaden är högst 0,50 eller 0,1 % av Tibbers summa, annars *Kontrollera* (röd). Månaden som pågår visar bara skillnaden, eftersom Tibbers siffra kan ligga en dag efter. En månad med dagar som saknas jämförs inte. Gränsen är min gissning; skillnaden på ungefär 1 kr den 2026-12-06 är fortfarande inte förklarad och skulle nu visas som *Kontrollera*.
- Netto i dags- och veckokortet (#9, #8): fem nya tokens (`net`, `price_cost`, `wear_cost`, `demand_cost`, `loss_cost`) och en mening i meddelandet, räknade över sessioner som slutade under dagen eller veckan och har sparat sina siffror (0 annars). Dagskortet körs 00:00:30, så en session som slutade sent och inte har fått sitt netto än räknas inte. Orden i meddelandet är samma som årskortets (`notify.year_net`).
- Larm när mätarflödet tystnar (#14): `meterSilence` i `lib/chargerMeter.js`. En inkopplad bil som har haft mätvärden men inte fått något på 10 minuter (räknat från att appen såg bilen inkopplad) visas i diagnostikraden *charger meter* (`SILENT`). Ny bilinställning *Berätta om laddboxens mätare tystnar* (av som förval) ger en notis per dygn, inte under semesterläge. Appen ändrar ingen beräkning: den räknade redan som förut när inget värde täcker en session.
- Filter på orsak i sessionslistan (#5): en rullista *Orsak* (alla, överskott, brist) ovanför listan, i samspel med filtret per bil eller batteri; summan ovanför listan följer filtret. Bara listan påverkas, inte översikten.
- Att prova: öppna *Per månad* och se meningarna; kör dagskortet och veckokortet med en session som har netto; stäng av flödet som ger mätaren medan bilen är inkopplad och slå på inställningen; byt orsaksfilter i listan.

**Att titta närmare på** (sett i värdena, inte fel som är bevisade):
- Bilens netto den här månaden är −18,04 kr på 18,23 kr ersättning: kostnaden är dubbelt så stor som ersättningen. Bilens energi är minuter × laddeffekt (`car_kw`, standard 11 kW). Jämför med laddboxens verkliga effekt (Zappi) innan du tror på siffran.
- Batteriet har 237 kr i ersättning men bara 20 kr netto den här månaden. Titta i *Räkna om* på nettot utan slitage och på slitagets andel.
- Brytpunkten (1,3 kr/kWh) räknar med 5 kW, men batteriets egen plan visar 1,9 kW för nästa urladdning. Se l#15.
- Hemmets ersättning den här månaden är 256,35 kr, bilens och batteriets summerar till 255,34 kr. Skillnaden på ungefär 1 kr är inte förklarad.
- Hemmet och batteriet står som *delivering* medan batteriets aktivitet är *Vilar – redo för Grid Rewards*. Det kan vara fördröjning (batteriet hämtas var 5:e minut) men titta om det upprepas.

**Kvar att kontrollera själv på Homey** (kräver utrustning eller att du ser sidan): demohemmet, flödeskortet som ändrar batteriets driftläge, laddboxens bilval med två riktiga bilar, kontrollen i parningen, diagrambilderna i flöden, storleken på en återställning, och hur Sessioner-fliken, *Batteriets dagar* och Frågor-fliken ser ut i webbläsaren. Netto per session över midnatt (att delen före och efter midnatt får var sin dags priser) syns bara på Sessioner-fliken.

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

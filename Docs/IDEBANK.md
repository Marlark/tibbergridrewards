# Idébank – Tibber Grid Rewards för Homey

Samlade idéer på förbättringar. Fyll på under "Nya idéer"; de sorteras in under rätt rubrik vid nästa städning.

Idéerna har numrerats om fyra gånger, senast 2026-12-02 efter att den nionde prioriteringslistan byggts. `#12` är ett nuvarande nummer. `j#12` är ett nummer från serien som gällde från den tidigare omnumreringen 2026-12-02 (efter den fjärde listan) till den här, `i#12` från serien mellan 2026-11-29 och 2026-12-02, `h#12` från serien mellan de två första omnumreringarna och `g#12` från den äldsta serien. **Inget nummer i äldre kod är ett nuvarande nummer:** kod och commit-meddelanden före commit `b7bda5e` använder `g#`-serien, och det som kom i `b7bda5e`, `aa4d75e` och `648d717` använder `h#`-serien. Från commit `3b75ed4` till och med `100065a` används `i#`-serien. Från commit `60e8519` och i allt arbete före den här omnumreringen (också det som inte är infört i en commit än) används `j#`-serien. I alla de fall kan numret stå som bara `#`. Se [Gamla nummer](#gamla-nummer). Numren ligger sedan fast till nästa omnumrering.

**Värde:** ★ = trevligt, ★★ = bra, ★★★ = stor skillnad
**Insats:** S = timmar, M = en kväll eller två, L = större arbete

---

## Prioriterat

Listan är tom: den elfte listan (#9, #21, #8) byggdes 2026-12-05 (se [Klart](#klart)). Det som är kvar är sådant som bara du kan göra (se nedan) eller som är parkerat. **Allt som är byggt sedan 2026-11-29 är oprovat på Homey.** Kontrollera det där först, det kan hitta fel som går före allt annat: helst över en midnatt med en pågående session, och över månadsskiftet 1 januari 2027.


**Det bara du kan göra:** kontrollen på Homey, skärmbilderna (#15, kvar) och testgruppen (#16), när en testversion kan publiceras.

**Inte med än:**
- **Batteriets kWh och netto:** enheten är kontrollerad mot ett riktigt batteri (Wh per kvart), men de rättade värdena är inte sedda på Homey. Nettot väntar nu 5–10 minuter, eftersom en kvarts energi först räknas som slutlig när den setts två gånger.

**Hör ihop:** testarna (#15 och #16).

---

## Siffror och statistik

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

## Historiksidan

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

## Flow-kort och notiser

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

## Bilen

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

## Batteriet

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

## Widgets och visning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

## Data och integrationer

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

## Stabilitet och felsökning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

## Kom igång och publicering

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 15 | **Exempelflöden i README** | ★★ | S | **Byggt** (se Klart): fem exempel i text och de två kort som saknades. **Kvar:** skärmbilder, som måste tas på din Homey. |
| 16 | **Testgrupp på Homey Community** | ★★ | S | Tråden finns: [community.homey.app/t/162451](https://community.homey.app/t/162451). Publicera en testversion och be om testare där. Fler hem ger fler okända koder och riktiga inspelningar, t.ex. med bilar som Tibber bara ser via laddboxen och andra batterimärken. |

---

## Nya idéer

<!-- Mall: | nr | **Namn** | ★★ | S | Kort beskrivning, varför och hur. | Nästa lediga nummer: 22. -->

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

---

## Parkerat

| # | Idé | Varför parkerad |
|---|---|---|
| 17 | **Undvik att spara lösenordet** | Utrett 2026-11-17 med `tools/inspect-login.js`. Inloggningen ger en `refreshToken`, men förnyelse mot `thewall.tibber.com/connect/token` ger `invalid_client`: den kräver Tibber-appens klienthemlighet, som bara finns på Tibbers server. Någon dokumenterad förnyelse via `app.tibber.com` finns inte. Tas upp igen om en sådan dyker upp (t.ex. i Home Assistant-integrationen). |
| 20 | **Färre dubbla hämtningar** | Utrett 2026-12-05: det var ingen dubbelhämtning. Raderna `[REC]` (nätbelöningen) och `[REC-VEHICLE]` (bilen) loggar uppdateringar som Tibber skickar själv över en prenumeration (`GridRewardSubscription`, `onVehicleState`), inte anrop från appen. Tibber skickade samma värden tre gånger på fem sekunder. Appens egna läsningar (batteriet, bilens plan) har redan en minsta paus (`POLL_SOON_MIN_GAP_MS`, `CAR_PLAN_MIN_GAP_MS`). Det enda som kunde sparas är att hoppa över en uppdatering som är lika med den förra, men `_onStatus` räknar tid och sparar läget, så vinsten är liten mot risken. Tas upp igen om loggen visar att uppdateringarna kommer i tusental. |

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
- Elfte listan: kort när månadens ersättning har ökat med minst X (#9, en summa per belopp), Period-fliken räknar hela månader ur månadsarkivet (#21), *Räkna om nettot* med annat slitage och annan effektavgift (#8; varje session sparar delarna av sin kostnad, bara nya sessioner kan räknas om). Inte provat på Homey.
- Verktyg som kontrollerar Tibbers fält (#1): tidszonen stämmer; elkostnaden är utan nätavgift.
- Tionde listan: kort när nettot är klart (#11), energi sedd i två hämtningar (#12), effektavgift (#10), session delas vid midnatt (#13), gemensam minuttick (#18), demoläge med användarnamnet `demo` (#14). Inte provat på Homey.
- Resten av nionde listan: tidszonsvärde (#2), kort för brytpunkten (#3), månadsarkiv för längre historik (#5, #19), jämför två perioder (#6), brytpunktskurva (#7). Inte provat på Homey.
- Fel: batteriets *Laddat*, *Urladdat* och netto per session var 0 eller saknades (h#36). Rättat och provat med ett riktigt svar. Kvar: *Sparat inkl. Grid Rewards* är `–` för dagen.

**Kontrollera på Homey först** (detaljerna står i arkivet): demohemmet, flödeskortet som ändrar batteriets driftläge, laddboxens bilval med två riktiga bilar, batteriets kWh och netto efter rättningen 2026-12-05, kontrollen i parningen, diagrambilderna i flöden, tidszonskontrollen (j#19) i hemmets egen vy, brytpunktens 5 kW, och storleken på en återställning.

---

## Gamla nummer

Idéerna har numrerats om fyra gånger. Tabellen visar numren från de tidigare serierna för idéer som var öppna eller parkerade vid omnumreringen 2026-11-29, och vad som hände med dem sedan. Kolumnen *Nu* är numret efter den senaste omnumreringen 2026-12-02; en byggd eller borttagen idé har inget nytt nummer. Kolumnen *j#* är serien som gällde från den tidigare omnumreringen 2026-12-02 till den senaste, och *i#* serien från 2026-11-29 till 2026-12-02. En idé som lades till efter 2026-11-29 och redan är byggd står bara under [Klart](#klart), med sitt nummer från den serien.

| Nu | j# | i# | h# | g# |
|---|---|---|---|---|
| (byggd) | – | i#1 | h#2 | g#2 |
| (byggd) | – | i#2 | h#3 | g#5 |
| (byggd) | – | i#3 | h#5 | g#12 |
| (byggd) | – | i#4 | h#71 | – |
| (byggd) | – | i#5 | h#6 | g#4 |
| (byggd) | – | i#6 | h#8 | g#36 |
| (byggd) | j#1 | i#7 | h#9 | g#60 |
| #8 | j#2 | i#8 | h#10 | g#95 |
| (byggd) | j#3 | i#9 | h#12 | g#7 |
| (byggd) | – | i#10 | h#13 | g#9 |
| (byggd) | – | i#11 | h#14 | g#13 |
| (byggd) | – | i#12 | h#15 | g#18 |
| #9 | j#4 | i#13 | h#16 | g#21 |
| (byggd) | – | i#14 | h#17 | g#37 |
| (byggd) | – | i#15 | h#18 | g#39 |
| (byggd) | j#5 | i#16 | h#19 | g#46 |
| (borttagen) | – | i#17 | h#20 | g#47 |
| (byggd) | j#6 | i#18 | h#21 | g#54 |
| (byggd) | – | i#19 | h#22 | g#59 |
| (byggd) | – | i#20 | h#23 | g#91 |
| (byggd) | – | i#21 | h#24 | g#92 |
| (byggd) | – | i#22 | h#25 | g#38 |
| (borttagen) | – | i#23 | h#26 | g#49 |
| (byggd) | – | i#24 | h#27 | g#65 |
| (borttagen) | – | i#25 | h#28 | g#86 |
| (byggd) | – | i#26 | h#30 | g#93 |
| (byggd) | – | i#27 | h#65 | – |
| (borttagen) | – | i#28 | h#67 | – |
| (byggd) | – | i#29 | h#31 | g#14 |
| (byggd) | – | i#30 | h#32 | g#25 |
| (byggd) | – | i#31 | h#33 | g#26 |
| (byggd) | j#10 | i#32 | h#34 | g#50 |
| (byggd) | – | i#33 | h#37 | g#94 |
| (byggd) | – | i#34 | h#38 | g#96 |
| (byggd) | j#12 | i#35 | h#39 | g#42 |
| (byggd) | j#13 | i#36 | h#40 | g#53 |
| (byggd) | j#14 | i#37 | h#41 | g#19 |
| #10 | j#15 | i#38 | h#42 | g#87 |
| #11 | j#16 | i#39 | h#68 | – |
| #12 | j#17 | i#40 | h#69 | – |
| #13 | j#18 | i#41 | h#70 | – |
| (byggd) | – | i#42 | h#45 | g#97 |
| (byggd) | – | i#43 | h#46 | g#33 |
| (borttagen) | – | i#44 | h#49 | g#76 |
| (byggd) | – | i#45 | h#50 | g#77 |
| (byggd) | – | i#46 | h#51 | g#78 |
| (byggd) | – | i#47 | h#52 | g#79 |
| (byggd) | – | i#48 | h#53 | g#80 |
| (byggd) | – | i#49 | h#54 | g#81 |
| (byggd) | – | i#50 | h#55 | g#82 |
| (byggd) | – | i#51 | h#56 | g#83 |
| (byggd) | – | i#52 | h#57 | g#84 |
| #14 | j#20 | i#53 | h#58 | g#41 |
| (byggd) | – | i#54 | h#59 | g#52 |
| (byggd) | – | i#55 | h#60 | g#58 |
| #15 | j#21 | i#56 | h#61 | g#62 |
| (borttagen) | – | i#57 | h#62 | g#63 |
| #16 | j#23 | i#58 | h#63 | g#64 |
| #17 | j#24 | i#59 | h#64 | g#23 |
| #1 | j#42 | – | – | – |
| #3 | j#43 | – | – | – |
| #4 | j#44 | – | – | – |
| #5 | j#45 | – | – | – |
| #6 | j#46 | – | – | – |
| #7 | j#47 | – | – | – |
| #2 | j#48 | – | – | – |

Byggda eller sammanslagna idéer behåller sitt senaste nummer: j#-numret om de byggdes efter den förra omnumreringen 2026-12-02 (de står under [Klart](#klart)), annars i#-numret (eller h#-numret, om de byggdes före 2026-11-29). Idéer som lades till efter den förra omnumreringen och fortfarande är öppna (j#42–j#48) står sist i tabellen. De som också har ett g#-nummer: h#1 (g#1), h#4 (g#11), h#7 (g#35), h#11 (g#6), h#29 (g#90), h#35 (g#55), h#36 (g#89), h#43 (g#51), h#44 (g#61), h#47 (g#40), h#48 (g#75).

Sammanslagna före första omnumreringen: g#28 ingår i i#46, g#32 ingår i h#48, g#43 ingår i i#29, g#70 ingår i h#11. g#34 och g#45 valdes bort. Mellan omnumreringarna slogs h#44 ihop med h#7, och h#42 delades i det som nu är #15 och #16–#18. Idéer som byggdes före första omnumreringen har kvar sina g#-nummer under [Klart](#klart).

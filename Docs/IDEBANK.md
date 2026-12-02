# Idébank – Tibber Grid Rewards för Homey

Samlade idéer på förbättringar. Fyll på under "Nya idéer"; de sorteras in under rätt rubrik vid nästa städning.

Idéerna har numrerats om fyra gånger, senast 2026-12-02 efter att den nionde prioriteringslistan byggts. `#12` är ett nuvarande nummer. `j#12` är ett nummer från serien som gällde från den tidigare omnumreringen 2026-12-02 (efter den fjärde listan) till den här, `i#12` från serien mellan 2026-11-29 och 2026-12-02, `h#12` från serien mellan de två första omnumreringarna och `g#12` från den äldsta serien. **Inget nummer i äldre kod är ett nuvarande nummer:** kod och commit-meddelanden före commit `b7bda5e` använder `g#`-serien, och det som kom i `b7bda5e`, `aa4d75e` och `648d717` använder `h#`-serien. Från commit `3b75ed4` till och med `100065a` används `i#`-serien. Från commit `60e8519` och i allt arbete före den här omnumreringen (också det som inte är infört i en commit än) används `j#`-serien. I alla de fall kan numret stå som bara `#`. Se [Gamla nummer](#gamla-nummer). Numren ligger sedan fast till nästa omnumrering.

**Värde:** ★ = trevligt, ★★ = bra, ★★★ = stor skillnad
**Insats:** S = timmar, M = en kväll eller två, L = större arbete

---

## Prioriterat

Ny lista 2026-12-02 (den nionde): #1–#7, förslag efter bygget av den åttonde listan och j#11 och j#19. Listorna från 2026-12-01 och 2026-12-02 (åtta listor) är byggda (se [Klart](#klart)), men inte kontrollerade på Homey. Kontrollera dem där först: det kan hitta fel som går före allt annat. Prova helst över en midnatt med en pågående session, och över månadsskiftet 1 januari 2027. Fem listor byggdes efter den förra omnumreringen: den femte (j#1, j#3, j#5, j#6, j#10, j#12, j#13, j#14), den sjätte (j#25–j#31), den sjunde (j#32–j#37), den åttonde (j#38–j#41) och delar av den nionde (j#11, j#19). j#32 är byggd utan att värdet från j#14 har jämförts med en faktura, på din begäran. i#44 (HTTP som reserv) togs bort helt på din begäran, och j#19 och j#20 togs bort från den fjärde listan på din begäran.

I föreslagen ordning: först små kort och inställningar som följer ett mönster som finns, sedan det som tar längre. Beskrivningen av varje idé står under sin rubrik nedan.

| Ordning | # | Idé | Värde | Insats | Varför nu |
|---|---|---|---|---|---|
| 1 | 1 | **Verktyg som kontrollerar Tibbers fält** | ★★ | S | Två funktioner byggdes på antaganden om Tibbers öppna API (tidszonen och om kostnaden innehåller nätavgifter). Ett läsverktyg ger svar innan fler byggs på dem. |
| 2 | 2 | **Visa resultatet av tidszonskontrollen** | ★ | S | Utan det går det inte att se att kontrollen har körts, eftersom den bara talar vid fel. |
| 3 | 3 | **Brytpunkten som flödeskort** | ★★ | S | Gör värdet från j#11 användbart i flöden. Samma mönster som tröskelkorten. |
| 5 | 5 | **Längre historik än 400 dagar** | ★★ | M | Årsjämförelsen räknas bara från installationen tills detta finns. |
| 6 | 6 | **Jämför två valfria perioder** | ★ | M | Bygger på Period-fliken som den är. |
| 7 | 7 | **Brytpunkten som kurva** | ★ | M | Kräver att j#11 först har setts fungera på ett riktigt batteri. |

**Inte med i listan:**
- **#8 Räkna om med andra antaganden:** kräver att energi och priser sparas per session, alltså en ändring av hur historiken sparas. Värt en egen plan först.
- **#9 Ny ersättning registrerad:** värdet ändras vid ungefär varannan uppdatering under en session, så kortet blir brusigt.

**Det bara du kan göra:** kontrollen på Homey, skärmbilderna (#15, kvar) och testgruppen (#16), när en testversion kan publiceras.

**Inte med än:**
- **Väntar på batteriets kWh:** #10–#13. Prova först kWh-kontrollen mot ett riktigt batteri.

**Hör ihop:** testarna (#15 och #16) och batteriets kWh (provningen av kWh-kontrollen styr #10 och #11–#13).

---

## Siffror och statistik

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 5 | **Längre historik än 400 dagar** | ★★ | M | Dagarna sparas i 400 dagar, så årssammanfattningen och jämförelsen med året före räknas bara från installationen. Månadssummor som sparas kompakt (ett tal per månad och hem) skulle ge åratal utan att minnet växer. Säkerhetskopian och `HomeStore` måste med. |

## Historiksidan

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 6 | **Jämför två valfria perioder** | ★ | M | Period-fliken jämför nu bara med lika många dagar direkt före. Välj en andra period, till exempel samma månad förra året. |
| 8 | **Räkna om med andra antaganden** | ★★ | M | Ändra slitage eller laddeffekt på historiksidan och se nettot räknas om. Kräver att energi och priser sparas per session. |

## Flow-kort och notiser

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 3 | **Brytpunkten som flödeskort** | ★★ | S | Villkoret *Batteriets brytpunkt är under X* och en trigger när den passerar ett värde, så att ett flöde kan använda värdet från j#11 i stället för att bara visa det. |
| 9 | **Ny ersättning registrerad** | ★ | S | Trigger när `rewardCurrentMonth` ökar, med token för ökningen i kr. Risk för brus: värdet ändras vid ungefär varannan uppdatering under en session. |

## Bilen

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

## Batteriet

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 7 | **Brytpunkten som kurva** | ★ | M | Brytpunkten för varje timme i dag, bredvid planen i batterikortet och widgeten, så att det syns när det lönar sig att ladda ur. Samma regel som j#11, räknad för varje timme. |

## Widgets och visning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

## Data och integrationer

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 10 | **Effektavgift i nettot** | ★★ | S | Lönsamheten är byggd (se Klart). Inställning för effektavgift: påtvingad laddning under en topptimme kan höja den, och då blir nettot för högt. |
| 11 | **Kort när sessionens netto är klart** | ★★ | S | Batteriets netto kommer några minuter efter "session slutade", så det kan inte vara en token i det kortet. Ett eget kort behövs. |
| 12 | **Säkrare när batteriets energi är slutlig** | ★★ | S | Kontrollera med `[REC-BATTERY]` hur sent Tibber skickar en kvarts energi (antagandet är två minuter). Samma värde för sista kvarten i två hämtningar vore ett säkrare tecken. Verifiera kWh-enheten först (h#36 under Klart). |
| 13 | **Netto per dygn kring midnatt** | ★★ | M | Nettot jämförs med dygnet då sessionen började: en urladdning kl. 23:30 jämförs därför med en kvällstopp som redan har varit. En session över midnatt borde delas per dygn. |

## Stabilitet och felsökning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 1 | **Verktyg som kontrollerar Tibbers fält** | ★★ | S | Ett läsverktyg i `tools/`, som `api-map.js`, för Tibbers öppna API med personlig token. Svarar på två antaganden som byggdes utan svar: finns `viewer.homes.timeZone` (j#19), och innehåller `consumption.cost` nätavgifter (j#14, j#32)? Jämför kostnaden med en faktura. |
| 2 | **Visa resultatet av tidszonskontrollen** | ★ | S | Nu kommer bara en notis vid fel. Ett värde "Tidszon: stämmer" eller "Tidszon: skiljer" på hemmet visar att kontrollen har körts, och att den inte bara har tigit. |

## Kom igång och publicering

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 14 | **Demoläge** | ★★ | M | Spelar upp en anonymiserad inspelning i stället för att ansluta till Tibber. Hjälper Athoms granskare och nya användare utan Grid Rewards att se hur appen fungerar. Inspelning och uppspelning finns redan i `tools/`. |
| 15 | **Exempelflöden i README** | ★★ | S | **Byggt** (se Klart): fem exempel i text och de två kort som saknades. **Kvar:** skärmbilder, som måste tas på din Homey. |
| 16 | **Testgrupp på Homey Community** | ★★ | S | Tråden finns: [community.homey.app/t/162451](https://community.homey.app/t/162451). Publicera en testversion och be om testare där. Fler hem ger fler okända koder och riktiga inspelningar, t.ex. med bilar som Tibber bara ser via laddboxen och andra batterimärken. |

---

## Nya idéer

<!-- Mall: | nr | **Namn** | ★★ | S | Kort beskrivning, varför och hur. | Nästa lediga nummer: 18. -->

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

---

## Parkerat

| # | Idé | Varför parkerad |
|---|---|---|
| 17 | **Undvik att spara lösenordet** | Utrett 2026-11-17 med `tools/inspect-login.js`. Inloggningen ger en `refreshToken`, men förnyelse mot `thewall.tibber.com/connect/token` ger `invalid_client`: den kräver Tibber-appens klienthemlighet, som bara finns på Tibbers server. Någon dokumenterad förnyelse via `app.tibber.com` finns inte. Tas upp igen om en sådan dyker upp (t.ex. i Home Assistant-integrationen). |

---

## Klart

Byggt 2026-11-17 (detaljer i [CHANGELOG.md](../CHANGELOG.md)):

- **Rätt siffror:** vänta in Tibbers avräkning när en session slutar
- **Enheter:** bil och batteri som egna enheter; husbatteriets besparing, aktivitet och planerade laddning
- **Statistik:** senaste session, sessioner och leveranstid per dag och månad; sessionshistorik på appens inställningssida
- **Flow-kort:** dagssammanfattning; månadsrapport; tröskelkort; ej tillgänglig länge; villkor "status är …"
- **Visning:** översatta orsaker; bilens/batteriets orsak på hemmet; dashboard-widget; anslutningsstatus i enhetens inställningar; valuta från Tibber
- **Språk:** norska, danska, tyska och nederländska (g#16); bör granskas av modersmålstalare före publicering
- **Stabilitet:** larm när Tibbers API ändras; rätt `compatibility` (`>=12.3.0`); färre skrivningar till Homey (1 502 → 404 per dygn)

Byggt 2026-11-20:

- **Flow-kort:** larm när smart styrning stängs av, och villkor "smart styrning är på" (g#3)
- **Batteriet:** uppgifterna hämtas ca 10 s efter att Grid Rewards-statusen ändras i stället för upp till 5 min senare (g#27)
- **Batteriet:** kurva över planerad laddnivå och planerad laddning/urladdning till slutet av i morgon, på appens inställningssida och som widget (g#15)
- **Visning:** widget för senaste 7 dagarna (g#8)
- **Data:** historik och dagssummor sparas per hem i appen och överlever att hemmets enhet läggs till igen (g#20)
- **Data:** export av sessioner och dagssummor som CSV från appens inställningssida, att ladda ner eller kopiera (g#10)
- **Stabilitet:** en inloggning och en WebSocket per Tibber-konto, delad av kontots hem (g#22)
- **Bilen och batteriet:** intjänat idag, denna månad och totalt på bilens och batteriets enheter, och kortet "session slutade" per enhet. Varje session förs till enheten som levererade under den.
- **Bilen och batteriet:** sessioner och leveranstid idag och denna månad (g#66), andel av månadens intjäning (g#67), egen ikon vid parning (g#71) och rekord med Flow-kort (g#73)
- **Statistik:** tillgänglig idag i procent, för hemmet (g#30) och för bilen och batteriet (g#68)
- **Historiksidan:** kolumn och filter för vilken bil eller vilket batteri som levererade, också i CSV-exporten (g#69); rekord för hemmet och varje enhet
- **Flow-kort:** nytt rekord för bästa dag, bästa session och längsta session, på hemmet (g#31) och på bilen och batteriet (g#73)

Byggt 2026-11-21:

- **Bilen:** påminnelse om inkoppling vid vald tid, med notis och Flow-kort (g#74)
- **Bilen:** koll mot laddboxen via åtgärdskortet "Laddboxen säger att bilen är …"; varning och Flow-kort när laddboxen säger inkopplad men Tibber inte ser bilen på 10 min (g#72). Byggt med ett Flow-kort i stället för att läsa andra appars enheter, som kräver behörigheten `homey:manager:api`.
- **Batteriet:** timmar som batteriet laddat/laddat ur för Grid Rewards, prisstyrning och sol idag (g#29), och kWh laddat och urladdat idag (g#48); kortet "Batteriets dag" efter midnatt; tabell på historiksidan. kWh bygger på att Tibber anger effekt (W) per kvart, vilket inte är verifierat; batterisvaret spelas in som `[REC-BATTERY]` under `homey app run` för att kunna kontrollera det.
- **Siffror:** ersättning igår som eget värde, en trappa per dag i Insights (g#24); uppskattad ersättning under pågående session, från snittet per minut för samma orsak (g#44); tid för senaste uppdateringen i widgeten, och som valbart värde på hemmet (g#57)
- **Historiksidan:** sessioner och ersättning per orsak för den här och förra månaden (g#17); Tibbers avräkning per session, t.ex. "+0,10 kr · 40 s", också i CSV-exporten (g#56)
- **Optimering:** widgetarna uppdateras direkt via händelser från appen i stället för att fråga var 30–60 s; det som sparas per hem ligger i `lib/HomeStore.js`; enheter hittas på ett ställe; datumformat återanvänds; färre skrivningar (ca 500 per dygn)

Byggt 2026-11-23:

- **Bilen:** bilens eget läge från Tibber (`vehicleState`) på samma WebSocket: laddnivå i % när Tibber har den, och om Tibber har kontakt med bilen eller bara ser den via laddboxen.
- **Bilen:** åtgärdskortet "Sätt bilens laddnivå i Tibber till … %" för bilar som Tibber inte har kontakt med (g#85). Skickas med `setVehicleSettings` och nyckeln `offline.vehicle.batteryLevel`, bara vid ändring och högst var 5:e minut. Kortet vägrar med ett tydligt meddelande om Tibber har kontakt med bilen eller inte har sagt något än.

Byggt 2026-11-24:

- **Spotpris:** valfri personlig token (developer.tibber.com) på hemmet; dagens och morgondagens priser hämtas varje timme från Tibbers officiella API, och *Spotpris nu* visas på hemmet. Steg 1 av g#87; en felaktig token avvisas direkt i inställningarna.
- **Lönsamhet (g#87):** nettot per session, ersättning minus kostnad: laddning kostar skillnaden mot dygnets billigaste timmar, batteriets urladdning kostar vad energin hade varit värd vid dygnets dyraste timmar plus slitage, bilen räknas med uppskattad energi (minuter × laddeffekt) vid överskott och som gratis vid brist. *Netto denna månad*, *Lönsamma sessioner (%)* och *Lönsamt denna månad* på hemmet, netto och andel på bil och batteri, netto per session på historiksidan och i CSV. Inställningar för slitage och laddeffekt på bil och batteri. Kräver token; batteriets kWh är ännu inte verifierade.

Byggt 2026-11-25:

- **Lönsamhet:** rätt netto för sessioner över midnatt (g#88). Gårdagens priser sparas, och batteriets energi hämtas minst sex timmar bakåt. Batteriets netto väntar tills dess data är hämtad minst två minuter efter sessionens sista kvart, oftast cirka fem minuter. De två minuterna är ett antagande om när Tibbers siffra är slutlig. Saknas priser eller energi efter tre timmar räknas inget netto, i stället för ett för högt. Kvarten efter sessionen räknas inte längre med.

Byggt 2026-11-28 (version 0.4.0):

- **Bilen:** vilken laddbox Tibber har valt bilen på, som värde och villkor, och åtgärdskortet "Välj den här bilen på laddboxen" för när Tibber väljer fel bil. Bytet är provat mot Tibber med `tools/charger-select.js`. Själva kortet är inte provat på Homey än, och inte med två riktiga bilar.
- **Bilen:** säkrare med två eller fler bilar: tydligare varningar, en laddnivå som inte kunde skickas provas igen, och bilens inställningar visar senast skickad nivå.

Byggt 2026-11-29, före prioriteringslistan:

- **Kartlägg API:t (h#43):** `tools/api-map.js` provar fält i Tibbers app-API, bara med läsfrågor. Körd mot ett riktigt konto samma dag. Fältlistor (`__type`) gav fel, så bara de valda frågorna har svar. Resultaten står vid i#3, h#7, h#36, j#14, i#27 och h#66, och ledde till h#35.
- **Besparingen uppdelad (h#35):** *Batteribesparing* heter nu *… inkl. Grid Rewards* och har samma värde som förut. Batteriet visar också de två delarna för idag, veckan och månaden: besparing exkl. Grid Rewards och batteriets Grid Rewards enligt Tibber. Tibber ger ingen uppdelning i prisstyrning och sol. Inte provat på Homey än.

Byggt 2026-11-29, ur prioriteringslistan (inget är provat på Homey än):

- **Fel: gårdagens batteribesparing (h#66):** en period som Tibber skickar utan siffror visas som "-", inte 0. En period som saknas helt i svaret behåller sitt värde.
- **Kontroll av kWh (h#36):** med batteriets kapacitet i inställningarna jämförs laddnivåns ändring med Tibbers energisiffror (W, Wh eller kWh per kvart). Bara en rapport i batteriets inställningar; inga siffror ändras. Inte provad mot ett riktigt batteri.
- **Senaste fel och stängningskod (h#48):** i hemmets inställningar, och senaste batterifel i batteriets.
- **Kopiera diagnostik (h#47):** knapp på inställningssidan, under *Export*, utan namn, ID:n eller e-post. Tar med okända batteriaktiviteter och laddstatusar (del av i#46).
- **Bilens laddstatus (h#29):** *Laddstatus* och *Smart laddning i Tibber* på bilen, och ett kort när laddstatusen ändras. Kända koder: `charging` (gissad, inte sedd), `not_charging`, `disconnected`.
- **Månadsöversikt (h#7):** fliken *Per månad* med Tibbers summor (högst 36 månader, delade på batteri och bil) bredvid appens. En fråga per månad; äldre månader hämtas inte om.
- **Notistext (h#11):** token i sessionskorten (hem, bil och batteri) och i dagssammanfattningen.
- **Prognos (h#1):** snittet per dag hittills, med idag som hel dag, från den 3:e. Tom tills Tibber har nollställt månaden.
- **Månadsmål (h#4):** inställning på hemmet, andel som värde, stapel i widgeten och flödeskort en gång per månad, från den 3:e.

Byggt 2026-11-30 (inte kontrollerat på Homey än):

- **Bilens inkopplingstid (i#22):** *Inkopplad idag* (timmar) och *Intjänat per inkopplad timme* på bilen, båda i Insights. Per timme räknas på avslutade dagar de senaste 30 dagarna. Dagskortet har *Bilar inkopplade (h)* (summan över bilarna) och *Notistext* nämner varje bil.
- **Uppskattad missad ersättning (i#1):** *Missat idag (uppskattning)* på hemmet och *Missad ersättning* i dagskortet. Timmar då **ingen** bil är inkopplad × bilarnas ersättning per timme då någon bil var tillgänglig, de senaste 14 dagarna. Hemmets status används inte, eftersom batteriet håller hemmet tillgängligt också när bilen är urkopplad. Orsaken vägs in så att bara urkopplad tid räknas. Tid då bilen är borta räknas med. Har ett hem flera bilar som kan laddas samtidigt blir siffran för låg.
- **Båda:** visas först efter minst 3 hela dagar (observerade i minst 20 timmar) och 12 timmar att räkna på. Dagskortet visar inget för en dag som observerats i mindre än 20 timmar.
- **Batteriets driftläge:** *Driftläge* på batteriet, ett kort när det ändras och ett villkor. *Smart styrning på* följer nu läget, eftersom Tibbers fält för smart läge inte följde inställningen. Åtgärdskortet "Sätt batteriets driftläge till …" ändrar inställningen på Tibber-kontot. Skrivningen är provad mot ett riktigt batteri med `tools/battery-mode.js`; själva kortet är inte kört på Homey än.

Byggt 2026-12-01:

- **Fel: "idag" kunde visa hela förra månaden (i#4):** en sänkning efter midnatt den 1:a räknas som Tibbers nollställning bara om den nya månadssumman är det som tjänats in sedan förra uppdateringen (enligt totalsumman, med 1 kr marginal), eller om summan mer än halverades utan att totalsumman sjönk. Annars är den en korrigering. En saknad totalsumma räknas som oförändrad. Regeln fungerar oavsett om en korrigering också sänker totalsumman. Marginalen och halveringen är valda, inte mätta. Underlag: det riktiga månadsskiftet 2026-12-01 gav 0 kr kl. 00:06:35 med oförändrad totalsumma. Ingen riktig korrigering har setts, så felet och rättningen är bara provade med påhittade värden. Loggen visar varje sänkning och hur den tolkades. Kvar som litet eller osannolikt fel: en sänkning till högst 1 kr räknas alltid som nollställning, liksom en korrigering till under hälften som inte sänker totalsumman. Kommer korrigeringen i dygnets första uppdatering visar månadskortet summan före korrigeringen.
- **Bilens laddplan, widgeten (del av i#27, inte kontrollerad på Homey än):** kurva över planerad laddnivå, en rad per laddperiod, mål och avresetid. Läses var 10:e minut, bara läsning. Linjen mellan en periods start och slut är en uppskattning. Byggd på en enda sedd plan.

Byggt 2026-12-01, ur prioriteringslistan (inget är provat på Homey än, och de två felen bara med påhittade värden):

- **Fel: missad nollställning (i#60):** en nollställning känns igen även när månadssumman inte har sjunkit: totalsumman har då ökat med hela den nya månadssumman, och mer än månadssumman har ökat (1 kr marginal). Båda totalsummorna måste finnas. Efter mer än ett dygn utan data börjar "idag" på 0 vid nollställningen (utom den 1:a), i stället för att visa hela månaden. Det gäller också när summan har sjunkit.
- **Fel: session över nollställningen (i#61):** sessionen behåller det den tjänat in före nollställningen.
- **Okända koder och typer (i#46):** även okända statustyper och orsakskoder sparas (högst 20 per enhet). *Okända koder* visas i enheternas inställningar och finns i *Kopiera diagnostik*. En kod som appen har lärt sig tas bort vid nästa start.
- **Exempelflöden (del av j#21):** fem exempel i README, och korten *Månadsmålet nåddes* och *Bilens laddstatus ändrades* i listan. Skärmbilderna är kvar.
- **Batteriets aktivitet (i#30):** villkoret *Batteriets aktivitet är …* och kortet *Batteriet började ladda ur för Grid Rewards*. Senaste aktiviteten sparas över en omstart. Villkoret jämför koder; i#31 byggdes senare samma dag.
- **Inkopplad sedan (i#24):** ett värde på bilen, *Inkopplad/urkopplad sedan*, i stället för två där ett alltid är tomt. Det får en tid bara för en ändring som appen har sett; annars "-". En ändring under ett avbrott i anslutningen får tiden då anslutningen kom tillbaka.
- **Jämförelse med förra månaden (i#2):** i statuswidgeten från den 3:e: månaden till och med igår mot lika många dagar förra månaden (efter en kortare månad räknas på båda sidor högst så många dagar som den hade). Idag räknas inte, eftersom en del av en dag mot en hel skulle se ut som en nedgång. Månadskortet har *Notistext* som jämför hela månaderna. Båda sidor räknas ur appens dagssummor, och bara när alla dagar finns. Saknas en dag (t.ex. Homey avstängd) visas ingen jämförelse.

Byggt 2026-12-01, efter prioriteringslistan (inget är provat på Homey än, och de två felen bara med påhittade värden och fel):

- **Aktivitet uppdelad i typ och orsak (i#31):** värdena *Aktivitetstyp* och *Aktivitetens orsak* på batteriet, två tokens på de två aktivitetskorten och två villkor. Typen läses ur kodens början (Charging, Discharging, Idle), annars "-". Orsaken läses ur ord i koden (GridRewards, Price, Solar), annars *Annat*. Utan aktivitet från Tibber visas "-" och villkoren svarar nej.
- **Fel: "idag" efter ett uppehåll (i#62):** har inget kommit på mer än ett dygn börjar "idag" om från första nya summan (utom den 1:a efter en månad som slutade på 0 kr). Gränsen är ungefär ett dygn (tiden sparas på timmen när), eller att två datum skiljer. Summan finns kvar i månaden, men hamnar inte på någon dag. En dag då Homey var avstängd sparas inte alls; det gäller även en dag då appen var igång men frånkopplad (i#64, byggt senare samma dag). Att Tibber sällan är tyst länge bygger på en inspelning där det längsta glappet var 25 minuter. Kvar: ett kortare uppehåll över midnatt räknas fortfarande till den nya dagen.
- **Fel: misslyckad skrivning (i#63):** en misslyckad skrivning av ett värde loggas och resten körs. Statistik och Flow-kort körs även om något annat i uppdateringen misslyckas, och ett kort som misslyckas stoppar inte nästa. Värdet skrivs igen vid nästa ändring. Kvar (litet): går det inte att spara appens räknare och appen startar om före nästa lyckade sparning, kan samma session komma två gånger i historiken och i Flow-korten.

Byggt 2026-12-01, efter det (inget är provat på Homey än, och allt bara med påhittade värden):

- **Fel: en dag utan data sparades som 0 kr (i#64):** en dag utan en enda summa från Tibber sparas inte och får inget dagskort; *Ersättning igår* blir tom. Efter ett avbrott på ungefär ett dygn märks sista dagen före och dagen då datan kommer tillbaka som ofullständiga. Jämförelsen, *Missat idag* och *Intjänat per inkopplad timme* hoppar över dem. Veckowidgeten och CSV visar deras siffror. Antagandet att Tibber alltid skickar något under ett dygn bygger på en inspelning av ett hem.
- **Fel: väntande session efter ett avbrott (i#65):** har den väntat 3 minuter avslutas den med det den hade, innan nya siffror räknas. Samma regel som timern.
- **Valt: bilens "idag" räknas som hemmets.** En session över midnatt ger varje dag och månad sin del. Bilen får delen före midnatt vid dagsbytet, så den kommer med i bilens dag, rekord och *Intjänat per inkopplad timme*. Sessionskortet, historiken, sessionsrekorden och totalen har hela sessionen, och antalet sessioner räknas den dag sessionen avslutas, som på hemmet. Hittat på vägen: timern för avräkningen kunde köras före dagsbytet; nu byts dagen först. Sänker Tibber summan efter att bilen fått sin del, tas mellanskillnaden tillbaka från bilens månad och total; avslutade dagar står kvar, som på hemmet. Granskningen hittade det felet i första versionen. Det en pågående session tjänar efter midnatt den 1:a men före Tibbers nollställning hamnar bara i bilens total. Kvar (litet): bilens och hemmets "idag" kan ändå skilja lite efter en korrigering, när Tibbers sista betalning kommer mer än 3 minuter efter sessionen (oftast cirka 40 sekunder), och när en session slutar mellan midnatt och nollställningen.
- **Valt: regeln om halverad månadssumma är kvar.** En missad nollställning stoppar prognos, mål och månadskort en hel månad. Det omvända felet ger fel "idag" en enda dag, och ingen så stor korrigering har setts.

Byggt 2026-12-02, ur prioriteringslistan (inget är provat på Homey än, och allt bara med påhittade värden):

- **Kontrollerat: första höjningen i en session (i#67):** i den enda riktiga inspelningen (209 uppdateringar, 9 sessionsstarter) kom ingen höjning av månadssumman i samma uppdatering som en session började. Koden är därför **inte ändrad**. En sådan höjning kan också vara Tibbers sena betalning för en tidigare session, så att räkna den till den nya sessionen vore lika ofta fel. Det realistiska fallet är första uppdateringen efter ett avbrott, när sessionen började under avbrottet; det är provat i testerna för i#52.
- **Tester för nätverksstrul (i#52):** samma meddelande två gånger, en äldre månadssumma efter en nyare, omstart mellan sessionens slut och avräkningen (med och utan avräkning), avbrott under en session, och en inloggning som slutar fungera under avräkningen. Inget nytt fel hittades; alla gick igenom.
- **Vanliga frågor (i#55):** fliken *Frågor* på inställningssidan med 8 frågor, på sex språk. Visas också utan hem.
- **Inspelning från inställningssidan (i#48):** *Spela in i 24 timmar* under *Export*. Varje uppdatering anonymiseras när den kommer (`lib/anonymize.js`, delad med `tools/anonymize-recording.js`), och en uppdatering som ändå innehåller ett id, e-post, lösenord eller token tas bort och räknas. Samma JSON-rader som `tools/extract-recording.js`, så `tools/replay.js` läser dem. Högst 3 000 rader eller 400 kB; sparas högst var 2:a minut, och sluttiden överlever en omstart. Bara hemmets status spelas in, inte batteriets svar eller bilens läge. Namn som användaren gett (förutom `shortName`) kontrolleras inte. Verktyget kopierar nu bara `t`, `tz` och `status`.
- **Säkerhetskopia (i#42):** *Säkerhetskopia* under *Export*: ladda ner, kopiera, och läs in genom att klistra in eller välja fil, efter en bekräftelse. Allt som `HomeStore` sparar (historik, dagssummor, rekord, lönsamhet, orsaker, bilarnas intjäning, Tibbers månadssummor, bilens inkopplade tid). Inte med: dagens, sessionens och månadens löpande siffror, och inloggningen. Hela filen kontrolleras innan något skrivs; bara hem som finns på den här Homey läses in. En full lagring (400 dagar, 100 sessioner) är under 1 MB. Gränsen för storleken på en API-förfrågan i Homey är inte provad.
- **Lönsamhet i Flow (i#21):** villkoren *Månaden är lönsam* (netto över 0, som värdet *Lönsamt denna månad*) och *Månadens netto är över X*, och kortet *Månadens netto blev negativt* (när det går från 0 eller mer till under 0, och igen efter en ökning; en gång per månad och omstart). Kräver token. Utan token, pris eller avslutad session ger villkoren ett tydligt fel.
- **Spotpris i Flow (i#20):** villkoren *Spotpriset är under X* och *Den här timmen är bland de N billigaste idag*, och kortet *Morgondagens priser har kommit* (med lägsta, högsta och snittpris; en gång per dag, också efter omstart). Timmar jämförs med sitt snittpris, så det fungerar med kvartspriser; lika priser delar plats. Kräver token.
- **Varning vid tyst period (i#15):** kortet *Ingen session på X dagar*. Räknas från sessionens slut (eller från den sista sessionen i historiken vid en ny installation), och först när hemmet har varit tillgängligt. Körs inte medan anslutningen är nere. En tröskel som passerats medan appen var stoppad körs inte i efterhand.

Byggt 2026-12-02, ur den andra prioriteringslistan (inget är provat på Homey än, och allt bara med påhittade värden):

- **Fel: öresavrundning när två bilar delar en session (i#66):** bilarnas summor sparas nu exakta (6 decimaler) och avrundas vid visning. I ett prov med 1 000 påhittade delade sessioner à 0,01 kr fick varje bil 5,00 kr, där det förut blev 10,00 kr. Redan sparade summor ändras inte.
- **Bevakning av minnet (i#51):** appen tar ett prov av minnet varje timme. Efter 12 timmar varnas det om det lägsta av de tre senaste värdena är minst 1,5 gånger och 30 MB över det lägsta av de tre första. Varningen är en logg och en notis, högst en i veckan. Värdet står i *Kopiera diagnostik*. Gränserna är valda, inte mätta, och provet sparas inte över en omstart.
- **Kom igång-koll i parningen (i#54):** ett steg efter inloggningen som öppnar en kort anslutning och läser första uppdateringen för varje hem: bil eller batteri hittat, smart laddning eller smart läge på, och Grid Rewards aktivt. Hindrar aldrig parningen, och visar att ingen uppdatering kom på 20 sekunder. Sidan (`drivers/grid-reward/pair/checklist.html`) är **inte provad i riktig parning**; hur Homey visar en egen sida mellan inloggningen och listan av hem är inte verifierat. Hur Tibber anger "smart på" (`isSmartChargingEnabled`, `isSmartModeEnabled`) bygger på fälten i uppdateringarna; saknas de blir svaret "okänt", inte ett fel.
- **Anslutningsstatistik per dag (i#49):** fliken *Anslutning* på inställningssidan: avbrott, ovanliga koder, längsta avbrott och tid utan anslutning per dag, de senaste 60 dagarna. Tid över midnatt delas på dagarna; längsta avbrottet räknas på dagen det började. En start utan tidigare anslutning räknas inte som ett avbrott. Misslyckade försök att ansluta igen räknas inte som nya avbrott (granskningen visade att ett avbrott på tre timmar annars gav ungefär 40), och kod 1005 (appen stänger själv) räknas inte som ovanlig. Med i säkerhetskopian och i diagnostiken (7 dagar).
- **Larm vid instabil anslutning (i#43):** korten *Anslutningen till Tibber är instabil* (fler än X avbrott på en timme, en gång när antalet passeras) och *Tibber stängde anslutningen med en ovanlig kod* (alla koder utom 1000 och 1001). Räkningen börjar om vid en omstart av appen.
- **Tidslinjen utan flöden (i#11):** inställningen *Skriv sessioner i tidslinjen* på hemmet (av som standard): varje avslutad session och dagens summa skrivs i Homeys tidslinje med samma text som korten. Månadsrapporten är inte med.

Byggt 2026-12-02, ur den tredje prioriteringslistan (inget är provat på Homey än, och allt bara med påhittade värden):

- **Tyst period: flera trösklar på en gång (i#69):** efter en lång tystnad, när hemmet blir tillgängligt, körs bara flödet för det största antalet dagar som har passerat, inte alla på en gång. Tröskeln är hela dygn, så exakt en ligger inom det sista dygnet. En vanlig minut körs varje flöde vid sin tid. *Valt:* dagens beteende ("alla") var inte vad någon vill ha av en notis.
- **Laddboxens verkliga effekt (i#26):** åtgärdskortet *Laddboxens effekt är X W* på bilen. Bilens netto räknar då på den effekten i stället för på inställningen *Laddeffekt*, så länge värdet är under ett dygn gammalt. Sparas högst en gång i timmen om det inte ändras. Effekten som gällde under en viss session sparas inte: nettot räknas med det värde som finns när det räknas.
- **Nollställ räknare (i#50):** åtgärdskortet *Nollställ appens räknare* för *idag* eller *denna månad*: ersättning idag, dagens sessioner och minuter, och bilarnas och batteriernas idag eller månad börjar om från 0. Sessioner som redan finns i historiken, rekord, totalsummor och Tibbers månadssumma rörs inte. Dagens sparade summa, och månadens antal sessioner i månadsrapporten, får bara det som kommer efter nollställningen. En pågående session behåller hela sin ersättning, men bilen eller batteriet får bara det som kommer efter. Tröskelkortet "idag passerade X" kan köras igen. Granskningen hittade att det först inte var så (dagens summa, bilens dag och tröskelkorten blev fel); det är rättat och provat med påhittade värden.
- **Slumpad väntetid vid återanslutning (i#45):** upp till en fjärdedel längre väntetid vid varje nytt försök. Inte för en tid som bestämts av koden (efter ett inloggningsfel).
- **Spotpris i batteriplanen (i#34):** en streckad linje över hela höjden, från dygnets lägsta till högsta pris i planen, på inställningssidan och i widgeten, med förklaring. Bara med personlig token och minst två priser. Skalan visas inte i diagrammet; lägsta och högsta står i verktygstipset.
- **Total nytta idag (i#3):** värdet *Nytta idag* på hemmet: ersättningen idag plus batteriernas egen besparing idag. Ersättningen har redan batteriets Grid Rewards (den är Tibbers summa för hemmet), så bara besparingen *exkl.* Grid Rewards läggs till. Bilar bidrar inte. Skrivs högst var 15:e minut, och direkt vid ett dagsbyte eller när batteriet har fått nya siffror. Batteriets besparing kommer från batteriets svar var 5:e minut och kan efter midnatt vara gårdagens tills nästa svar.
- **Batteriets plan i Flow (i#29):** kortet *Batteriet är planerat att ladda/ladda ur om X minuter* (en gång, när tiden passerar X; efter en omstart minns appen bara tiden) och villkoret *Planerad laddnivå kl. H är över L %* (nästa gång klockan visar H, i dag eller i morgon). Villkoret ger ett tydligt fel när planen inte är känd.
- **Storleken på en återställning (i#68):** återställningen skickas nu i delar om 40 kB, så den beror inte på hur stor förfrågan Homey tar emot. Servern samlar delarna (högst 100, högst 3 pågående, de gamla tas bort efter 5 minuter), kontrollerar hela texten och skriver först då. Provad bara med påhittade data.

Byggt 2026-12-02, ur den fjärde prioriteringslistan (inget är provat på Homey än, och allt bara med påhittade värden):

- **Årssammanfattning (i#14):** flödeskortet *Årets Grid Rewards-sammanfattning* vid midnatt den 1 januari, med summa, sessioner, minuter, antal sparade dagar, förändring mot året före och *Notistext*. Räknas ur appens sparade dagar (400 dagar, och bara från installationen), inte ur Tibbers årssumma. Jämförelsen görs bara när båda åren är helt sparade, annars är förändringen 0 och texten har ingen jämförelse.
- **Veckosammanfattning (i#12):** *Veckans Grid Rewards-sammanfattning* vid midnatt när söndagen slutar (måndag–söndag), med jämförelse mot veckan före om alla 14 dagar är sparade och hela. *Valt:* vid midnatt efter söndagen, inte på söndagskvällen: då är dagen sparad och summan stämmer. En söndag utan data (i#64) ger ingen veckosammanfattning.
- **Session pågått i X minuter (i#19):** kortet *Sessionen har pågått ett tag*. Körs en gång per session; appen tittar en gång i minuten. Efter en omstart mitt i en session körs inget för minuter som gick medan appen var stoppad.
- **Uppdatera nu (i#10):** åtgärdskortet på hemmet. Hämtar batteriernas uppgifter och bilarnas laddplaner direkt och ansluter igen om anslutningen är nere (`reconnectNow`: en uppkopplad anslutning lämnas ifred, så en uppdatering räknas inte som ett avbrott). En gång var 30:e sekund. Efter ett inloggningsfel kommer ett fel som säger att enheten ska repareras, så att inloggningen inte upprepas. Grid Rewards-siffrorna kommer från Tibber av sig själva, så det finns inget att hämta för dem.
- **Bilens laddplan, resten (i#27):** värdet *Planerad laddning* på bilen ("Laddar 22:46–04:30", "Laddar till 04:30" när den pågår, "(+1 till)" när fler perioder följer; perioder som ligger intill varandra räknas som en) och kortet *Planerad laddning börjar om X minuter* (en gång per start; efter en omstart minns appen bara tiden). Byggt på en enda sedd plan.
- **Bästa tiderna på dygnet (i#5):** fliken på historiksidan: sessioner och ersättning per timme som sessionen slutade i, ur de senaste 100 sessionerna, i hemmets tidszon.
- **Kalendervy (i#6):** fliken *Kalender*: dagarna som rutor, en vecka per rad (måndag först), mörkare ju mer dagen gav jämfört med den bästa. Ur appens sparade dagssummor (400 dagar). En dag som inte är hel har ett streck genom summan, en dag utan sparad summa är en grå ruta.
Byggt 2026-12-02, ur den femte prioriteringslistan (inget är provat på Homey än, och allt bara med påhittade värden):

- **Valfri period (j#1):** fliken *Period* på historiksidan: två datum, och summan av de sparade dagarna mellan dem (ersättning, sessioner, tid, snitt per sparad dag), högst 400 dagar. Räknas i appen (`GET /period`, `periods.rangeSummary`). Idag tillkommer när dagen är sparad. Saknas dagar eller är de inte hela står det.
- **Milstolpar (j#3):** kortet *Totalt intjänat passerade ett belopp*. Som tröskelkorten: högsta värdet hålls, så en liten sänkning och höjning kör inte flödet två gånger. Första värdet efter en installation startar bara räkningen.
- **Semesterläge (j#6):** inställning på hemmet och kortet *Slå på eller av semesterläget* (och villkoret *Semesterläget är på*). Tystar *Ej tillgänglig i X timmar* (hem och bil), *Ingen session på X dagar* och bilens påminnelse om inkoppling. Statistiken och övriga kort går som vanligt. Vakterna räknar vidare, så inget som passerade under semestern körs efteråt. *Valt:* larmet *laddboxen och Tibber är oeniga* tystas inte (det handlar om inkoppling, inte om att något inte är tillgängligt), och en påminnelse som skulle ha kommit under semestern kommer om läget stängs av samma dag efter påminnelsetiden.
- **Uppdateringsintervall (j#10):** inställningen *Batteri: uppdateringsintervall* (2, 5 eller 10 min; annat värde blir 5). Ändringen startar om timern direkt.
- **Kompakt widget (j#12):** *Grid Rewards – en rad*: tillstånd och ersättning idag för ett hem. Förhandsbilderna är kopior av statuswidgetens och bör bytas mot riktiga.
- **Alla hem i en widget (j#13):** inställningen *Visa* på statuswidgeten (det valda hemmet eller alla hem tillsammans): summor idag och månad, antal som levererar, och en rad per hem. Hem med olika valuta summeras inte.
- **Diagram som bildtoken (j#5):** token *Diagram* (bild) på dagskortet (senaste 7 dagarna) och månadskortet (månadens dagar): ett stapeldiagram som PNG, ritat utan bibliotek (`lib/barChartPng.js`), med högsta värdet som enda text. Utan bild-API eller vid fel körs kortet utan token. Veckodiagrammet och batteriplanen är inte med. Bilden är inte provad i Homeys flöden; om Homey samlar bilder till en omstart är inte kontrollerat (inget `unregister` görs).
- **Elpriset som sammanhang (j#14):** värdet *Andel av elkostnaden som täcktes* på hemmet (med token): månadens ersättning delad med månadens elkostnad från Tibbers officiella API (`consumption`, per dag), för de dagar som har en kostnad. **Inte kontrollerat mot ett riktigt konto:** om kostnaden innehåller nätavgifter beror på abonnemanget, och frågans form bygger på Tibbers dokumentation. Kontrollera mot en faktura.

Byggt 2026-12-02, ur den åttonde prioriteringslistan (inget är provat på Homey än, och allt bara med påhittade värden):

- **Samma kontroll av slutdatum överallt (j#38):** kortet och inställningssidan använder samma kontroll (`untilProblem`): ett datum som inte är ett datum, eller som har passerat, vägras. Med läget av sparas inställningen, och ett datum som ligger kvar tas bort av minutkontrollen. Timern i `onSettings` är borta.
- **Semesterläget syns på enheten (j#39):** värdet *Semesterläge* på hemmet: Av, På eller Till och med datumet. Läggs till på hem som parades med en äldre version. Uppdateras av minutkontrollen och direkt av korten.
- **Jämför perioden med perioden före (j#40):** raden *Jämfört med dagarna just före* på Period-fliken, med lika många dagar direkt före. Bara när båda perioderna är hela; annars ingen rad.
- **Diagram för perioden (j#41):** en stapel per dag under summan på Period-fliken. En dag som inte är sparad har ingen stapel, en dag som inte är hel är ljusare.

Byggt 2026-12-02, ur en niondelista (j#11, j#19; j#21 kan jag inte bygga, skärmbilderna måste tas på din Homey). Inget är provat på Homey än, och allt bara med påhittade värden:

- **Kontroll av tidszon (j#19):** med token läses hemmets tidszon ur Tibbers officiella API (`viewer.homes.timeZone`) en gång om dygnet. Skiljer sig klockan från Homeys (jämfört vinter och sommar, så Europe/Stockholm och Europe/Oslo är samma) kommer en notis, högst en i veckan, en rad i loggen och *time zone differs* i *Kopiera diagnostik*. **Inte kontrollerat mot ett riktigt konto:** att fältet `timeZone` finns bygger på Tibbers dokumentation. Saknas det eller kommer ett fel sägs inget. Utan token görs ingen kontroll.
- **Batteriets brytpunkt (j#11):** värdet *Brytpunkt för ersättning* (kr/kWh) på batteriet, med token: de dyraste timmarna kvar i dag som batteriets energi täcker (kapacitet / 5 kW, annars en timme) minus spotpriset nu, plus slitaget. Samma regel som kostnaden för en session i nettot. Värdet tas bort när token tas bort. **Batteriets kWh är inte verifierade mot ett riktigt batteri:** värdet använder bara kapaciteten i inställningarna, inte Tibbers energisiffror, och 5 kW är ett antagande.

Byggt 2026-12-02, ur den niondelistan (#4; inget är provat på Homey än, och allt bara med påhittade värden):

- **Kontrollsida (#4):** fliken *Kontroll* på inställningssidan, ett block per hem, bara läsning. *Nya värden*: vart och ett av de nyare värdena på hemmet, bilen och batteriet visas med innehållet, som *Tomt* (väntar) eller *Används inte* (kräver token eller månadsmål). *Tidszon*: om kontrollen har körts sedan appen startade, och vad den fann (samma klocka, skiljer, inget svar, fel, eller kräver token). *Diagrambilder*: om och när en bild senast skapades, annars varför inte (inga värden, Homey saknar bildfunktionen, fel). *Kontrollerna i parningen*: vad kontrollen i parningen sade för hemmet och när, sparat på enheten. Tidszon och bilder minns bara sedan appen startade. Hem som parades före den här versionen har ingen sparad parningskontroll; det står så. Sparningen av parningskontrollen är inte provad i en riktig parning.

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

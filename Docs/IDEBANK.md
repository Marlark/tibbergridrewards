# Idébank – Tibber Grid Rewards för Homey

Samlade idéer på förbättringar. Fyll på under "Nya idéer"; de sorteras in under rätt rubrik vid nästa städning.

Idéerna har numrerats om två gånger, senast 2026-11-29 efter att prioriteringslistan byggts. `#12` är ett nuvarande nummer. `h#12` är ett nummer från serien mellan de två omnumreringarna. `g#12` är ett nummer från den äldsta serien. **Inget nummer i äldre kod är ett nuvarande nummer:** kod och commit-meddelanden före commit `b7bda5e` använder `g#`-serien, och det som kom i `b7bda5e`, `aa4d75e` och `648d717` använder `h#`-serien, även när de skriver bara `#` (se [Gamla nummer](#gamla-nummer)). Från commit `3b75ed4` används de nuvarande numren. Numren ligger sedan fast till nästa omnumrering.

**Värde:** ★ = trevligt, ★★ = bra, ★★★ = stor skillnad
**Insats:** S = timmar, M = en kväll eller två, L = större arbete

---

## Prioriterat

Den förra listan, #1, #4, #22, widgeten i #27 och batteriets driftläge är byggda (se [Klart](#klart)), men inte kontrollerade på Homey. Kontrollera dem där först: det kan hitta fel som går före allt här.

I föreslagen ordning: först det som kan ge fel siffror, sedan det som hjälper testningen, sedan nya funktioner. Beskrivningen av varje idé står under sin rubrik nedan.

| Ordning | # | Idé | Värde | Insats | Varför nu |
|---|---|---|---|---|---|
| 1 | 60 | **Fel: missad nollställning stoppar prognos och mål** | ★★ | S | Prognos och månadsmål kan bli tomma en hel månad. Bör rättas före nästa månadsskifte, 1 januari 2027. |
| 2 | 61 | **Fel: session över nollställningen tappar delen före** | ★★ | S | Sessionens summa och netto blir för låga. Gäller bara en session som pågår vid nollställningen. |
| 3 | 17 | **Testkort "Simulera session"** | ★★ | S | Notisflöden med den nya *Notistext* kan provas utan att vänta på en riktig session. |
| 4 | 46 | **Okända koder och typer synliga** | ★★ | S | Delvis byggt. Resten bör finnas innan fler börjar testa, så att deras diagnostik visar mer av det okända. |
| 5 | 56 | **Exempelflöden i README** | ★★ | S | Nya testare kommer snabbare igång. Kan visa *Notistext* och månadsmålet. Texterna går att skriva direkt; skärmbilderna måste tas på din Homey. |
| 6 | 30 | **Villkor för batteriets aktivitet** | ★★ | S | Liten insats, och den behöver inte att batteriets kWh är verifierade. |
| 7 | 24 | **Inkopplad sedan** | ★★ | S | Liten insats och syns direkt. |
| 8 | 2 | **Jämförelse med förra månaden** | ★★ | S | Passar ihop med prognosen. Dagssummorna finns redan. |

**Hör ihop:** månadsskiftet (#50, #60, #61), felsökningen (#43, #46, #48, #49; #49 ger underlag till #43), testarna (#17, #46, #56, #58; #58, testgruppen, startar du själv när en testversion kan publiceras), batteriets aktivitet (#30, #31) och batteriets kWh (provningen av kWh-kontrollen styr #33, #38 och #39–#41).

---

## Siffror och statistik

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 2 | **Jämförelse med förra månaden** | ★★ | S | "+12 % mot samma datum förra månaden" i widget och månadsrapport. Dagssummorna sparas redan i ca ett år. |
| 3 | **Total nytta idag** | ★★ | S | Grid Rewards och batteriets besparing ihop: "Idag: 16,64 kr intjänat + 3,21 kr sparat". Ett värde på hemmet och i dagssammanfattningen. **Obs:** appens *Batteribesparing* är Tibbers totalsumma, och i den ingår redan batteriets Grid Rewards. Att lägga ihop den med Grid Rewards räknar batteriets del två gånger. Använd i så fall batteriets värden *exkl. Grid Rewards* (se h#35 under Klart). |
| 60 | **Fel: missad nollställning stoppar prognos och mål** | ★★ | S | Appen ser en ny månad bara när månadssumman sjunker. Är Homey av över månadsskiftet och den nya månaden redan har passerat förra summan när appen startar, blir prognos och månadsmål tomma hela månaden. Hittat vid granskning 2026-12-01 och återskapat med påhittade värden. Fanns före rättningen av #4. Möjlig väg: jämför ökningen i månadssumman med ökningen i totalsumman. |
| 61 | **Fel: session över nollställningen tappar delen före** | ★★ | S | En session som pågår när Tibber nollställer får bara beloppet efter nollställningen. Delen som tjänades in före saknas i sessionens summa och netto. Hittat vid granskning 2026-12-01 och återskapat med påhittade värden. Fanns före rättningen av #4. |

## Historiksidan

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 5 | **Bästa tiderna på dygnet** | ★★ | M | Mönster per timme ur historiken: när sessionerna kommer och vad de ger. Visar när bilen gör mest nytta inkopplad. |
| 6 | **Kalendervy** | ★★ | M | Dagarna som rutor i ett rutnät, färgade efter ersättning. Mönster som helger, säsong och dagar utan inkopplad bil syns direkt. |
| 7 | **Valfri period** | ★ | S | Välj från- och till-datum och få summa, sessioner och tid, t.ex. för ett kvartal eller sommaren. Räknas ur dagssummorna. |
| 8 | **Räkna om med andra antaganden** | ★★ | M | Ändra slitage eller laddeffekt på historiksidan och se nettot räknas om. Kräver att energi och priser sparas per session. |

## Flow-kort och notiser

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 9 | **Milstolpar** | ★ | S | "Totalt intjänat passerade 5 000 kr". Samma logik som tröskelkorten, för totalen. |
| 10 | **Åtgärdskort "Uppdatera nu"** | ★ | S | Hämtar batteriets uppgifter direkt och återansluter om anslutningen hänger. Bra vid felsökning. |
| 11 | **Tidslinjen utan flöden** | ★★ | S | Inställning "Skriv sessioner i tidslinjen": varje avslutad session och dagens summa i Homeys tidslinje, utan egna flöden. |
| 12 | **Veckosammanfattning** | ★ | S | Flödeskort söndag kväll med veckans summa, sessioner och jämförelse med förra veckan. Samma mönster som dag och månad. |
| 13 | **Ny ersättning registrerad** | ★ | S | Trigger när `rewardCurrentMonth` ökar, med token för ökningen i kr. Risk för brus: värdet ändras vid ungefär varannan uppdatering under en session. |
| 14 | **Årssammanfattning** | ★ | S | Flödeskort 1 januari: "2026: 4 210 kr på 812 sessioner". Samma mönster som dag- och månadskorten. |
| 15 | **Varning vid tyst period** | ★★ | S | Flödeskort när hemmet varit tillgängligt men inte fått någon session på *X* dagar. Fångar att Tibber slutat skicka sessioner eller att avtalet ändrats. |
| 16 | **Diagram som bildtoken** | ★★ | M | Veckodiagrammet eller batteriplanen som bild-token i dags- och månadskorten. Kan skickas vidare med Telegram, Pushover eller e-post från ett flöde. |
| 17 | **Testkort "Simulera session"** | ★★ | S | Åtgärdskort som skickar en påhittad session (start och slut med summa) genom korten, så att notisflöden kan testas utan att vänta på en riktig session. |
| 18 | **Semesterläge** | ★ | S | Åtgärdskort och inställning som pausar larmen om att bilen eller hemmet inte är tillgängligt. Statistiken fortsätter som vanligt. |
| 19 | **Session pågått i X minuter** | ★ | S | Trigger när en pågående session passerar *X* minuter. Kan t.ex. skjuta upp diskmaskinen under långa sessioner. |
| 20 | **Spotpris i Flow** | ★★ | S | Spotpriset finns som värde men utan egna kort: "Spotpriset är under X", "Nu är en av dygnets N billigaste timmar" och "Morgondagens priser har kommit". |
| 21 | **Lönsamhet i Flow** | ★★ | S | Villkor "Lönsamt denna månad" och kort "Månadens netto blev negativt". Larm när Grid Rewards kostar mer än det ger. |

## Bilen

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 23 | **Kort för bilens laddnivå** | ★ | S | Kort som "bilen under 30 %". Laddnivån visas redan när Tibber har den (via `vehicleState`, se Klart). Räckvidd kan läggas till om Tibber skickar den: API-kartan 2026-11-29 gav 0 för båda bilarna, som Tibber inte har kontakt med (`canReadLevel: false`), så det går inte att prova på det här kontot. |
| 24 | **Inkopplad sedan** | ★★ | S | Värden "Inkopplad sedan 18:42" och "Urkopplad sedan 07:09" på bilen. Visar hur länge bilen stått utan att öppna Insights. Inkopplade timmar per dag finns redan (se #22 under Klart). |
| 25 | **Avgångstid och smart laddning från Homey** | ★★ | M | Åtgärdskort "Sätt bilens avgångstid på <dag> till 07:30" och "Slå på/av smart laddning", via samma `setVehicleSettings` som kortet för laddnivå (nycklarna `offline.vehicle.departureTimes.<dag>` och `…smartCharging.isEnabled`, med en `online.`-variant för uppkopplade bilar i Home Assistant-integrationen). Kan t.ex. följa kalendern. Måste provas mot en riktig bil. API-kartan 2026-11-29: nycklarna `offline.vehicle.departureTimes.<dag>` och `offline.vehicle.smartCharging.isEnabled` finns på bilarna. Att skriva dem är inte provat. Ändrar på Tibber-kontot, så den behöver skydd, tester och granskning, som bytet av bil på laddboxen. |
| 26 | **Laddboxens verkliga effekt** | ★★ | S | Åtgärdskort "Laddboxens effekt är X W". Bilens netto räknas då på verklig effekt i stället för på bilens inställning för laddeffekt (11 kW från början). |
| 27 | **Bilens laddplan** | ★★ | M | **Byggt** (se Klart): widgeten *Bilens laddplan*. **Kvar:** värdet "Laddar 22:46–04:30" på bilen och kort inför planerad laddning. Tibber ger planerade laddperioder med start, stopp, laddnivå före och efter, kWh, kostnad och Grid Rewards (`vehicle.charging.days.periods`). Bara det som ligger framåt finns; avslutade perioder försvinner enligt Donkie/better-tibber. Under körningen 2026-11-29 hade en av två bilar en plan. |
| 28 | **Säkrare villkor för kortet för laddnivå** | ★★ | S | Tibber har fältet `battery.canReadLevel`, som säger om Tibber kan läsa bilens laddnivå. Det kan vara ett säkrare villkor för "Sätt bilens laddnivå" än dagens kontroll av om Tibber har kontakt med bilen (`isAlive`). Bara sett som `false`, för två bilar utan kontakt. Donkie/better-tibber använder det så. |

## Batteriet

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 29 | **Batteriets plan i Flow** | ★★ | M | Ur planen som redan hämtas: trigger "Batteriet laddar/laddar ur om X minuter" och villkor "planerad laddnivå kl. 17 är över 80 %". Kan styra annan förbrukning efter batteriets plan. |
| 30 | **Villkor för batteriets aktivitet** | ★★ | S | Villkor "Batteriets aktivitet är …" med rullgardin över de kända koderna, och ett kort "Batteriet började ladda ur för Grid Rewards". Idag finns bara det generella "aktiviteten ändrades". Bestäm samtidigt om #31 ska byggas, så att korten inte behöver göras om. |
| 31 | **Aktivitet uppdelad i typ och orsak** | ★★ | S | Koderna följer ett mönster: *Charging/Discharging/Idle* + *ForGridRewards/AtLowPrice/WithSolar…*. Två värden, "Laddar/Laddar ur/Vilar" och "Grid Rewards/Pris/Sol", förenklar flöden, och en ny okänd kod hamnar ändå rätt i typ. |
| 32 | **Inställbart uppdateringsintervall** | ★ | S | Batteriets intervall i inställningarna (2, 5 eller 10 min) i stället för fasta 5 minuter. Kortare ger färskare värden, längre ger färre anrop till Tibber. |
| 33 | **Batteriets brytpunkt** | ★★ | M | Visa lägsta ersättning som lönar sig just nu, t.ex. "minst 1,90 kr/kWh", ur spotpris och slitage. Kräver att kWh-kontrollen (h#36 under Klart) har gett svar för ett riktigt batteri. |
| 34 | **Spotpris i batteriplanen** | ★★ | S | Visa priset bakom kurvan för planerad laddnivå. Då syns varför batteriet laddar eller laddar ur vid en viss tid. |

## Widgets och visning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 35 | **Kompakt widget** | ★ | S | Enradsvariant: "● Levererar · 12,40 kr idag". För små dashboards och telefonens startskärm. |
| 36 | **Alla hem i en widget** | ★ | S | Ett läge i statuswidgeten som summerar alla hem, för den som har t.ex. villa och stuga. |

## Data och integrationer

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 37 | **Elpriset som sammanhang** | ★★ | M | Spotpriset finns nu med personlig token (se Klart). Kvar: "Grid Rewards täckte 8 % av elkostnaden". API-kartan 2026-11-29: appens API ger månadens förbrukning (`consumptionAnalysisItems`) och månadens kostnad (`consumptionGizmoData.cost`) utan personlig token. Kontrollera om kostnaden innehåller nätavgifter, och om det finns värden per dag. |
| 38 | **Effektavgift i nettot** | ★★ | S | Lönsamheten är byggd (se Klart). Inställning för effektavgift: påtvingad laddning under en topptimme kan höja den, och då blir nettot för högt. |
| 39 | **Kort när sessionens netto är klart** | ★★ | S | Batteriets netto kommer några minuter efter "session slutade", så det kan inte vara en token i det kortet. Ett eget kort behövs. |
| 40 | **Säkrare när batteriets energi är slutlig** | ★★ | S | Kontrollera med `[REC-BATTERY]` hur sent Tibber skickar en kvarts energi (antagandet är två minuter). Samma värde för sista kvarten i två hämtningar vore ett säkrare tecken. Verifiera kWh-enheten först (h#36 under Klart). |
| 41 | **Netto per dygn kring midnatt** | ★★ | M | Nettot jämförs med dygnet då sessionen började: en urladdning kl. 23:30 jämförs därför med en kvällstopp som redan har varit. En session över midnatt borde delas per dygn. |
| 42 | **Säkerhetskopia av historiken** | ★★ | M | Spara en säkerhetskopia av historik, dagssummor och rekord, och läsa in den igen. CSV-export av sessioner och dagssummor finns redan (g#10 under Klart). Kvar: rekorden och inläsningen. Idag försvinner allt om appen avinstalleras eller om man byter Homey. |

## Stabilitet och felsökning

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 43 | **Larm vid instabil anslutning** | ★ | S | Flödeskort när anslutningen brutits fler än *X* gånger på en timme, eller när koden är något annat än 1000/1001. Fångar problem innan data saknas. Stängningskoden sparas redan (h#48 under Klart). |
| 44 | **HTTP som reserv** | ★★ | M | Om WebSocketen inte går att få upp på länge (t.ex. brandvägg eller proxy som stoppar WebSocket): hämta statusen via vanlig HTTP var 5:e minut. Sämre upplösning, men siffrorna fortsätter komma. |
| 45 | **Slumpad väntetid vid återanslutning** | ★ | S | Jitter på återanslutningen, så att inte alla Homeys ansluter exakt samtidigt när Tibber startar om sin server. Snällt mot Tibber och minskar risken att bli strypt. |
| 46 | **Okända koder och typer synliga** | ★★ | S | **Byggt** (h#47 under Klart): okända batteriaktiviteter, laddstatusar och statusar för smart laddning sparas, loggas och kommer med i *Kopiera diagnostik*. **Kvar:** samla också okända statustyper (`GridReward…`) och orsakskoder, och visa allt okänt i enhetens inställningar ("Okända koder: …") med tips om att rapportera det. Det varnar tidigt om att API:t ändras, och användare utan `homey app run` kan hjälpa till. |
| 47 | **Kontroll av tidszon** | ★ | S | Varning om Homeys tidszon skiljer sig från hemmets i Tibber. Fel tidszon byter dygn vid fel tid, så idag, dagssummor och rekord förskjuts. Om Tibbers API anger hemmets tidszon måste kollas. |
| 48 | **Inspelning från inställningssidan** | ★★ | M | Knapp "Spela in i 24 timmar" som sparar rådata i appen, anonymiserar den och gör den möjlig att kopiera. Användare utan `homey app run` kan då bidra med riktiga data, t.ex. andra bilar och batterier. Hänger ihop med #58. |
| 49 | **Anslutningsstatistik per dag** | ★ | S | Återanslutningar, längsta avbrott och tid utan anslutning per dag på historiksidan. Visar om ett problem är nytt eller funnits länge, och ger underlag till #43. |
| 50 | **Nollställ räknare** | ★ | S | Åtgärdskort eller inställning som nollställer dagens och månadens räknare om de blivit fel, t.ex. efter en ovanlig korrigering från Tibber. Historik och rekord lämnas orörda. |
| 51 | **Bevakning av minnet** | ★ | S | Logga appens minnesanvändning en gång i timmen och varna om den växer över tid. Homey Pro begränsar appars minne, och historik, rekord och dagssummor växer långsamt. |
| 52 | **Tester för nätverksstrul** | ★★ | M | Tester för det som är svårt att se i vardagen: anslutningen bryts mitt i en session, token går ut under avräkningen, Tibber skickar samma meddelande två gånger eller i fel ordning, Homey startas om mellan sessionens slut och avräkningen. |

## Kom igång och publicering

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|
| 53 | **Demoläge** | ★★ | M | Spelar upp en anonymiserad inspelning i stället för att ansluta till Tibber. Hjälper Athoms granskare och nya användare utan Grid Rewards att se hur appen fungerar. Inspelning och uppspelning finns redan i `tools/`. |
| 54 | **Kom igång-koll i parningen** | ★★ | M | Ett sista parningssteg med checklista: smart laddning på, bil eller batteri hittat, Grid Rewards aktivt. Fångar de vanligaste orsakerna till att inget händer. |
| 55 | **Vanliga frågor i appen** | ★★ | S | Liten FAQ på inställningssidan: varför 0 kr, varför summan ändras efter en session, vad "ej tillgänglig" betyder, hur man byter lösenord. |
| 56 | **Exempelflöden i README** | ★★ | S | Tre till fem färdiga flöden med skärmbilder: notis när en session slutar, larm när bilen inte är inkopplad, månadsbesked. README har inga exempel i dag, och listan *Flow cards* där saknar korten *Månadsmålet nåddes* och *Bilens laddstatus ändrades*. |
| 57 | **Skärmbilder till App Store** | ★★ | S | Riktiga skärmbilder av enheter, widgets och historiksidan till appens sida i Homey App Store. |
| 58 | **Testgrupp på Homey Community** | ★★ | S | Tråden finns: [community.homey.app/t/162451](https://community.homey.app/t/162451). Publicera en testversion och be om testare där. Fler hem ger fler okända koder och riktiga inspelningar, t.ex. med bilar som Tibber bara ser via laddboxen och andra batterimärken. |

---

## Nya idéer

<!-- Mall: | nr | **Namn** | ★★ | S | Kort beskrivning, varför och hur. | Nästa lediga nummer: 62. -->

| # | Idé | Värde | Insats | Anteckning |
|---|---|---|---|---|

---

## Parkerat

| # | Idé | Varför parkerad |
|---|---|---|
| 59 | **Undvik att spara lösenordet** | Utrett 2026-11-17 med `tools/inspect-login.js`. Inloggningen ger en `refreshToken`, men förnyelse mot `thewall.tibber.com/connect/token` ger `invalid_client`: den kräver Tibber-appens klienthemlighet, som bara finns på Tibbers server. Någon dokumenterad förnyelse via `app.tibber.com` finns inte. Tas upp igen om en sådan dyker upp (t.ex. i Home Assistant-integrationen). |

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
- **Bilen:** åtgärdskortet "Sätt bilens laddnivå i Tibber till … %" för bilar som Tibber inte har kontakt med (g#85). Skickas med `setVehicleSettings` och nyckeln `offline.vehicle.batteryLevel`, bara vid ändring och högst var 5:e minut. Kortet vägrar med ett tydligt meddelande om Tibber har kontakt med bilen eller inte har sagt något än. Avgångstider och smart laddning: se #25.

Byggt 2026-11-24:

- **Spotpris:** valfri personlig token (developer.tibber.com) på hemmet; dagens och morgondagens priser hämtas varje timme från Tibbers officiella API, och *Spotpris nu* visas på hemmet. Steg 1 av g#87; en felaktig token avvisas direkt i inställningarna.
- **Lönsamhet (g#87):** nettot per session, ersättning minus kostnad: laddning kostar skillnaden mot dygnets billigaste timmar, batteriets urladdning kostar vad energin hade varit värd vid dygnets dyraste timmar plus slitage, bilen räknas med uppskattad energi (minuter × laddeffekt) vid överskott och som gratis vid brist. *Netto denna månad*, *Lönsamma sessioner (%)* och *Lönsamt denna månad* på hemmet, netto och andel på bil och batteri, netto per session på historiksidan och i CSV. Inställningar för slitage och laddeffekt på bil och batteri. Kräver token; batteriets kWh är ännu inte verifierade.

Byggt 2026-11-25:

- **Lönsamhet:** rätt netto för sessioner över midnatt (g#88). Gårdagens priser sparas, och batteriets energi hämtas minst sex timmar bakåt. Batteriets netto väntar tills dess data är hämtad minst två minuter efter sessionens sista kvart, oftast cirka fem minuter. De två minuterna är ett antagande om när Tibbers siffra är slutlig. Saknas priser eller energi efter tre timmar räknas inget netto, i stället för ett för högt. Kvarten efter sessionen räknas inte längre med.

Byggt 2026-11-28 (version 0.4.0):

- **Bilen:** vilken laddbox Tibber har valt bilen på, som värde och villkor, och åtgärdskortet "Välj den här bilen på laddboxen" för när Tibber väljer fel bil. Bytet är provat mot Tibber med `tools/charger-select.js`. Själva kortet är inte provat på Homey än, och inte med två riktiga bilar.
- **Bilen:** säkrare med två eller fler bilar: tydligare varningar, en laddnivå som inte kunde skickas provas igen, och bilens inställningar visar senast skickad nivå.

Byggt 2026-11-29, före prioriteringslistan:

- **Kartlägg API:t (h#43):** `tools/api-map.js` provar fält i Tibbers app-API, bara med läsfrågor. Körd mot ett riktigt konto samma dag. Fältlistor (`__type`) gav fel, så bara de valda frågorna har svar. Resultaten står vid #3, h#7, #23, #25, h#36, #37, #27, h#66 och #28, och ledde till h#35.
- **Besparingen uppdelad (h#35):** *Batteribesparing* heter nu *… inkl. Grid Rewards* och har samma värde som förut. Batteriet visar också de två delarna för idag, veckan och månaden: besparing exkl. Grid Rewards och batteriets Grid Rewards enligt Tibber. Tibber ger ingen uppdelning i prisstyrning och sol. Inte provat på Homey än.

Byggt 2026-11-29, ur prioriteringslistan (inget är provat på Homey än):

- **Fel: gårdagens batteribesparing (h#66):** en period som Tibber skickar utan siffror visas som "-", inte 0. En period som saknas helt i svaret behåller sitt värde.
- **Kontroll av kWh (h#36):** med batteriets kapacitet i inställningarna jämförs laddnivåns ändring med Tibbers energisiffror (W, Wh eller kWh per kvart). Bara en rapport i batteriets inställningar; inga siffror ändras. Inte provad mot ett riktigt batteri.
- **Senaste fel och stängningskod (h#48):** i hemmets inställningar, och senaste batterifel i batteriets.
- **Kopiera diagnostik (h#47):** knapp på inställningssidan, under *Export*, utan namn, ID:n eller e-post. Tar med okända batteriaktiviteter och laddstatusar (del av #46).
- **Bilens laddstatus (h#29):** *Laddstatus* och *Smart laddning i Tibber* på bilen, och ett kort när laddstatusen ändras. Kända koder: `charging` (gissad, inte sedd), `not_charging`, `disconnected`.
- **Månadsöversikt (h#7):** fliken *Per månad* med Tibbers summor (högst 36 månader, delade på batteri och bil) bredvid appens. En fråga per månad; äldre månader hämtas inte om.
- **Notistext (h#11):** token i sessionskorten (hem, bil och batteri) och i dagssammanfattningen.
- **Prognos (h#1):** snittet per dag hittills, med idag som hel dag, från den 3:e. Tom tills Tibber har nollställt månaden.
- **Månadsmål (h#4):** inställning på hemmet, andel som värde, stapel i widgeten och flödeskort en gång per månad, från den 3:e.

Byggt 2026-11-30 (inte kontrollerat på Homey än):

- **Bilens inkopplingstid (#22):** *Inkopplad idag* (timmar) och *Intjänat per inkopplad timme* på bilen, båda i Insights. Per timme räknas på avslutade dagar de senaste 30 dagarna. Dagskortet har *Bilar inkopplade (h)* (summan över bilarna) och *Notistext* nämner varje bil.
- **Uppskattad missad ersättning (#1):** *Missat idag (uppskattning)* på hemmet och *Missad ersättning* i dagskortet. Timmar då **ingen** bil är inkopplad × bilarnas ersättning per timme då någon bil var tillgänglig, de senaste 14 dagarna. Hemmets status används inte, eftersom batteriet håller hemmet tillgängligt också när bilen är urkopplad. Orsaken vägs in så att bara urkopplad tid räknas. Tid då bilen är borta räknas med. Har ett hem flera bilar som kan laddas samtidigt blir siffran för låg.
- **Båda:** visas först efter minst 3 hela dagar (observerade i minst 20 timmar) och 12 timmar att räkna på. Dagskortet visar inget för en dag som observerats i mindre än 20 timmar.
- **Batteriets driftläge:** *Driftläge* på batteriet, ett kort när det ändras och ett villkor. *Smart styrning på* följer nu läget, eftersom Tibbers fält för smart läge inte följde inställningen. Åtgärdskortet "Sätt batteriets driftläge till …" ändrar inställningen på Tibber-kontot. Skrivningen är provad mot ett riktigt batteri med `tools/battery-mode.js`; själva kortet är inte kört på Homey än.

Byggt 2026-12-01:

- **Fel: "idag" kunde visa hela förra månaden (#4):** en sänkning efter midnatt den 1:a räknas som Tibbers nollställning bara om den nya månadssumman är det som tjänats in sedan förra uppdateringen (enligt totalsumman, med 1 kr marginal), eller om summan mer än halverades utan att totalsumman sjönk. Annars är den en korrigering. En saknad totalsumma räknas som oförändrad. Regeln fungerar oavsett om en korrigering också sänker totalsumman. Marginalen och halveringen är valda, inte mätta. Underlag: det riktiga månadsskiftet 2026-12-01 gav 0 kr kl. 00:06:35 med oförändrad totalsumma. Ingen riktig korrigering har setts, så felet och rättningen är bara provade med påhittade värden. Loggen visar varje sänkning och hur den tolkades. Kvar som litet eller osannolikt fel: en sänkning till högst 1 kr räknas alltid som nollställning, liksom en korrigering till under hälften som inte sänker totalsumman. Kommer korrigeringen i dygnets första uppdatering visar månadskortet summan före korrigeringen.
- **Bilens laddplan, widgeten (del av #27, inte kontrollerad på Homey än):** kurva över planerad laddnivå, en rad per laddperiod, mål och avresetid. Läses var 10:e minut, bara läsning. Linjen mellan en periods start och slut är en uppskattning. Byggd på en enda sedd plan.

---

## Gamla nummer

Idéer som var öppna eller parkerade vid omnumreringen 2026-11-29. De som har byggts sedan dess är märkta:

| Nu | Förra (h#) | Äldst (g#) |
|---|---|---|
| #1 (byggd) | h#2 | g#2 |
| #2 | h#3 | g#5 |
| #3 | h#5 | g#12 |
| #4 (byggd) | h#71 | – |
| #5 | h#6 | g#4 |
| #6 | h#8 | g#36 |
| #7 | h#9 | g#60 |
| #8 | h#10 | g#95 |
| #9 | h#12 | g#7 |
| #10 | h#13 | g#9 |
| #11 | h#14 | g#13 |
| #12 | h#15 | g#18 |
| #13 | h#16 | g#21 |
| #14 | h#17 | g#37 |
| #15 | h#18 | g#39 |
| #16 | h#19 | g#46 |
| #17 | h#20 | g#47 |
| #18 | h#21 | g#54 |
| #19 | h#22 | g#59 |
| #20 | h#23 | g#91 |
| #21 | h#24 | g#92 |
| #22 (byggd) | h#25 | g#38 |
| #23 | h#26 | g#49 |
| #24 | h#27 | g#65 |
| #25 | h#28 | g#86 |
| #26 | h#30 | g#93 |
| #27 | h#65 | – |
| #28 | h#67 | – |
| #29 | h#31 | g#14 |
| #30 | h#32 | g#25 |
| #31 | h#33 | g#26 |
| #32 | h#34 | g#50 |
| #33 | h#37 | g#94 |
| #34 | h#38 | g#96 |
| #35 | h#39 | g#42 |
| #36 | h#40 | g#53 |
| #37 | h#41 | g#19 |
| #38 | h#42 | g#87 |
| #39 | h#68 | – |
| #40 | h#69 | – |
| #41 | h#70 | – |
| #42 | h#45 | g#97 |
| #43 | h#46 | g#33 |
| #44 | h#49 | g#76 |
| #45 | h#50 | g#77 |
| #46 | h#51 | g#78 |
| #47 | h#52 | g#79 |
| #48 | h#53 | g#80 |
| #49 | h#54 | g#81 |
| #50 | h#55 | g#82 |
| #51 | h#56 | g#83 |
| #52 | h#57 | g#84 |
| #53 | h#58 | g#41 |
| #54 | h#59 | g#52 |
| #55 | h#60 | g#58 |
| #56 | h#61 | g#62 |
| #57 | h#62 | g#63 |
| #58 | h#63 | g#64 |
| #59 | h#64 | g#23 |

Byggda eller sammanslagna idéer behåller sitt h#-nummer. De som också har ett g#-nummer: h#1 (g#1), h#4 (g#11), h#7 (g#35), h#11 (g#6), h#29 (g#90), h#35 (g#55), h#36 (g#89), h#43 (g#51), h#44 (g#61), h#47 (g#40), h#48 (g#75).

Sammanslagna före första omnumreringen: g#28 ingår i #46, g#32 ingår i h#48, g#43 ingår i #29, g#70 ingår i h#11. g#34 och g#45 valdes bort. Mellan omnumreringarna slogs h#44 ihop med h#7, och h#42 delades i det som nu är #38 och #39–#41. Idéer som byggdes före första omnumreringen har kvar sina g#-nummer under [Klart](#klart).

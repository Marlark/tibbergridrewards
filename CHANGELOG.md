# Changelog

All notable changes to this app are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the app uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.8.2] – 2026-12-25

### Changed

- The flow card *The net of a session is known* of a car or battery no longer has *(this device)* in its title.
- The one-line widget has its own preview picture.
- A shorter store text, as the Homey App Store guidelines ask for.

## [0.8.1] – 2026-12-25

### Fixed

- The card *Set the car's charge level in Tibber* sends nothing when Tibber already has that level. Before, Tibber answered with an error, the flow failed, and the app tried again every 5 minutes for an hour.

## [0.8.0] – 2026-12-24

### Added

- A card for lost contact with Tibber, *No contact with Tibber for X hours*, for a failed login, a changed API or a broken connection. It belongs to the app and not to the home device, because Homey does not run flow cards on an unavailable device. It runs once per break, also during vacation mode. Not tried on Homey yet.
- A notification when the login to Tibber fails, one per Tibber account. Not tried on Homey yet.
- The overview on the history page gives the net of this month and last month as a range over battery wear, battery loss and a car's estimated energy, with advice for each car and battery. The month of the upgrade can say that there is no range yet. Not tried on Homey yet.
- The card *Monthly Grid Rewards advice* runs when the nets of the month that ended are ready, with the same advice as a text and the net with its worst and best case. Not tried on Homey yet.
- The card *The reward has fallen* runs when a day of the last 14 gave less than half of a day in the 8 weeks before, and names a likely cause. Vacation days are not counted. Not tried on Homey yet.
- The history page warns when a new backup cannot be restored. Not tried on Homey yet.
- *Copy diagnostics* says how many hours of the day *Available today* is built on. Not tried on Homey yet.

### Fixed

- Users with another currency than kronor no longer keep *kr* on the battery savings and on values added by an upgrade. Not tried on Homey yet.
- A backup with a car or battery named with < or > can be restored, also a backup made before. Not tried on Homey yet.
- *Close to the limit* counts the battery loss, as the opened session does. Not tried on Homey yet.
- Time counters no longer count old data after a restart, a repair or a lost connection, or for a car or battery that Tibber no longer reports. This includes plugged-in time and the cards that wait a number of hours. Not tried on Homey yet.

## [0.7.2] – 2026-12-22

### Fixed

- A new month no longer shows last month's figures for the net: *Profitable* and the share of sessions that paid off are empty until the month's first session has a net, and the net of a car or battery starts at 0.
- When Tibber accepts the connection but refuses the subscription, the app now waits longer between each try (up to 5 minutes) instead of trying every 5 seconds.
- *Repair* with two or more homes on the same Tibber account connects with the new password at once, instead of after up to 6 hours.

## [0.7.1] – 2026-12-18

### Added

- *Per month* on the history page says for each finished month whether the app's total matches Tibber's (a difference of up to 0.50 or 0.1 % counts as a match), or that it should be checked. The month in progress only shows the difference.
- The *Daily summary* and *Weekly summary* cards have the net of the period and its parts as tokens (*Net*, price difference, battery wear, demand charge, battery loss), and the message says them. They count only sessions that ended in the period and have saved their figures; 0 when there are none.
- The car has a setting *Tell me if the charger's meter goes silent* (off by default): one notification a day when the car is plugged in and the flow with *The charger's meter reads X kWh* has given no value for 10 minutes. *Copy diagnostics* says it in any case.
- The session list can be filtered on the reason (all, excess or shortage), together with the filter per car or battery.
- *Copy diagnostics* says when Tibber last refused to give a car's state, and why (the card *Set the car's charge level in Tibber* sends nothing while it is refused). Without ids.
- *Per day* errors from Tibber on the connection tab (*Errors* and *Lasting errors*): how many of Tibber's answers were errors, and how many came right after another error. Older days show –. Not tried on Homey yet.
- The battery shows *Stored value (rough)*: charge level × capacity × the break-even. A feeling, not an amount that can be taken out. Needs a Tibber token, a capacity and prices. Not tried on Homey yet.
- The home shows *Net forecast for the month* as a range and how far it is to plus, once 10 sessions of the month have a net. A rough estimate. Not tried on Homey yet.
- The one-line widget can show the net of the month (*Net this month (estimate)*) with the forecast under it. Not tried on Homey yet.
- A grid fee that differs between day and night: turn on *Different grid fee at night* and set the night fee and its hours. It changes the battery's loss cost and the break-even, not the share of the electricity cost. Not tried on Homey yet.
- The monthly goal can count the net instead of the reward (new setting *What the goal counts*). The card *The monthly goal was reached* has a new token *Counted*. Not tried on Homey yet.
- Each battery session in the list has a small chart of the spot price and the battery's energy per quarter, under *Net* when you open it. It is saved with sessions that end from now on; older sessions have none. Not tried on Homey yet.
- A session whose figures look wrong gets a mark in the list: a reward with no kWh discharged, or a reward per kWh far from what the battery usually gets. It still counts in every sum. Not tried on Homey yet.
- A short note on a session (up to 120 characters), with a search of the notes above the list. The note goes into the CSV and the backup. Not tried on Homey yet.
- The condition card *The latest session was weak or negative* answers from the newest session with a net, so a flow can ask without listening to the trigger. It gives an error while no session has a net. Not tried on Homey yet.
- *Monthly totals* can be exported as CSV: reward, the parts of the cost and the net for each month. Not tried on Homey yet.

### Changed

- The widgets read again every 15 minutes instead of 5 (the app tells them at every change), and also when they come back into view. The battery chart in the widget has no hover texts, which makes it smaller. Not tried on Homey yet.
- The app reads the battery's operation mode on every third poll instead of every poll, so a change of mode in Tibber can show up up to three polls later (about 15 minutes at the default 5-minute poll). The first read and a read that failed are not thinned out. Not tried on Homey yet.
- The home saves the session state at most every 5 minutes when an update touches no session. A crash can lose up to 5 minutes of the latest month figure, which the next update brings back. Not tried on Homey yet.
- The store text (the readme files in all six languages) now mentions the net of each session and why a session was weak, the car's energy from the charger's meter, five widgets (it said three), the weekly and yearly summaries, vacation mode, the backup and the recording, and that the app watches for changes to Tibber's API.
- **Record for 24 hours** keeps its lines in a file in the app's own folder, so an update is one small write instead of writing the whole recording again, and the recording can hold a whole day. The settings page now asks only for the state of the recording, not for its text, so opening the page does not load up to 2 MB. If the file cannot be used, the lines stay in the app settings as before, and nothing is lost. A recording started by an older version moves to the file.

### Fixed

- The charger meter alarm only counts a car that is charging, so a resting, plugged-in car no longer gives a false alarm each day. Not tried on Homey yet.
- The daily and weekly summary leave the net out when a session of the period still waits for its net, or when too many sessions have left the saved list, instead of showing a net that is too low. Not tried on Homey yet.
- *Per month* no longer calls the new month *days missing* just after midnight. Not tried on Homey yet.
- When the home device cannot log in to Tibber, or Tibber has changed its API, its cars and batteries now show a warning with the reason. Before, they kept their old values and looked as if they were read. The warning goes away when the home reads again. The devices stay available on purpose: Homey does not run flow cards on an unavailable device, and flows such as the charger-meter flow must go on working during an outage. A car or battery whose home device is deleted becomes unavailable and says that no home device reads it.
- The yearly summary of 1 January (also for a year that an outage hid) waits until the year's last sessions have their net (up to about 8 hours), so that its net and cost tokens count them. Before, a session that ended late on 31 December was left out.

## [0.6.0] – 2026-12-13

### Changed

- **The card *The battery's day* now runs about half an hour after midnight** (it ran just after). The day is read again from Tibber before it is finished, and has a new token, *Savings known*: *savings* is still 0 when Tibber gave none, and the token says which it is.
- During an outage the app saves the same error at most every ten minutes, and the history page is no longer sent the battery plan's points, which it did not use.
- The dashboard widgets reload less often. Each one reloads for what it shows (the home, the battery or the car), the battery only signals when what is shown has changed, and a widget is drawn again only when its content differs.

### Fixed

- The login to Tibber runs out about every three hours. That was counted as an unusual connection break and ran the flow card *Tibber closed the connection with an unusual code*. It is now a normal break, and the app logs in again at once. Code 4403 is described as *Refused (for example: login expired)*.
- A backup now holds the batteries' days, which a restore lost before. A backup made with this version cannot be restored by an older one.
- The battery's finished day stopped at the last poll before midnight, so the last quarter, and after a restart the whole evening, could be missing. The measured battery loss got 93 of the day's 96 quarters.
- A day's measured charging power could change about 46 hours later, when its readings began to drop out.
- A damaged or hand-edited backup could be restored and then stop the history page or the end of a day. It is now refused. If the history cannot be read, the page still offers export, diagnostics, backup and restore.
- When Tibber sends no list at all for a battery, the app no longer writes zeros for the day, clears the plan, runs the activity cards or drops the day's loss sample. Tested with made-up answers.
- Texts said that the daily totals reach about a year back (it is up to about two years) and that Tibber's monthly totals are fetched every 6 hours (it is about once a day).
- *Reward yesterday* could show the day before yesterday for an hour after midnight, the night after the change to summer time, if the app had restarted.
- A name or reason that starts like a formula is written with an apostrophe in the CSV export, so that a spreadsheet does not run it.
- The recording for support now hides the id and name of a kind of device that the app does not know.
- An empty charge level from a flow is refused instead of being sent as 0 %.
- The flow cards for the battery's plan no longer act on a plan that no poll has confirmed for an hour. The settings page and the widget still show it.
- The memory check never got a figure on Homey, so the warning about growing memory could not come. It now reads the app's heap another way, and the diagnostics say why if a figure cannot be read.
- An emptied *Battery wear* field counted as 0 instead of the normal 0.5.
- The notification that Tibber's API has changed could be sent twice, and a timer left from a closed connection could close the next one.

## [0.5.0] – 2026-12-07

### Fixed

- A session whose net keeps failing to be counted is let go after six hours and logged once, instead of being tried and logged at every turn.
- On the *Sessions* tab, a first answer that fails for *Recalculate the net* now shows a *Try again* button, so that the fields can still be built.

- The battery's *Charged* and *Discharged* (today, on the settings page and in the day's card) were always 0.0, and a battery session never got a net. The app looked for the quarters that have happened under a name Tibber does not use (it calls them HISTORICAL), and it read Tibber's energy figure per quarter as watts, but it is watt-hours. Checked against a real battery: the day's sum equals the inverter's own counter. The planned power was also four times too low: the *Next activity* text said 0.4 kW for 1.6 kW, and the bars in the plan curve and the widget were drawn from the wrong figures. Days already saved keep their 0.0, because they cannot be read again. Tested with a real answer from Tibber (only the energy and charge-level figures).
- Chart images made for the summary cards are unregistered when they are a day old.
- *Refresh now* no longer counts a car or battery as read when its read could not start.
- After a long break the app sent one *Weekly summary* for every Sunday of the break, almost all with 0 kr. It now sends one for the latest week that has saved days, and one *Yearly summary* for each year of the break that has saved days.
- *Refresh now*: a car or battery read less than a minute ago is kept as it is, and this is now written to the log.
- A restore of a backup is sent in parts of 40 kB, so it does not depend on how large a request Homey accepts.
- *No session for X days*: after a long quiet, when the home becomes available, only the flow for the largest number of days that has passed runs, not all of them at once.
- After a break the connection to Tibber is tried again after a random time (up to a quarter more), so that not every Homey connects at the same moment.
- Two cars sharing sessions got half an öre extra for each one, as each amount was rounded up again at every step. The amounts are now kept exact and rounded when shown. Amounts already kept stay as they are. Tested with made-up figures.
- A day on which the app got no data was saved as 0 kr and could make the comparison with last month wrong. It is no longer saved, **and such a day sends no *Daily summary* card and leaves *Reward yesterday* empty**, so a flow that expects the card every midnight is skipped. The days at the edges of a break are marked as not whole and left out of the comparison and of the cars' estimates. Tested with made-up figures.
- An ended session still waiting for Tibber's last payment could, after a break, get what was earned during it. After 3 minutes it is now closed with what it had. Tested with made-up figures.
- A car or battery got a whole session on the day and month it ended, so its "today" could be larger than the home's, and its new month could include last month's money. Each day and month now gets its own part, as on the home. Also, a session ending just before midnight could be counted before the day had changed. Tested with made-up figures.
- After more than a day without data in the middle of a month, "today" showed everything earned during the break. That sum was also saved in the daily totals and could run the today threshold card. "Today" now starts again from the first new total. The same after a month that ended on 0. Tested with made-up figures.
- If Homey failed to save a value in the middle of an update, the rest of it was skipped, so an ended session could be missing from the history, from the car's earnings and from the flow cards. A failed write is now logged and the rest runs; one failing flow card event no longer stops the next. Tested with made-up failures.
- If the app was off over Tibber's month reset and the new month had already passed the old total, the reset was missed, and the forecast and the monthly goal stayed empty for the whole month. The all-time total now shows such a reset. After more than a day without data, "today" starts from 0 at the reset instead of showing the whole month. Tested with made-up figures.
- A session running over the month reset lost what it had earned before it, so its total and net were too low. Tested with made-up figures.
- If Tibber lowered last month's total after midnight on the 1st, before resetting it, "today" could show that whole month, and the today threshold card could run. Such a drop is now told apart from the reset with the help of the all-time total. Tested with made-up figures: no real downward correction has been seen.

### Added

- **Measured battery loss** (a suggestion): the battery measures its own loss from Tibber's quarters (energy in, energy out and the change of the charge level, only quarters with a charge level at both ends) and shows it under the setting *Battery loss* as *Measured loss*, once there are at least 5 days and 20 kWh charged. It is the energy that goes missing between charged and discharged in Tibber's figures, and depends on the capacity entered; it needs Tibber's figure to be Wh (the kWh check). The app never changes the setting. Counted from when this version is installed.
- **Measured charging power** (a suggestion): from the *The charger's meter reads … kWh* card, the car keeps its charging power per day (the median of windows of at least 15 minutes and 1 kWh, so a flow that runs late does not lift it) for 14 days and shows the median of the days under the setting *Charging power* as *Measured charging power (charger)*. It is what the charger gave, so a limit in the charger shows too. The app never changes the setting.
- *Battery* tab: with *Automatic pause (test)* on *Only observe*, a table shows per day the hours the app would have paused the battery, the day's highest break-even and the reference it was compared with, and what it would do right now. Up to 14 days, counted from when the setting is on; nothing is switched.
- *Sessions* tab: a car's session now shows its energy and where the figure came from: *measured by the charger* (from the *The charger's meter reads … kWh* card), *estimated (minutes × charging power)*, or *0 kWh, the car did not charge*. Sessions saved before this show no energy row.
- **Automatic pause, first stage: observing only.** The new battery setting *Automatic pause (test)* can be set to *Only observe*. The app then compares the battery's break-even reward with what its weaker sessions gave per kWh (the lower quartile of the last 30 sessions, at least 8), with a band of 10 %, a hold time of an hour and at most six changes a day. It says when it WOULD pause or resume (a log line, the flow card *The app would pause or resume the battery*, and a line in *Copy diagnostics* with the hours it would have paused). It never changes anything on the Tibber account. It is off by default.
- **The car's energy from the charger's own meter:** the new card *The charger's meter reads X kWh* takes the charger's total energy meter (kWh) from a flow. The profit estimate of a car's session then counts the energy the charger really gave, instead of minutes × the charging power. With the default 11 kW it counted about 2.5 times too much for a car that charges at 3–4 kW, which made the car's net too low. Sessions already saved keep their figures.
- **The yearly summary has the net of the year and its parts:** five new tokens on *Yearly summary* (net, price difference, battery wear, demand charge and loss in the battery), and one more sentence in its message, for example *Net 612.00 kr after the price difference …*. They count only the sessions that saved their figures, and are 0 when there are none. It is a basis of figures for the year, not tax advice.
- **A flow card for a weak session:** *A session turned out weak or negative* runs when a session's net is known and it was negative, or kept less than a quarter of its reward. A choice on the card says if only negative sessions should run it. Tokens: net, reward, duration, the main reason (for example battery wear) and its share of the cost in per cent, so that a flow can send *−12 kr: battery wear took 80 %*.
- **The highest wear that still pays:** *Recalculate the net* now says at which battery wear the saved sessions end at a net of exactly 0, for example *Highest wear that still pays: 0.90 per kWh*. It does not depend on the wear tried in the fields.
- **The session list says why there is no net.** A session that was let go without a net keeps the reason (no spot prices for it, the battery's energy for a quarter missing or not final, the car or battery no longer known, or a calculation that kept failing), and the *Sessions* tab shows it under the session. Sessions from before this version have no saved reason and show nothing.
- **The CSV export of sessions has four more columns, last:** price difference, battery wear, demand charge and battery loss, the same split as the list shows. A session from before the parts were saved leaves them empty.
- **The break-even reward uses the battery's own discharge power** instead of a fixed 5 kW: the highest discharge power seen in the last 14 days (never below 5 kW, so a battery that is faster than 5 kW is counted with its real power; a measured value below 5 kW is not used, as it is only a lower bound). *Copy diagnostics* shows the power in use.
- **Tibber's API changes are named.** When Tibber's API loses a field or a type, the name is listed under *Unknown codes*, and so is an unknown kind in the battery's timeline. A new home setting, **Notify when Tibber changes its API** (off by default), sends one notification for each field and day.
- **Grid benefit per kWh sold** (on the home, kr/kWh, 0 = off): what the owner of your grid pays back for each kWh you sell to the grid (nätnytta; it comes on the grid bill, not from Tibber). With it set, it is taken off the electricity cost in *Share of electricity cost covered* and in the monthly text. The kWh sold are what Tibber's meter reports (`production`, checked against a real home on 2026-12-05); a home that sells nothing is counted as 0. It changes no net.
- Two new settings for what a kWh from the grid really costs. **Grid fee per kWh bought** (on the home, kr/kWh, 0 = off): what the owner of your grid takes for each kWh. Tibber's cost leaves it out, so with the fee set, *Share of electricity cost covered* and the monthly text count the kWh bought times the fee. **Battery loss** (on the battery, %, 0 = off): the share of the energy charged that never comes out of the battery. It is bought (price plus grid fee), so each charging session gets a *Battery loss* cost line, kept apart from the price difference and the wear. It is in the net, the *Profit and wear* split (own row and bar colour), the break-even (the card, the curve and the condition) and what a battery needed per kWh. A flat fee alone changes no net: it is paid both when charging now and when charging in the cheapest hours. *Recalculate the net* keeps the saved loss as it was. Sessions from before this have no loss.
- The *Sessions* tab is in three parts: *Overview*, *Sessions* and *Recalculate*. The list has its own scroll and four columns (the car or battery and the reason are under the time), an order to choose, and a star for sessions saved before the parts of the cost. The bar of each month has a text for screen readers, and the striped end shows in dark mode. The filter now also gives the figures for that car or battery. Tested with made-up figures.
- A session that falls out of the last 100 is folded into the total of its month (reward, price difference, wear, demand charge, net, discharges), kept in the backup and checked on restore. The months and *All sessions since …* no longer stop at 100 sessions.
- *Profit and wear* at the top of the *Sessions* tab: this month and all sessions as reward, price difference, wear, demand charge and net, the share the wear took, the share of sessions that paid off, the best and the worst session, and a bar per month. The net is marked as an estimate. A session shows its parts behind a fold. Each session now saves its wear and demand charge as their own figures. Tested with made-up figures.
- Each session keeps one part for each car and battery (own wear and own demand charge). *Recalculate the net* has a field for each battery's wear and each device's demand charge, and the per-kWh figures count only batteries. The profit block shows what the discharges needed per kWh, how many were close to the limit or below it, and a month in the red with a striped end. Tested with made-up figures.
- *Recalculate the net* also shows the net with no wear, what the discharges gave per kWh against what they needed, a warning for a wear of 0 or a very high one, and a calculator for the wear.
- Card *The month's reward grew by X or more*: runs when the reward of the month has grown by at least X since the card last ran for the same X. Each X used in a flow has its own sum, since Tibber updates about every other time in a session. Tested with made-up figures.
- *Recalculate the net* on the *Sessions* tab: change the battery wear or the demand charge and see the net of the saved sessions again. A session keeps the parts of its cost from this version on; older ones are left out. Tested with made-up figures.
- The *Period* tab counts a whole month that is no longer saved day by day from the monthly totals (the same totals as the yearly summary).
- Card *The net of a session is known* (on the home with the whole session, and on each car or battery with its own part): runs when the net is ready, a few minutes after *A Grid Rewards session ended*. Needs the personal token. Tested with made-up figures.
- A battery session's net now waits until each quarter has been seen with the same values in two fetches, so a quarter that Tibber changes later is not used too early. The wait is usually 5 to 10 minutes.
- Setting *Demand charge* (kr per kW, on the car and the battery, 0 = off): the cost of a charging session gets this number × the charging power. A guess, not a measurement.
- A session across midnight is split at each midnight, and each part is compared with the prices of its own day (before: the whole session against the day it began).
- One shared minute tick for the home and all cars and batteries (before: one timer for each device). A job that fails or hangs does not stop the others.
- Demo mode: log in with the user name `demo` when adding a home. The home plays made-up updates and sends nothing to Tibber.
- *Time zone check* as a value on the home (only with the personal token): "Same as Tibber", "Differs from Tibber", "Cannot be compared" or "Check failed", so it shows that the check has run. It is also on the *Check* tab. Tested with made-up figures.
- Flow cards for the battery's break-even reward: the condition *The break-even reward is below a price*, and the trigger *The break-even reward passes a price* (above or below, once for each pass; the first value after a start fires nothing). Tested with made-up figures, not tried on a real battery.
- Daily totals that fall out of the 800 saved days are folded into one total per month, so the *Yearly summary* and its comparison with the year before still have the older years. The backup holds these months. Tested with made-up figures.
- *Period* tab: a second period can be chosen to compare with (button *Same dates last year*). The two are compared per saved day, since they may differ in length. A period can now be up to 800 days (it was 400, although the app saves 800).
- The battery plan on the settings page and in the widget has a dotted line for the break-even reward of each hour left of the day (only with the personal token).
- A *Check* tab on the settings page shows what the newest features have done: which new values have content, whether the time zone check ran and what it found, whether chart pictures were made, and what the checks in the pairing said. Read-only. Not tried on a real Homey.
- A warning (a notification, at most once a week) when Homey's time zone is not the home's in Tibber. Needs the personal token.
- The battery shows *Break-even reward*: the lowest reward per kWh that pays off now, from the spot prices, the capacity and the wear. Needs the personal token.
- The home shows *Vacation mode*: off, on, or its last day.
- The *Period* tab compares the period with the same number of days just before it (when both are whole) and draws a bar for each day.
- *Monthly summary*: the notification text says how much of the electricity cost Grid Rewards covered (needs the personal token and a known cost; the cost is without the grid fee, so the share is of the electricity bought from Tibber, not of the whole bill).
- The action card *Turn vacation mode on until …* (with the last day). *Turn vacation mode on or off* is as before.
- The *Period* tab can copy the CSV as text, and export the sessions of the period as well as the days.
- The history tab *Period* has ready-made periods (last 30 days, this month, last month, this year) and a button that downloads the days of the chosen period as CSV.
- Vacation mode can have a last day: the setting *Last day of the vacation*, or the new field on the card. The mode turns itself off after that day.
- The image token *Chart* on *Weekly summary* (the 7 days) and *Yearly summary* (one bar per month).
- The one-line widget has the setting *Show*: today, this month or the running session.
- The cards *Weekly summary* (when Sunday ends, with the change from the week before) and *Yearly summary* (1 January, from the days the app has saved), both with a notification text.
- The card *The session has lasted X minutes*, which runs once per session.
- The action card *Refresh now* (home): reads the batteries and the cars' charging plans from Tibber at once, and connects again if the connection is down. Once every 30 seconds.
- The car shows its next planned charging (*Planned charging*, e.g. "Charging 22:46–04:30"), and the card *Planned charging starts in X minutes*.
- Two tabs on the history page: *Best times of the day* (sessions and reward by the hour a session ended in) and *Calendar* (the days as squares, darker the more they earned).
- **Benefit today** on the home: the reward today plus what the home's batteries saved on their own today (without their Grid Rewards, which are in the reward already). Written at most every 15 minutes.
- The battery's plan in Flow: the card *The battery is planned to charge/discharge in X minutes* and the condition *The planned charge level at … o'clock is above …*.
- The spot price as a dashed line over the battery's planned charge level, on the settings page and in the widget (with a personal token).
- The card *Reset the app's counters* (today or this month): the app's figures start from 0, e.g. after an unusual correction from Tibber. The saved total of today then only has what comes after. Sessions already in the history, records and Tibber's month total are not touched.
- The card *The charger's power is … W*, for a car: the profit estimate then uses it instead of the setting, for as long as it is less than a day old.
- **Connection per day** on the history page (tab *Connection*): breaks, how many closed with an unusual code, the longest break and the time without a connection. Kept for 60 days, and in the backup.
- Flow cards for the connection: *The connection to Tibber is unstable* (more than X breaks in an hour) and *Tibber closed the connection with an unusual code* (not 1000 or 1001).
- The setting *Write sessions in the timeline*: each ended session and each day's total in Homey's timeline, without any flows. Off by default.
- A **checklist in the pairing**: smart charging or smart mode on, a car or battery found, and Grid Rewards active, read from the first update from Tibber. It never stops the pairing.
- The app takes a sample of its memory once an hour. It is in *Copy diagnostics*, and you get one notification (at most one a week) if it keeps growing.
- **Flow cards for the spot price:** *Spot price is below X*, *This hour is among the N cheapest hours today* and *Tomorrow's spot prices have arrived* (with lowest, highest and average price). They need the personal token.
- **Flow cards for profitability:** *This month is profitable*, *This month's net is above X* and *This month's net turned negative*. They need the personal token. The net is an estimate.
- *No session for X days*: runs when the home has been available but no session has come for that long.
- The settings page has a tab with the most common questions, a **backup** of the history (download, copy, restore) and **Record for 24 hours**, which keeps anonymised updates from Tibber to send to the developer.
- Tests for network trouble: the same message twice, a figure that arrives late, a restart before the settlement, a break in the connection during a session and a login that stops working during the settlement.
- The battery's activity in two parts, *Activity type* and *Activity reason*: as values, as tokens on the two activity cards and as two new conditions.
- Battery flow cards: the condition *The battery's activity is …* and the card *The battery started discharging for Grid Rewards*. The last activity is kept over a restart, so a change made while the app was off also runs the activity cards.
- Cars show *Plugged in or out since*. It has a time only for a change the app saw happen.
- The status widget compares the month so far with the same days last month, and the *Monthly summary* card has a *Notification text* token that compares the two whole months. Only when every one of those days is saved.
- Unknown Grid Rewards status types and reason codes are kept too, and each device's settings list its *Unknown codes*.
- Example flows in the README, and the two flow cards that its list lacked.
- A tab **Period** on the history page: choose two dates and see the reward, sessions, time and average per day of the saved days between them. Up to 800 days; today is added when the day has ended.
- The card *Total reward passed an amount* (a milestone such as 5 000), run once when the total passes the amount.
- **Vacation mode**: a setting on the home and the cards *Turn vacation mode on or off* and *Vacation mode is on*. While it is on, *Unavailable for X hours* (home and car), *No session for X days* and the car's plug-in reminder do not run. Statistics and all other cards go on as before.
- The battery's refresh interval is a setting (2, 5 or 10 minutes; 5 as before).
- A widget **Grid Rewards – one line** (state and today's reward), and a setting on the status widget to show **all homes together** (sums, and a row for each home; no sums over different currencies).
- An image token **Chart** on *Daily summary* (the last 7 days) and *Monthly summary* (every day of the month): a bar chart as a picture that a flow can send on. Left out when Homey cannot make the picture.
- *Share of electricity cost covered* on the home (with a personal token): this month's reward divided by this month's electricity cost from Tibber, for the days Tibber has a cost for. Tibber's cost is without the grid fee (checked against an invoice), so the share is of the electricity bought from Tibber, not of the whole bill.
- Dashboard widget *Grid Rewards – car charging plan*: the car's planned charge level as a curve, each charging period with levels, kWh and cost, the target level and the departure time. Read from the unofficial API every 10 minutes and shortly after the car is plugged in or out (read only). The line between a period's start and end is an estimate. Built from one observed plan.
- Cars show *Plugged in today* (hours, with Insights) and *Earned per plugged-in hour*, from the ended days of the last 30.
- The home shows *Missed today (estimate)*: today's hours with no car plugged in × what the cars earned per hour in which a car was available (last 14 days). Both estimates need at least 3 full days and 12 hours to count from.
- The daily summary card has the tokens *Cars plugged in (h)* and *Missed reward, estimate* (0 when not known), and its *Notification text* names them.
- Flow card *Set the battery's operation mode to …* (battery). **It changes the setting in your Tibber account**: *Standard* turns smart control off. The modes are the ones Tibber allows for the battery. It refuses while the battery delivers and, when smart control is on, while it works or stands by for Grid Rewards or its activity is unknown. At most one change per 5 minutes; it succeeds only when the new mode can be read, and never tries again on its own. Tried against one battery.
- The battery shows its *Operation mode* in Tibber (for example *Standard* or *Smart – earnings*), with the flow card *The battery's operation mode changed* and the condition *The battery's operation mode is …*. Checked every 5 minutes.
- Monthly forecast on the home (*Forecast this month*), from the average per day so far with today counted as a whole day. It starts on the 3rd, and is empty at the change of month until Tibber has reset its month figure. Shown in the widget too.
- Optional monthly goal (home settings): the value *Share of monthly goal* (%), a progress bar in the widget and the flow card *The monthly goal was reached* (once a month; not for a goal that is already passed when you set it). Like the forecast, it starts on the 3rd.
- A history page tab *Per month*: Tibber's own totals per month, split on battery and car, also from before the app was installed (at most 36 months), beside the app's totals. Fetched in the background through the unofficial API (read only). Months where the app lacks days are marked with *.
- A *Notification text* token on the session cards (home, car and battery) and on the daily summary, with the car or battery that delivered.
- Cars show *Charging status* and *Smart charging in Tibber*, with a flow card when the charging status changes.
- Home settings show the latest error and why the connection was last closed; battery settings show the latest battery error.
- *Copy diagnostics* on the app settings page (tab Export): app and Homey version, connection status, latest errors and codes the app does not know, without names, ids or e-mail addresses.
- Check of the battery's energy unit: enter the battery's capacity in its settings, and the app compares how the charge level moved with Tibber's energy figures and says which unit fits. It changes no figures. Not yet tried with a real battery.
- Batteries show the two parts of the savings for today, this week and this month: *savings excl. Grid Rewards*, and the *battery's Grid Rewards* as Tibber counts them (incl. VAT). The Grid Rewards part comes from Tibber and can differ from what the app itself has added up for the battery under *Earned*.

### Changed

- *Battery savings* is now called *Battery savings … incl. Grid Rewards*. The value is the same as before: Tibber's total, which has always included the battery's Grid Rewards, so do not add it to the Grid Rewards earnings. The widget, the history page and the *savings* token of *The battery's day* say so too.

### Fixed

- The battery's *Smart control on* did not change when smart control was turned off or on in the Tibber app, so its flow cards and condition did not react. It now comes from the operation mode (off is *Standard*), checked every 5 minutes. Until a mode has been read, it works as before. The car is not changed.
- Battery savings for today could show yesterday's figure: when Tibber sends a period without figures, the app now shows `-` (also for week and month).

## [0.4.0] – 2026-11-28

### Added

- Cars show *Selected on charger*: the name of the home's charger where Tibber has this car selected, or `-`. It is the car Tibber plans charging for there, and does not by itself mean that the car is plugged in. Read every 5 minutes and shortly after a car is plugged in or out. Only the action card below changes which car is selected.
- Condition card *The car is / is not selected on a charger*, which asks Tibber when the flow runs.
- Action card *Select this car on the charger*, for homes where Tibber picks the wrong car. It changes a setting on the Tibber account through the unofficial API; the saved default car is not changed. It reads the charger back and fails the flow if the car does not become selected, and does not try again later. It sends nothing when the car is already selected, and is refused during a Grid Rewards delivery, for 60 seconds after another car was selected on a charger of the home, and after 6 changes in an hour.
- The car settings show the last charge level sent to Tibber and when it was sent.

### Changed

- Cars or batteries that would get the same name when you add them get the home name, or the end of their Tibber id, added to the name.

### Fixed

- When Tibber rejects or ends the state of one car, that car now shows a warning, and the charge level card says why it refuses. The app asks Tibber again after 5 minutes and then less often, up to once an hour, so a temporary error at Tibber passes by itself. Before, it asked you to try again in a minute, or used an old value.
- A charge level waiting for the 5 minute limit is sent only if Tibber still has no contact with the car. A level that cannot be sent is tried again every 5 minutes for up to an hour, with a warning, and it survives an app restart.
- Two calls at the same time for one car no longer send two requests at once.
- A car followed by two homes on the same account is followed until both have removed it.

## [0.3.0] – 2026-11-26

### Added

- Tabs on the history page: sessions, per day, per reason, records, battery and export. The page opens on the tab you used last.
- Dark mode on the history page: automatic, light or dark, chosen at the top of the page.
- The car's own state from Tibber: *Charge level (Tibber)* in % when Tibber knows it, and *Tibber reaches the car*, which tells whether Tibber has contact with the car's cloud or only sees it through the charger. Followed on the same WebSocket; if Tibber rejects it, only the car's values are skipped and Grid Rewards is not affected. During `homey app run` the state is logged as `[REC-VEHICLE]`.
- Action card *Set the car's charge level in Tibber to … %*, for a car Tibber has no contact with (*Tibber reaches the car*: no), so that Tibber can plan its charging, e.g. from the battery level in your car's own Homey app. It is sent only when it changes and at most every 5 minutes; for a car Tibber reaches, the card refuses with a clear message.
- Optional personal Tibber token (from developer.tibber.com) on the home device: today's and tomorrow's spot prices are fetched every hour from Tibber's official API, and *Spot price now* is shown on the home. A token Tibber does not accept is refused when you save it. This is the basis for estimating whether a session paid off.
- Did the sessions pay off? With a token, every session gets an estimated **net**: its reward minus what it cost by the spot price. Charging costs the difference to the day's cheapest hours (network fee and tax are paid whenever you charge); discharging the battery costs what the energy would have been worth at the day's dearest hours, plus wear; the car is estimated as minutes × its charging power at excess, and as free at shortage, when Tibber only pauses its charging. Shown as *Net this month*, *Sessions that paid off (%)* and *Paid off this month* on the home, net and share on the car and battery, and net per session on the history page and in the CSV export. Wear (kr/kWh) and the car's charging power are settings on the car and battery. The battery's energy is not yet verified against a real battery.

### Changed

- New App Store tagline, driver images and widget previews.

### Fixed

- The net of a session across midnight was too high or missing: the prices and the battery's energy from before midnight were lost. Yesterday's prices are now kept, and the battery's energy is fetched at least six hours back. A battery session's net waits until the battery's data has been fetched at least 2 minutes after the session's last quarter, usually about 5 minutes; the 2 minutes are an assumption about when Tibber's figure is final. If prices or energy are still missing after three hours, the session gets no net instead of one that is too high. The quarter after a session, which ends a few seconds into it, is no longer counted.
- The battery's next planned activity never shows a forecast that has already passed.

## [0.2.0] – 2026-11-21

### Added

- A link to the app’s topic on the Homey Community forum.
- The app settings page shows each battery's planned charge level as a curve, with planned charging and discharging per quarter, until the end of tomorrow (Tibber's forecast, updated every 5 minutes).
- Dashboard widget *Grid Rewards – battery plan* with the same curve and the current charge level.
- What the car and the battery have earned: *Earned today*, *this month* and *in total* on each car/battery device, live during a session, and the flow card *A Grid Rewards session ended* with the device's share. Tibber only reports the home's total, so each session is credited to the device that delivered during it (split evenly if both did). On a real day: battery 14.91 kr + car 1.73 kr = the home's 16.64 kr.
- *Reward yesterday* on the home: set at midnight and unchanged all day, so Insights shows each day's total as one step.
- *Session (estimate)* on the home during a session: what Tibber has reported, or the minutes so far × the usual reward per minute for that reason if that is more (Tibber reports with a delay).
- The time of the last update from Tibber in the status widget, and optionally (setting *Show "Updated" on the device*) as a value on the home. It is off by default because it is written on every update.
- The history page shows sessions and reward per reason (excess, shortage, other) for this and last month, and for each session how much Tibber's settlement added after it ended and when (e.g. "+0.10 kr · 40 s"). The CSV export of sessions has a *Settlement* column.
- Plug-in reminder for the car: in the car's settings, a notification once a day at a chosen time if the car is not plugged in, and the flow card *Reminder: the car is not plugged in*.
- Check against the charger: report what your charger or car app says with the action card *The charger says the car is …*. If it says plugged in but Tibber sees no car for 10 minutes, the car shows a warning and the card *The charger and Tibber disagree* runs. Tibber's link to the car has then probably dropped.
- The battery's day: hours charging or discharging for Grid Rewards, price control and solar today, and energy charged and discharged today, on the battery and in Insights; the card *The battery's day* after midnight; and a table on the history page. The energy assumes Tibber reports average power (W) per quarter, which is not yet verified against a real battery.
- During `homey app run` the battery's response is logged as a `[REC-BATTERY]` line; extract it with `node tools/extract-recording.js --battery run.log`.
- On the car and the battery: sessions and delivery time today and this month, and its share (%) of what the cars and batteries earned this month.
- *Available today* (%) on the home, the car and the battery: the part of the day it was available for Grid Rewards or delivering, logged to Insights. Only time Homey actually observed counts.
- Records: best day, best session and longest session, for the home and for each car and battery, with the flow card *A new record was set*. Existing history gives the starting records, so updating does not fire the card.
- The history page shows which car or battery delivered in each session, with a filter per device, and the records. The CSV export of sessions has a *Device* column.
- Cars and batteries get their own icon when they are added (devices added earlier keep theirs).
- Export of the sessions or the daily totals as CSV from the app settings page, to download or copy. English uses commas and a decimal point; the other languages use semicolons and a decimal comma, as spreadsheets in those countries expect.
- Translations for more battery activities seen on a real battery: charging at a low price, discharging at a high price, and discharging before expected solar power.
- Flow cards *smart control was turned off* and *turned on or off*, and the condition *smart control is on*, for car and battery.
- Dashboard widget *Grid Rewards – last 7 days* with a bar per day.
- Daily totals are saved per home (about a year).

### Changed

- The dashboard widgets update as soon as something changes, instead of polling every 30–60 seconds; they still reload every 5 minutes in case an update is missed.
- Fewer writes: the battery and car keep "available today" in their store once an hour instead of every 15 minutes, and "Updated" is only written when turned on.
- Internal: what the app keeps per home (history, daily totals, records, reasons, car/battery earnings) moved to its own class, devices are looked up in one place, and date formatters are reused (the day key is computed about 6 times faster).
- Homes on the same Tibber account share one login and one WebSocket (a subscription per home) instead of one each. Repairing one home also gives the others on the account the new password.
- Battery details are fetched about 10 seconds after a Grid Rewards status change (at most once a minute), instead of waiting up to 5 minutes. The battery's activity now follows a session straight away.
- A battery warning is only shown after three failed polls in a row (about 15 minutes). Short outages at Tibber ("Circuit breaker open") are logged but no longer flash a warning. A changed API is still shown at once.

### Fixed

- The session history is kept per Tibber home in the app settings, so it survives removing and adding the home device. History from older versions is moved automatically.

## [0.1.1] – 2026-11-18

### Changed

- The developer setting *Record raw data* is removed. Raw Tibber updates are now only recorded during `homey app run`, never in a published app.

## [0.1.0] – 2026-11-18

First version.

### Added

- Real-time Grid Rewards status per Tibber home via the GraphQL subscription `gridRewardStatus`.
- Capabilities with Insights: status, session active, reason, current session, reward today, this month and all time.
- Flow cards: *status changed*, *session started*, *session ended* (reward and duration) and the condition *a session is / is not active*.
- Pairing with Tibber e-mail and password, one device per home.
- Repair flow for entering new credentials. The app checks that the account still has access to the device's home.
- Day and session counters stored per device. Day rollover uses Homey's time zone and works even if Homey was off at midnight.
- Month rollover detection that tells a new month apart from a downward correction, and still detects a late reset from Tibber.
- Reconnects with exponential backoff (5 s → 5 min), a client ping every minute and a 3-minute watchdog.
- Login is retried only every 6 hours after a wrong password, to avoid locking the Tibber account.
- Developer setting *Record raw data*, plus `tools/extract-recording.js` and `tools/replay.js` for replaying real Tibber data through the app logic. The extractor reads logs saved by Windows PowerShell (UTF-16).
- *Session ended* waits for Tibber’s settlement of the last quarter (at most 3 min), so the reward is complete. Verified against a real 23-hour recording (`test/fixtures/real-2026-11-17.jsonl`, anonymised).
- Car and battery as separate devices (status, reason, plugged in, smart control), fed by the home device. Flow cards: status changed, car plugged in/unplugged; conditions: car plugged in, Grid Rewards available.
- Daily summary Flow card at midnight: reward, number of sessions, delivery time and date.
- Translated reasons (English and Swedish) and a stable *reason code* token for flows.
- Detection of API changes from Tibber: the device becomes unavailable with a message, one notification is sent, and the app retries every hour. A rejected subscription now always leads to a reconnect.
- Statistics: last session, sessions and delivery time today, sessions this month (with Insights). Existing devices get the new capabilities automatically.
- Home battery details, polled every 5 minutes with the same query as the HA integration: savings today/week/month, current activity, next planned charge/discharge, and a Flow card when the activity changes.
- Dashboard widget showing status, today, month, session, statistics and battery.
- `tools/inspect-login.js` shows what Tibber's login returns (field names and token lifetime, never values).
- `compatibility` raised to `>=12.3.0` (required for the widget; the code also needs Node 18+).
- Flow card *unavailable for X hours* (home and car/battery), runs once per period; condition *status is …* with a dropdown.
- Session history: the last 100 sessions per home with reason, and totals per day, on the app's settings page.
- Connection status, last update, connected since and reconnects in the home device's settings.
- Flow cards *reward today / this month passed X* (once per day/month) and condition *reward today is above X*.
- Monthly summary Flow card when a new month starts: reward, sessions, delivery time, month.
- When the home is unavailable, the reason from the car/battery (e.g. *No car plugged in*) is shown on the home and in the widget.
- Currency from Tibber (kr / €) on all money values, battery savings, widget and history.
- Fewer writes to Homey: values and stored state are only written when they change. On a real day the home device went from 1 502 to 404 capability writes and from 209 to 95 store writes.
- Tests for the device and driver with a stub of the `homey` module, and GitHub Actions CI running the tests and `homey app validate`.
- Original icon and images.
- Translations: English, Swedish, Norwegian, Danish, German and Dutch. Dates and times follow Homey's language.

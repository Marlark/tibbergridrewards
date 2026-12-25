# Tibber Grid Rewards for Homey

[![CI](https://github.com/Marlark/tibbergridrewards/actions/workflows/ci.yml/badge.svg)](https://github.com/Marlark/tibbergridrewards/actions/workflows/ci.yml)

<img src="assets/images/large.png" alt="Tibber Grid Rewards" width="320" align="right">

Follow your [Tibber Grid Rewards](https://tibber.com) in [Homey](https://homey.app) in real time: what you earn per session, day and month, why your home is or isn't available, and what your car and home battery are doing.

> **Unofficial.** This app is not made, endorsed or supported by Tibber. It uses Tibber's undocumented app API, which can change at any time.

## Features

- **Live status** of Grid Rewards for each home: available, delivering or unavailable, with the reason (e.g. *Excess power in the grid*, *No car plugged in*).
- **Earnings** for the current session (with an estimate while it runs), today, yesterday, this month and all time, logged to Insights.
- **Statistics**: last session, sessions and delivery time today, sessions this month, how much of the day the home was available, and records (best day, best session, longest session). The status widget also compares the month so far with the same days last month.
- **Car and home battery** as their own devices, each with what it earned (today, this month, in total), its sessions, its share of the month, how much of the day it was available, and its records.
  - **Car**: plugged in (and since when), smart charging, its charge level and whether Tibber reaches it, a daily plug-in reminder, and a check against your charger that warns when Tibber has lost contact with the car.
  - **Battery**: savings (in total, and split into the part from Grid Rewards and the rest), current activity, next planned charge or discharge, the planned charge level until the end of tomorrow, and its day: hours for Grid Rewards, price and solar, and energy in and out.
- **Flow cards** for sessions, daily and monthly summaries, amounts passed, records, long unavailability, the car's plug-in state and the battery's day.
- **Five dashboard widgets**: status (one home, or all homes together), a single line, the last 7 days, the battery plan and the car's charging plan. They update as soon as something changes.
- **History page** in the app settings, with a tab per section: every session with its reason, device and Tibber's settlement, totals per day and per reason, records, the battery's plan and days, CSV export, a backup, a 24-hour recording, the connection per day and the most common questions, in light or dark mode. It is kept even if you remove and add the home again.
- **Six languages**: English, Swedish, Norwegian, Danish, German and Dutch.

## Requirements

- Homey Pro with firmware **12.3** or later.
- A Tibber account with Grid Rewards. You log in with your Tibber e-mail and password.

## Installation

Install the app from the [Homey App Store](https://homey.app/a/io.github.marlark.tibbergridrewards/). There is also a [test version](https://homey.app/a/io.github.marlark.tibbergridrewards/test/), which can be newer and is less tried.

To install it from source instead, you need [Node.js](https://nodejs.org) and the [Homey CLI](https://apps.developer.homey.app/the-basics/getting-started/homey-cli):

```bash
npm install --global homey
git clone https://github.com/Marlark/tibbergridrewards.git
cd tibbergridrewards
npm install
homey app install     # or: homey app run, to see the log while it runs
```

## Setup

1. **Add your home:** *Devices → + → Tibber Grid Rewards → Grid Rewards*. Log in with your Tibber e-mail and password and pick the home(s).
2. **Add your car and battery (optional):** *Grid Rewards → Car / battery (Grid Rewards)*. The list shows what your home device has received from Tibber, so add the home first.
3. **Add a widget (optional):** edit a dashboard, add *Grid Rewards* (status) or *Grid Rewards – last 7 days* (a bar per day) and pick the home, or *Grid Rewards – battery plan* (the planned charge level until the end of tomorrow) and pick the battery, or *Grid Rewards – car charging plan* and pick the car. The car's widget shows when Tibber plans to charge, from and to which level, the energy and cost Tibber states, the target level and the departure time. Tibber gives only each period's start and end, so the straight line between them is an estimate. If Tibber does not reach the car, the start level is the one Tibber has, which may be the one you sent with *Set the car's charge level in Tibber*. The plan is read every 10 minutes and shortly after the car is plugged in or out (read only). The widget says so when the last read failed or is more than 25 minutes old. Built from one observed plan.
4. **Set up the car (optional):** in the car's settings, turn on the plug-in reminder and pick a time. For the charger check, make a flow with your charger's or car's own card (e.g. *car connected* / *car disconnected*) and the action card *The charger says the car is plugged in / unplugged*.
5. **See the history:** *Settings → Apps → Tibber Grid Rewards* shows, per home, the last 100 sessions (with reason, device and settlement, filterable per car or battery), totals per day and per reason, and records. For each battery it shows the planned charge level and its days. Sessions and daily totals can be downloaded or copied as CSV. Everything is kept per Tibber home in the app, so removing and adding the home device again does not lose it.

If your Tibber password changes, open the home device and choose **Repair** to enter the new one.

**Demo:** to see how the app works without a Grid Rewards home, log in with the user name `demo` (any password). The home then plays made-up updates, one every 30 seconds and a session about once an hour, with a car and a battery, and nothing is sent to Tibber. A demo home has no token, no prices and no connection to read the battery from, so the values that need them stay empty. That includes the net of a session: the demo shows no nets.

## Devices and values

### Home

| Value | Meaning | Insights |
|---|---|:---:|
| Grid Rewards status | Available, delivering, unavailable or unknown | |
| Session active | A session is in progress | ✔ |
| Reason | Why, e.g. *Excess power in the grid*. When the home is unavailable, the car's or battery's reason is shown too. | |
| Current session | Earned in the session in progress, as reported by Tibber | ✔ |
| Session (estimate) | During a session: Tibber's figure, or the minutes so far × the usual reward per minute for that reason if that is more (Tibber reports with a delay) | ✔ |
| Reward today / this month | This month comes straight from Tibber | ✔ |
| Reward yesterday | Set at midnight and unchanged all day, so Insights shows each day's total as one step | ✔ |
| Total reward | All time | ✔ |
| Last session | Earned in the last finished session | ✔ |
| Sessions today / this month | Number of finished sessions | ✔ |
| Delivery time today | Minutes delivered today | ✔ |
| Available today | Part of the day (%) the home was available or delivering, of the time Homey observed | ✔ |
| Missed today (estimate) | About what today's time with **no car plugged in** cost, see [What plugging in is worth](#what-plugging-in-is-worth) | ✔ |
| Spot price now | Only with a personal token (device settings, *Spot price*): the spot price per kWh from Tibber's official API | ✔ |
| Net this month (estimate) · Sessions that paid off (%) · Paid off this month | Only with a token: the sessions' reward minus what they cost, see [Did the sessions pay off?](#did-the-sessions-pay-off) | ✔ |
| Updated | Time of the last update from Tibber. Only when turned on in the device settings, because it is written on every update | |

**Vacation mode** (a setting on the home, or the card *Turn vacation mode on or off*) pauses the alarms about a home or car that is not available: *Unavailable for X hours*, *No session for X days* and the car's plug-in reminder. The card *The reward has fallen* also pauses, and the days of a vacation are not counted in it. The statistics and all other cards go on. A threshold that passes during the vacation does not run afterwards.

The *Daily summary* and *Monthly summary* cards have a **Chart** image token: a bar chart of the last 7 days or of the month, which a flow can send with a message app. **Share of electricity cost covered** (with a personal token) divides this month's reward by Tibber's electricity cost for the same days. That cost is without the grid fee (nätavgift), as checked against a real invoice, so the share is of the electricity bought from Tibber and not of the whole bill, unless you set *Grid fee per kWh bought* on the home.

The status widget compares **this month with the same days last month** (e.g. *+12 %*), from the 3rd. Today is left out. Both months get as many days: after a shorter month, no more than it had. It is only shown when the app has saved every one of those days in both months, and each of them is whole. The *Monthly summary* card's *Notification text* compares the two whole months in the same way.

The device settings also show **unknown codes** (see [Translations](#translations)) and the **connection status**: connected, reconnecting, login failed or *Tibber has changed its API*, the last update from Tibber and the number of reconnects.

### Car and battery

| Value | Car | Battery | Insights |
|---|:---:|:---:|:---:|
| Grid Rewards status and reason | ✔ | ✔ | |
| Earned today / this month / in total | ✔ | ✔ | ✔ |
| Share of what the car and battery earned this month (%) | ✔ | ✔ | ✔ |
| Sessions today / this month, delivery time today | ✔ | ✔ | ✔ |
| Available today (%) | ✔ | ✔ | ✔ |
| Net this month (estimate) and sessions that paid off (%), with a token on the home | ✔ | ✔ | ✔ |
| Smart control on | ✔ | ✔ | ✔ |
| Plugged in | ✔ | | ✔ |
| Plugged in or out since, e.g. *Unplugged since 07:09*. Only for a change the app saw happen, otherwise - | ✔ | | |
| Plugged in today (hours) | ✔ | | ✔ |
| Earned per plugged-in hour, see [What plugging in is worth](#what-plugging-in-is-worth) | ✔ | | ✔ |
| Charge level (Tibber), when Tibber knows it | ✔ | | ✔ |
| Tibber reaches the car (or only sees it through the charger) | ✔ | | ✔ |
| Selected on charger (the name of the charger, or -) | ✔ | | |
| Savings today / this week / this month, including the battery's Grid Rewards (Tibber's total) | | ✔ | ✔ |
| The same split in two: savings without Grid Rewards, and the battery's Grid Rewards as Tibber counts them (incl. VAT) | | ✔ | ✔ |
| Battery activity, e.g. *Charging with solar power* | | ✔ | |
| The activity in two parts: its type (*Charging*, *Discharging* or *Idle*) and its reason (*Grid Rewards*, *Price*, *Solar* or *Other*) | | ✔ | |
| Next planned activity, e.g. *Discharge at 14:30 (2.5 kW)* | | ✔ | |
| Operation mode, e.g. *Smart – earnings* | | ✔ | |
| Grid Rewards / price control / solar today (hours charging or discharging) | | ✔ | ✔ |
| Charged / discharged today (kWh) | | ✔ | ✔ |

Tibber only reports the reward for the whole home, so each session is credited to the car or battery that delivered during it (see [How it works](#how-it-works)).

Battery details are fetched every 5 minutes, and about 10 seconds after a Grid Rewards status change (at most once a minute), so the battery's activity follows a session straight away. If Tibber can't deliver them, the battery keeps its last values; a warning is shown only after about 15 minutes of failures, so Tibber's short outages don't make it flash.

The battery's kWh come from Tibber's timeline, where the energy of each quarter hour is given in Wh. This has been checked against a real answer from Tibber. Days that were saved earlier can show 0.0 kWh. If the figures look wrong, please open an issue.

**Car settings:** a daily *plug-in reminder* at a time you choose (a notification and a flow card, only if the car is not plugged in), and the *charger check*: report your charger's state with the action card *The charger says the car is …*; if it says plugged in but Tibber sees no car for 10 minutes, the car shows a warning. The settings show what the charger last reported.

**Selected on charger:** with a charger connected to Tibber, the car shows the name of the charger where Tibber has it selected, or `-`. That is the car Tibber plans charging for on that charger; it does not by itself mean that the car is plugged in. The app reads it every 5 minutes and shortly after a car is plugged in or out. The condition card *The car is selected on a charger* asks Tibber when the flow runs, so with two cars on one charger a flow can warn you when Tibber has picked the other one. If Tibber does not answer, a reading up to 15 minutes old is used.

**Set the battery's operation mode:** the action card turns smart control on (*Smart – earnings*) or off (*Standard mode*). This **changes a setting on your Tibber account**, through the same unofficial API, which can change without notice. The list holds the modes Tibber allows for your battery. The card refuses while the battery delivers, and when smart control is on also while it works or stands by for Grid Rewards, or when its activity is unknown, so a flow at a fixed time can fail: catch it with the error output of an advanced flow. It writes at most once every 5 minutes, succeeds only when the new mode can be read, and never tries again on its own. A mode the battery already has is left alone. Grid Rewards needs smart control. A flow started by *Smart control was turned off* also runs when this card turns it off. Tried against one battery.

**Select this car on the charger:** if Tibber picks the wrong car, a flow can pick the right one with the action card *Select this car on the charger*. This **changes a setting on your Tibber account**, through the same unofficial API, which can change without notice. Only the current selection is changed, not the saved default car. The card waits until the charger shows the car (usually a couple of seconds) and fails the flow otherwise; it never tries again later. A car that is already selected is left alone. It is refused during a Grid Rewards delivery, for 60 seconds after another car was selected on any charger of the home, and after 6 changes in an hour. Selecting a car also moves *plugged in* in this app to that car, so start the flow from something that knows which car is really there, such as the car's own app or a button, **not from this app's "plugged in"**. Tested with one real car and a test car; not yet with two real cars on one charger.

**Charge level to Tibber:** if *Tibber reaches the car* is *no*, Tibber only sees the car through the charger and does not know its charge level. Then send it with the action card *Set the car's charge level in Tibber to … %*, for example from the battery level in your car's own Homey app, so that Tibber can plan the charging. It is sent only when it changes, at most every 5 minutes. For a car Tibber reaches, the card refuses: Tibber reads the level itself. If sending fails, the car shows a warning and the app tries again every 5 minutes for up to an hour. The car settings show the last level sent. With two or more cars, make one flow per car and pick that car in the card. This writes to your Tibber account through the same unofficial API (`setVehicleSettings`, as in the Home Assistant integration).

Money is shown in Tibber's currency: SEK, NOK and DKK as *kr*, EUR as *€*.

## What plugging in is worth

Both figures are rough: sessions come unevenly. They stay empty (-) until the app has at least 3 full days (observed for 20 hours or more) with at least 12 hours to count from.

- **Earned per plugged-in hour** (car): what the car earned, divided by its plugged-in hours, over the ended days of the last 30.
- **Missed today (estimate)** (home): today's hours with no car plugged in × what the cars earned per hour in which a car was available, over the ended days of the last 14. Only time with **no** car plugged in counts, so with two cars on one charger the one that is not on it does not add a miss. In a home where several cars can be plugged in at once, the figure is therefore low. It also counts time when the car is away. Batteries are left out. Other reasons for being unavailable do not count.

Time is only counted while Homey observes it: not while the app is off or without its connection to Tibber. The *Daily summary* card has the tokens *Cars plugged in (h)*, added up over the cars added in Homey, and *Missed reward, estimate*. Both are 0 when not known, also for a day observed for less than 20 hours (e.g. after a long restart). The *Notification text* names each car with its hours.

## Did the sessions pay off?

With a personal token on the home, every session gets an estimated **net**: the reward minus what the session cost by the spot price.

- **Charging** (the grid has excess): network fee, tax and VAT are paid whenever you charge, so only the spot price counts. The cost is the energy × (the spot price during the session − the average of the day's cheapest hours that energy needed).
- **Discharging the battery** (the grid is short): what you paid for the energy does not matter, it is in the battery anyway. The cost is what it would have been worth later: the energy × (the day's dearest hours − the spot price during the session), plus **wear** per kWh (a setting on the battery; its price ÷ (capacity × cycles), e.g. 80,000 ÷ (10 × 6,000) ≈ 1.3 kr/kWh).
- **The car** does not discharge: when the grid is short, Tibber pauses its charging, which is counted as free. At excess it is estimated as minutes × its **charging power** (a setting on the car), since Tibber does not report the car's energy.

A battery session's net waits until the battery's data has been fetched at least 2 minutes after the session's last quarter, and each quarter has been seen with the same values in two fetches (so Tibber has not changed it), usually 5 to 10 minutes. If prices or energy are still missing after three hours, the session gets no net. A session across midnight is split at each midnight, and each part is compared with the prices of its own day, with the reward shared by time.

**The Sessions tab** has three parts: *Overview* (the figures below), *Sessions* (the list, in the order you choose: newest, best net, worst net, or only those close to the limit, and for all reasons or only *excess* or only *shortage*) and *Recalculate*. The list has its own scroll, with the car or battery and the reason under the time. A session that falls out of the last 100 saved is folded into the total of its month, so the months and *All sessions since …* stay true; only the best and the worst session and the list are of the saved ones. The car or battery filter also gives its own figures, from the saved sessions only.

**Profit and wear:** the top of the *Sessions* tab shows where the reward went, for this month and for all saved sessions: the reward from Tibber (certain), then the price difference, the battery wear and the demand charge (estimates), and the net that is left. It also shows how much of the reward the wear took, how many sessions paid off, the best and the worst session, and a bar for each month. In the table, open the net of a session to see its parts. Sessions from before the parts were saved are counted but left out of the split. In *Recalculate the net* you can also see the net with no wear at all, what the sessions gave per kWh discharged compared with what they needed, and a small calculator for the wear from the price, capacity and cycles of the battery. Each session keeps one part for each car and battery, so every battery has its own wear field and every car or battery its own demand charge field; counting again with nothing changed gives the saved net. The per-kWh figures count only a battery's own reward and cost. The block also shows what the discharges needed per kWh (lowest to highest) and how many sat within 20 % of that limit or below it. A month that cost more than it gave shows a striped end on its bar and a line with the shortfall. Sessions from before this version have only sums and are counted with one wear for all; this goes away as they leave the history.

**Counting again:** on the *Sessions* tab of the history page, *Recalculate the net* shows what the net of the saved sessions would have been with another battery wear or demand charge. Only sessions from this version on can be counted again, since each one now keeps the parts of its cost. The charging power of a car is not counted again, because it depends on the prices of that day. Below the result a sentence says the highest wear per kWh at which the sessions counted still pay (the net with no wear at all, divided by the kWh the batteries discharged), which answers what wear to enter.

**Automatic pause (test):** the battery setting *Automatic pause* can be set to *Only observe*. The app then says when it would put the battery in basic mode (pause) because the break-even reward lies above what the battery's weaker sessions gave per kWh, and when it would resume. The reference is the lower quartile of the reward per kWh of the last 30 sessions (at least 8 are needed), a band of 10 % and an hour's hold keep it from switching back and forth, and at most six changes a day are counted. **Nothing is ever changed on the Tibber account in this version**: it logs, runs the flow card *The app would pause or resume the battery*, and *Copy diagnostics* shows the hours it would have paused. It is off by default.

**The break-even reward and the battery's power:** the battery's *Break-even reward* (and its dotted line in the plan) counts how many hours the battery's energy covers as the capacity divided by the battery's discharge power. That power is the highest discharge power Tibber's quarters have shown (the highest of each of the last 14 days, so a quiet week does not lower it); it is never below 5 kW, because the measured peak is only a lower bound of what the battery can do and a too low power would give a break-even that is too low. *Copy diagnostics* shows the power in use and whether it was measured.

**Grid fee and battery loss (optional):** *Grid fee per kWh bought* (on the home, kr/kWh) is what the owner of your grid takes for each kWh you buy. Tibber's electricity cost leaves it out, so with it set, *Share of electricity cost covered* adds it (the kWh bought × the fee) to the cost. *Battery loss* (on the battery, %, typical 10) is the share of the energy you charge that does not come out again. It is bought at the price of that hour plus the grid fee, so it is a cost of each charging session. It shows as its own line (*Battery loss*) in the split, the session details and the bar, and it raises the break-even. A fee alone changes no net, because it is paid in the cheap hours as well; it only matters for the cost share and for the loss. The loss is counted when the battery charges, from the settings of that time.

**Grid benefit (optional):** *Grid benefit per kWh sold* (on the home, kr/kWh) is what the owner of your grid pays back for each kWh you sell to the grid. It comes on the grid bill and not from Tibber. With it set, *Share of electricity cost covered* takes it off the cost, using the kWh sold that Tibber's meter reports. It changes no net, since it is the same for every hour.

**Demand charge (optional):** a charge from the grid can raise the month's highest hour of power, and so the grid fee. The setting *Demand charge* (on the car and the battery, kr per kW, 0 = off) adds this number × the charging power to the cost of each charging session. It is a guess: enter the fee per kW and month times how likely a session is to raise the peak.

It is an estimate with stated assumptions, not Tibber's figures. The battery's energy comes from Tibber's timeline (Wh per quarter hour) and has been checked against a real answer from Tibber.

## Flow cards

**Home**

| | Cards |
|---|---|
| When | Status changed · Session started · Session ended (reward, duration) · The net of a session is known (net, cost) · A session turned out weak or negative (net, reward, duration, reason, share of the cost; you choose only negative or also weak) · The month's reward grew by *X* or more (increase) · Daily summary at midnight · Weekly summary when Sunday ends · Monthly summary when a new month starts · Yearly summary on 1 January · The session has lasted *X* minutes · The monthly goal was reached · Reward today / this month / in total passed *X* · Unavailable for *X* hours · No contact with Tibber for *X* hours · No session for *X* days · The connection to Tibber is unstable · Tibber closed the connection with an unusual code · Tomorrow's spot prices have arrived · This month's net turned negative · A new record was set |
| And | A session is active · Status is … · Vacation mode is on · Reward today is above *X* · Spot price is below *X* · This hour is among the *N* cheapest hours today · This month is profitable · This month's net is above *X* |

**Car and battery**

| | Cards |
|---|---|
| When | Status changed · Session ended (the device's share) · The net of a session is known (the device's part) · A new record was set · Smart control was turned off · Smart control was turned on or off · Unavailable for *X* hours |
| When, car | The car was plugged in or unplugged · The car's charging status changed · Reminder: the car is not plugged in · The charger and Tibber disagree |
| When, battery | The battery activity changed · The battery started discharging for Grid Rewards · The battery's operation mode changed · The battery's day (about half an hour after midnight, once the day's last quarters are final: hours per reason, kWh, savings including Grid Rewards, and whether the savings are known) |
| And | The car is plugged in · The car is selected on a charger · Smart control is on · The battery's operation mode is … (battery) · The battery's activity is … (battery) · Battery activity type is … (Charging, Discharging, Idle) · Battery activity is due to … · Grid Rewards is available · Status is … |
| Then, home | Refresh now (reads batteries and cars at once, and connects again if the connection is down) |
| Then, battery | Set the battery's operation mode to … (**changes your Tibber account**) |
| When, car (plan) | Planned charging starts in *X* minutes |
| When, battery (plan) | The battery is planned to charge / discharge in *X* minutes |
| And, battery (plan) | The planned charge level at *H* o'clock is above *L* % |
| Then, car | The charger's power is *X* W · Select this car on the charger · The charger says the car is plugged in / unplugged · Set the car's charge level in Tibber to … % |

Good to know:

- Cards with a reason also have a **reason code** token (e.g. `noVehiclesPluggedIn`). Use it in conditions; it does not change with Homey's language.
- *Reward passed X* runs once per day or month when the amount is passed. *Unavailable for X hours* runs once per unavailable period.
- *No session for X days* runs once per quiet period. It starts at the end of the last session and counts only once the home has been available, so a car that is never plugged in does not trigger it. It does not run while the connection is down.
- *Weekly summary* runs at midnight when Sunday ends, with Monday to Sunday and the change from the week before (0 when a day is missing or not whole). It, and the *Daily summary*, also give the net of the period and its parts (price difference, battery wear, demand charge, loss in the battery) as tokens and in the message, counted over the sessions that ended in it and have saved their figures (0 when there are none; a session whose net is not known yet when the card runs is not counted). *Yearly summary* runs at midnight on 1 January, from the days the app has saved (about two years of daily totals, then one total per month, and only from when it was installed). It also gives the net of the year and its parts (price difference, battery wear, demand charge, loss in the battery) as tokens and in the message, counted over the sessions that saved their figures (0 when there are none); this is a basis of figures, not tax advice. *The session has lasted X minutes* runs once per session. *Refresh now* can be used once every 30 seconds; the Grid Rewards figures are pushed by Tibber, so it reads only batteries and cars, and connects again if the connection is down.
- The car also shows its next planned charging (*Planned charging*, e.g. "Charging 22:46–04:30"). *Planned charging starts in X minutes* runs once per start; after a restart the app only notes the time.
- *The charger's meter reads X kWh* (car): the best way to count the car's energy. Make a flow that runs when your charger's total energy meter (kWh, counting up) changes, and also every 5 minutes, with this card and the meter's value; give the card to the car that uses the charger. The profit estimate of a car's session then uses what the charger really gave between the session's start and end, instead of minutes × the charging power (which is too much when the car charges slower than its setting, or is full). The readings are kept for 48 hours. A value counts for 10 minutes after the last time it was given, so a car that is full or resting gives 0 kWh as long as the timer keeps reporting. When no value covers a session (a flow that went silent), it is counted as before: minutes × the charging power. If the car is plugged in and no value has come for 10 minutes, *Copy diagnostics* says so (*charger meter … SILENT*). With the car setting *Tell me if the charger's meter goes silent* (off by default) you also get one notification a day. Not during vacation mode.
- *The charger's power is X W* (car): use it with your charger's own power value. The profit estimate of the car's sessions uses it for a day, then the setting *Charging power* again.
- *Reset the app's counters* (home, **Then**): starts today's (or this month's) figures in the app from 0. The saved total of today (and the sessions of the month in the monthly summary) then only has what comes after. It does not touch the sessions already in the history, the records or Tibber's own month total. A running session keeps its whole reward, but its car or battery is given only what comes after the reset.
- *The battery is planned to charge in X minutes* runs once, when the time to the next planned start passes *X*. After a restart the app only notes the time, so it does not run at once. The condition looks at the next time the clock shows that hour, today or tomorrow.
- *The connection to Tibber is unstable* runs when the connection has broken more than *X* times in an hour, once per passing. *Tibber closed the connection with an unusual code* runs for every close code other than 1000, 1001 and 1005, except when Tibber closes because the login has run out (about every three hours); 1006 (lost without notice) is among them and is not rare. The history page has the connection per day.
- The spot price and profitability cards need a personal token (see *Did the sessions pay off?*). "The N cheapest hours" compares clock hours by their average price, also when Tibber gives prices per quarter hour; equal prices share a place. *Tomorrow's spot prices have arrived* runs once a day. *This month's net turned negative* runs when the net goes from 0 or more to below 0, and again after a rise. The net is an estimate. The battery's energy comes from Tibber's timeline (Wh per quarter hour).
- *Smart control was turned off* is worth a notification: Grid Rewards needs smart charging (car) or smart mode (battery). For a battery it comes from its operation mode, so a change can take about 5 minutes to show.
- *Session ended* fires up to 3 minutes after the session, because Tibber pays out the last quarter about 40 seconds after it ends. Waiting includes that in the reward.

## Example flows

Names in [brackets] are the card's own values (tags). *Send a push notification* and *Create a timeline notification* are Homey's own cards.

| Goal | When | And | Then |
|---|---|---|---|
| A message after each session | Home: *A Grid Rewards session ended* | | Send a push notification: [Notification text] |
| Don't forget to plug in | Car: *Reminder: the car is not plugged in* (turn the reminder on in the car's settings) | | Send a push notification: "Plug in the car, otherwise it earns no Grid Rewards tonight." |
| A report every month | Home: *Monthly Grid Rewards summary* | | Send a push notification: [Notification text] |
| Celebrate the goal | Home: *The monthly goal was reached* (set a goal in the home's settings) | | Create a timeline notification: "Monthly goal reached: [This month] of [Goal]." |
| Spare the battery's power during Grid Rewards | Battery: *The battery started discharging for Grid Rewards* | The condition you want, e.g. the time of day | Turn off or postpone a big load, such as a water heater. Add a second flow that turns it on again: *The battery activity changed*, with the condition *The battery's activity is not Discharging for Grid Rewards*. |

The battery's activity also has two parts, as values, as tokens on the two activity cards and as conditions: its **type** and its **reason**. A flow that only cares whether the battery is discharging, or whether it works for Grid Rewards, then needs one condition instead of one per activity. The type comes from the start of Tibber's code, so an activity the app does not know yet usually still gets the right type. Its reason is read from words in the code, otherwise *Other*.

The battery's activity is read every 5 minutes and shortly after a Grid Rewards status change, so its cards can be a few minutes late.

## Privacy and risks

- An optional **personal token** for spot prices is also stored on your Homey and only sent to Tibber's official API.
- Your Tibber **password is stored on your Homey** (in the device), because Tibber's app API has no way to renew a login without it. The Home Assistant integration works the same way. Nothing is sent anywhere except to Tibber.
- The API is **undocumented**. If Tibber changes it, the device becomes unavailable with a clear message, you get one notification, and the app retries every hour.

## How it works

The app logs in like the Tibber mobile app and subscribes to `gridRewardStatus` over a WebSocket. Earnings per day and session are derived from Tibber's month total:

- **today** = month total − month total at the start of the day. After about a day without data (the app off or cut off), "today" starts again from the first new total, because nobody knows how much of the change is today's. It stays in the month total.
- **session** = month total − month total when the session started
- **car / battery** = the sessions it delivered in. Tibber only reports the home's total, but each car and battery has its own status, and in real data only one of them delivers at a time. If both deliver during the same session, its reward is split evenly. By day and month it is counted like the home's: a session running over midnight gives each day, and each month, its own part. What a running session earns after midnight on the 1st but before Tibber's reset is in the car's total only, as the home's "today" drops it too. The two can still differ by a little: after a correction from Tibber, when Tibber's last payment comes more than 3 minutes after a session (it has usually come after about 40 seconds), and when a session ends between midnight and the reset. The session card, the history, the records per session and the total have the whole session. Counted from when you update to the first version with this feature; earlier sessions are not split.

This is robust where it matters:

- Counters are kept **per home**, so several homes or accounts don't mix.
- Homes on the same Tibber account share **one login and one WebSocket**, with a subscription per home. Repairing one of them updates the password for the others too.
- The day rollover uses Homey's time zone and works even if Homey was off at midnight.
- A day without a single update from Tibber is **not known**: it is not saved, and sends no daily summary. After a break of about a day, the last day before it and the day the data returns are saved but marked as **not whole**. The comparison with last month, *Missed today (estimate)* and *Earned per plugged-in hour* leave such days out, and the history page marks the month with *. Their figures still show in the week widget and the CSV export.
- An ended session waits at most 3 minutes for Tibber's last payment. What arrives later, for example after a restart, is not added to it.
- A value that Homey fails to save does not stop the rest of an update: an ended session still reaches the history, the car or battery and the flow cards.
- A small downward correction from Tibber is not mistaken for a new month, also when it corrects last month's total after midnight on the 1st, before the reset. A reset leaves only what was earned since the update before, which the all-time total shows too. A late month reset is still detected, also when the app was off over it and the new month has already passed the old total: then the all-time total has risen by the whole new month. A session running over the reset keeps what it earned before it. No real downward correction has been seen yet. One choice is made on purpose: a fall to under half of the month total counts as the reset if the all-time total did not fall. A correction that large would then show a wrong "today" for one day, while a real reset that is missed would stop the forecast, the goal and the monthly card for a whole month.
- Reconnects use exponential backoff (5 s → 5 min). The app pings every minute and reconnects if nothing arrives for 3 minutes.
- After a wrong password, login is retried only every 6 hours, to avoid locking the account.
- Values are only written to Homey when they change: on a real day about 500 writes to the home device instead of 1,500.

Thanks to [JohNan/homeassistant-tibber_grid_rewards](https://github.com/JohNan/homeassistant-tibber_grid_rewards), whose work showed how Tibber's app API is used.

## Development

```bash
npm install     # installs ws
npm test        # all tests; no Homey or Tibber account needed
homey app run   # run on your Homey with the log in the terminal
```

GitHub Actions runs the tests and `homey app validate --level publish` on every push.

### Project layout

```
lib/                 Logic without Homey dependencies (tested on its own)
  HomeStore.js         What is kept per home in the app settings (history, days, records, …)
  devices.js           Finding the home, car and battery devices
  TibberAppClient.js   Login and GraphQL over HTTP
  GridRewardSubscription.js  WebSocket with one subscription per home, reconnects, API-change detection
  ConnectionPool.js    One login and WebSocket per Tibber account, shared by its homes
  RewardTracker.js     Today, sessions, settlement, day/month rollover
  battery.js           Battery query and parsing
  planChart.js         The plan curve (SVG), for the settings page and widgets
  carPlan.js           The car's planned charging: query, parsing, curve points
  csv.js               CSV export of sessions and daily totals
  backup.js            Backup and restore of what HomeStore keeps
  recorder.js          "Record for 24 hours" on the settings page; anonymize.js makes it safe to share
  quiet.js             "No session for X days"
  periods.js           Weeks, years, hours of the day and the calendar, from the daily totals and sessions
  sessionRun.js        "The session has lasted X minutes"
  batteryPlanFlow.js   The battery plan for flow cards: minutes to the next start, level at an hour
  connectionStats.js   The connection per day, and breaks in the last hour
  memoryWatch.js       The app's memory, sampled once an hour
  checklist.js         What the pairing checks, from the first update; pairCheck.js reads it
  spot.js              The cheapest hours and tomorrow's range, for the spot price cards
  flexEarnings.js      What each car/battery earned, from the sessions it delivered in
  availability.js      "Available today" in %
  dayMeter.js          Time per day in which something was true, e.g. no car plugged in
  carDays.js           What plugging the car in is worth: missed reward, reward per hour
  comparison.js        This month beside last month
  unknownCodes.js      Codes from Tibber that the app does not know
  records.js           Best day, best session, longest session
  carChecks.js         Plug-in reminder and check against the charger
  batteryDay.js        The battery's day: hours per reason, energy in and out
  reasonStats.js       Sessions per reason, and the estimate of a running session
drivers/grid-reward/ The home device (login, subscription, flow cards)
drivers/flex-device/ Car and battery, fed by the home device
widgets/             Dashboard widgets: status, one line, last 7 days, battery plan, car charging plan
settings/            Session history page (served by api.js)
locales/             Translations (en, sv, no, da, de, nl)
test/                Tests, with a stub of the homey module in test/helpers/
tools/               Recording, replay, login inspection and mapping Tibber's API
```

### Translations

Texts live in `locales/*.json` and in the `.homeycompose/` and `drivers/*/` manifests. `test/i18n.test.js` fails if a text is missing in a language or a placeholder such as `__time__` or `[[amount]]` is lost.

The Norwegian, Danish, German and Dutch texts were machine-assisted. Corrections from native speakers are welcome.

Codes and types from Tibber that the app does not know (battery activities and modes, charging statuses, Grid Rewards status types and reason codes) are logged, listed under *Unknown codes* in the device settings and included in *Copy diagnostics*. Please report them. When Tibber's API loses a field or a type the app asks for, the name is listed there too (as *API field: Battery.field*), and an unknown kind in the battery's timeline (a word Tibber has changed) as *timeline kind*. The home setting **Notify when Tibber changes its API** (off by default) also sends one notification for each field and day, from the battery and the other devices; the home itself already sends one when its own connection finds the API changed. Where a code has a readable form it is shown in English until it is added to `locales/*.json`. Battery activities seen so far: `ChargingForGridRewards`, `DischargingForGridRewards`, `IdleForGridRewards`, `IdleWithUpcomingLowPrice`, `IdleWithUpcomingHighPrice`, `ChargingWithSolarProduction`, `ChargingAtLowPrice`, `DischargingAtHighPrice`, `DischargingWithUpcomingSolar`.

### What else does Tibber's API have?

`node tools/api-map.js --out recordings/api-map.json` asks Tibber's app API, one small query at a time, which fields exist that the app does not use yet: the car's range, kWh per charging period, rewards per month, payouts, consumption and the battery's units. It only reads. `--dry-run` shows the queries without logging in. The report replaces ids with aliases and hides text other than codes, units and times, but keeps numbers such as your rewards and costs. Read it before you share it.

### Recording real data

To see exactly what Tibber sends, and to turn it into a test:

1. Run the app and save the log: `homey app run | tee run.log`. During `homey app run` every update from Tibber is logged as a `[REC]` line; a published app never does this. To run without it, put `{ "RECORD_RAW": "0" }` in `env.json` (ignored by git).
2. Extract the recording: `node tools/extract-recording.js run.log > recordings/my-day.jsonl`. The battery's responses are logged as `[REC-BATTERY]` lines; extract them with `--battery`.
3. Replay it: `node tools/replay.js recordings/my-day.jsonl` prints every update and lists impossible values.
Without `homey app run`, the settings page can record too: *Export → Record for 24 hours* keeps each update anonymised, one JSON per line, as the tools above read it. Copy the text and send it. It holds no ids, names, e-mail or password, but look through it first.

4. To keep it as a test, anonymise it first: `node tools/anonymize-recording.js recordings/my-day.jsonl > test/fixtures/my-day.jsonl`

`run.log` and `recordings/` are ignored by git, because they contain your home, car and battery ids and the names you gave them (often an address). The anonymiser replaces those and refuses to write anything if an original value would remain. Every file in `test/fixtures/` is replayed by `npm test`.

## More

- [Homey Community topic](https://community.homey.app/t/162451): questions, ideas and test versions. Bugs are best reported as [GitHub issues](https://github.com/Marlark/tibbergridrewards/issues).
- [CHANGELOG.md](CHANGELOG.md): what has changed.

## License

[MIT](LICENSE). The license covers this code only; it gives no rights to Tibber's API, name or brand.

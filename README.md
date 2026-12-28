# Metro Manila truck ban and window-hour dispatch planner

A single-page tool for dispatchers who deliver into Metro Manila and other cities that ban trucks at set hours. It is part of **Open MSME**, a set of free, open-source tools for micro and small businesses in India and the Philippines.

## What it does

- **Keeps your own city-by-city ban schedule.** Each row holds a city or area, a weight band (over X kg, up to Y kg), the days, whether holidays are skipped, the ban windows, any cargo the row exempts, and the row's **source and source date**. A row stays **UNVERIFIED** until you enter the date you confirmed it with the city. A row for *All Metro Manila (MMDA)* applies to all 17 Metro Manila cities on top of each city's own rows.
- **Plans a run.** You enter the delivery city, any cities passed through, the truck's gross weight, plate, cargo, desired arrival, drive time (and how much of it is on the delivery city's roads), and optionally the unloading and exit time. You get:
  - a verdict: *clear in your table*, *blocked* (with every ban the truck meets), or *not in this tool's data*;
  - the clear arrival windows on that date, each with its matching dispatch window;
  - the next clear arrival and dispatch time, searched minute by minute for 7 days;
  - the rows the answer rests on, each flagged confirmed or unverified, with its source.
- **Tracks exemption permits per truck.** Each permit has a plate, an area, a number and validity dates. It shows *valid*, *expires in N days* (within 14), *expired* or *not yet valid* against today's date on the device. In the planner a permit lifts a row only for the same plate (spacing and dashes ignored), the same area as the row, and a validity that covers the whole time on that area's roads.
- Prints the plan, and saves and loads a backup file.

## Who it's for

Trucking operators and dispatchers delivering into Metro Manila and other LGUs that enforce truck bans.

## The rules it implements

| Rule | What the tool does with it | Source and date |
| --- | --- | --- |
| Region-wide MMDA truck ban: 06:00–10:00 and 17:00–22:00, except Sundays and holidays | Seeded as the only row, **marked unverified**. Its current force was not confirmed | PortCalls Asia, "Truckers' routes to port area identified", published 16 Sep 2014 (the row's source date), https://portcalls.com/truckers-routes-to-port-area-identified/ (the only source found; checked 22 Dec 2026, publication date read from the page on 29 Dec 2026) |
| Trucks covered: over 4,500 kg gross capacity weight | The seeded row's weight band is "over 4,500 kg", so 4,500 kg exactly is not covered | Same 2014 article; the same figure appears in the December 2026 proposal: The Manila Times, 11 Dec 2026, https://www.manilatimes.net/2026/12/11/news/national/metro-councils-approve-new-mabuhay-lanes/2487360 |
| Uniform Metro Manila hours | Still under study in December 2026, so each city's own hours apply: the table is per city | The Manila Times, 11 Dec 2026 (above); GMA News, https://www.gmanetwork.com/news/topstories/metro/968795/mmda-eyes-uniform-truck-ban-hours-opening-of-private-roads-to-ease-traffic/story/ |
| Exemption for trucks carrying fuel or listed basic goods (Metro Manila Council, March 2026) | **Not seeded.** The planner asks for cargo, and a row skips a cargo only if you list that cargo as exempt in it. Whether the exemption still runs was not confirmed | GMA News, https://www.gmanetwork.com/news/topstories/nation/981484/list-who-are-qualified-for-coding-truck-ban-exemption-amid-fuel-disruption/story |
| Compulsory terminal appointment booking for container trucks bound for the Manila ports | **Not modelled.** It is named in every result as outside the check | The Manila Times, 11 Dec 2026 (above) |
| Which cities make up Metro Manila (16 cities and Pateros) | Decides where the MMDA-wide row applies | Republic Act No. 7924 (the MMDA Act, 1995), section 2. Named from knowledge, not opened in this build |
| City-by-city hours (Manila, Makati, Quezon City and others), EDSA light-truck hours, exemption-permit terms | **Not found in any current official source. Not seeded.** You enter them yourself, with their source | — |

No web searches were made for this build. Everything above comes from the 22 December 2026 law check that came with the catalog entry, except the article's publication date, which the review read from the article page.

## How it decides

- Times are minutes on Manila's clock (no daylight saving). The tool never reads the device's timezone, except when you press *Use now* and when it works out a permit's status for today.
- The truck is counted as on a city's roads for three stretches: through the route cities from dispatch until it enters the delivery city, then the last *N* minutes into the delivery city, then (if you enter unloading and exit time) the drive out of the delivery city. A slot is clear only when no stretch touches a ban window. The drive back through the route cities is **not** checked, and the result says so: plan the return as its own run.
- **Ban edges are inclusive.** On the road at exactly 10:00 counts as inside a 06:00–10:00 ban. A window that runs past midnight (22:00–05:00) belongs to the day it starts on.
- A city with no row at all gives **not in this tool's data**, which is never a clear slot. A route city with no row does the same for the whole run.
- Every result built on an unverified row carries an **UNVERIFIED** stamp. Even a fully confirmed result says to confirm with the city.
- Weights are whole kilograms. A comma is accepted only as a thousands separator (`4,500`, `12,500` or `1,25,000`). `1,5`, `80,50` or `4.500` is refused, not guessed.
- City names are matched with case, spaces, punctuation and accents removed. "City of Manila" and "Manila" are one place, and so are "Quezon City" and "quezon". Look-alike spellings ("Makati Cty" and "Makati") are pointed out on the schedule and beside the delivery city. "QC" is read as Quezon City. No other abbreviation is expanded.

## Install and run

No build step and no dependencies. Serve the folder over HTTP (the strict Content-Security-Policy needs a real origin):

```sh
python3 -m http.server 8137
```

Then open <http://localhost:8137/>. Tests (the engine in `assets/engine.js` is pure and runs under Node):

```sh
node --test
```

## Where your data is, and who can read it

The schedule, permits and holidays are kept in this browser's `localStorage` on this device. Anyone who can use this browser profile can read them, and so can anything that can read the profile's files. Nothing is sent anywhere: the page makes no network calls. Other devices do **not** see your data. Two tabs of the same browser stay in step, but two computers or phones do not. Use *Save backup file* to move the data. If the saved data is damaged, the page refuses to load it, saves nothing over it, and lets you download it before you start fresh.

## Scope and accuracy

- This is a planning aid, not legal advice and not a permit. It does not make any run compliant.
- It knows only your table. It does not know road-specific restrictions (EDSA, bridges, truck routes), closures, coding schemes, terminal appointments, or a change the city made after you entered the row.
- It does not read a permit's own conditions (routes, hours, cargo). A city permit does not lift the MMDA-wide row: record an MMDA permit separately if you have one.
- Holidays are only those you list. The list starts empty.
- The next-slot search covers 7 days at one-minute steps. It does not model traffic: the drive times are yours.

MIT licensed.

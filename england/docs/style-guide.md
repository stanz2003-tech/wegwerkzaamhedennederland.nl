# Style guide and glossary (en-GB)

Every word a visitor can read on the England site follows this guide: UI strings, page titles,
generated page text, guides, error messages, alt texts, URLs and query parameters. The site was
forked from the Dutch original (wegwerkzaamhedennederland.nl); `web/test/no-dutch.test.mjs` fails
on any Dutch text that is left.

Code comments stay in English. Internal data-contract codes keep their Dutch spelling (see
"Contract codes" at the end); they are never shown.

## Voice

- Plain British English, written for a driver who looks at a phone for five seconds.
- Address the reader as "you". Contractions are fine ("can't", "you'll", "doesn't").
- Sentence case everywhere: headings, buttons, labels ("Road closed", not "Road Closed").
- No exclamation marks, no marketing words, no jokes. State facts and say what to do.
- Say what is known and nothing more. Never state that a road is open: say that no closure is
  listed, and when the data was last updated. The data changes at short notice.
- Name the organisation where the data names it ("Thames Water", "Kent County Council",
  "National Highways"). Use "the highway authority" only when no name is available.
- The site is independent. Never suggest it is official, a government service, National Highways,
  Traffic England, one.network or Street Manager.

## Spelling and words to avoid

British spelling: colour, centre, metre, kerb, tyre, licence (noun), programme, organisation,
recognise, travelling, cancelled.

| Do not write | Write |
|---|---|
| detour | diversion |
| highway, freeway, expressway (for a road) | road, motorway, A road |
| truck | lorry (plural: lorries); HGV in formal text |
| sidewalk | pavement (or "footway" when quoting a notice) |
| traffic circle, rotary | roundabout |
| intersection | junction |
| exit ramp, on-ramp | exit slip road, entry slip road |
| construction (for works) | roadworks, works |
| road works, road-works | roadworks (one word) |
| shoulder | hard shoulder |
| divided highway | dual carriageway |
| gas, gas station | petrol, petrol station |
| zip code | postcode |
| two weeks | fortnight is fine, "two weeks" is clearer: use "two weeks" |

## Numbers, dates and times

All formatting goes through `web/src/ui/format.ts` and `web/src/data/time-phrase.ts`; never
format a date by hand. The labels are built from fixed English word lists, not from
`Intl.DateTimeFormat`, because browsers disagree on en-GB abbreviations ("Sep" vs "Sept").

- Time zone: `Europe/London`. Never print "GMT" or "BST".
- Clock: 24-hour with a colon, as on roadworks signs and Traffic England: `21:00`, `06:30`,
  `00:00`. No "am"/"pm", so midnight is never ambiguous.
- Short date: `Sat 13 Sep`. With time: `Sat 13 Sep 22:00`. With a year when it is not this
  year or more than ~10 months away: `Sat 13 Sep 2031`, `Sat 13 Sep 2031 22:00`.
- Long date: `13 September 2026`. Full: `Saturday 13 September 2026 at 22:00`.
- Weekdays `Mon Tue Wed Thu Fri Sat Sun`; months `Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec`.
- Ranges in a sentence use "to": `21:00 to 06:00`, `Sat 13 Sep 22:00 to Mon 15 Sep 05:00`.
  Compact chips and table cells may use an en dash without spaces for clock times on one day:
  `Sat 13 Sep 22:00–05:00`.
- Relative days: today, tomorrow, tonight, this evening, this weekend, overnight.
  Day parts: night (00:00–06:00), morning, afternoon, evening.
- Durations: `45 min`, `2 hr 15 min`, `3 hr`, `1 day`, `3 days`, `6 weeks`, `1 month`,
  `4 months`, `1 year`, `2 years`, `less than 1 min`. Remaining time: `2 hr 15 min left`.
- Distances in miles, never kilometres: under 0.2 miles in yards rounded to 10 (`150 yards`),
  then one decimal up to 10 miles (`1.2 miles`, `1 mile`), whole miles above (`12 miles`).
- Speeds in mph: `40mph` (no space, as on GOV.UK).
- Numbers as digits, thousands with a comma: `1,250 roadworks`.
- Singular and plural are both written out: `1 closure`, `2 closures`; never `closure(s)`.

## Core vocabulary

The Dutch word is listed because the code was translated from it; use the English column.

### The answer ("Can I get through?")

| Code (`imp` / verdict) | Dutch original | English label | One-line meaning |
|---|---|---|---|
| `dicht` | Weg dicht | Road closed | You can't get through; follow the diversion. |
| `rijbaan` | Dicht in één richting | Closed in one direction | One direction is closed. The other way is open unless it has its own notice. |
| `hinder` | Doorrijden mogelijk | Open, delays possible | You can get through, with traffic lights, a closed lane, a narrower road or a lower speed limit. |
| `geen` | Geen hinder | No disruption | The works don't take up any of the road. |
| `nvt` | Geldt niet voor jou | Doesn't apply to you | The measure only affects another kind of road user. |
| `onbekend` | Gevolgen onduidelijk | Impact unclear | The notice doesn't say clearly whether you can get through. Don't assume you can. |

Sentence forms: "Road closed", "The road is closed in both directions", "Closed towards
Guildford" (direction: "towards X", "northbound", "clockwise"), "Open, delays possible".
The question itself: "Can I get through?" On road pages: "Is the M25 closed today?",
"Is the M25 closed tonight?", "Is the M25 closed this weekend?", "How long is the M25 closed?"

### Things on the road

| Dutch | English |
|---|---|
| wegwerkzaamheden, werkzaamheden | roadworks (also countable: "3 roadworks"); "works" in running text |
| afsluiting | road closure, closure |
| afgesloten, dicht | closed |
| omleiding | diversion ("follow the diversion", "signed diversion") |
| omleidingsroute | diversion route |
| rijstrook | lane ("1 of 3 lanes closed", "all lanes open") |
| rijbaan | carriageway |
| tegenverkeer op één rijbaan | contraflow |
| versmalde rijstroken | narrow lanes |
| vluchtstrook | hard shoulder |
| oprit / afrit | entry slip road / exit slip road ("Entry slip road closed") |
| op- en afrit | entry and exit slip roads |
| verbindingsweg | link road |
| knooppunt, aansluiting | junction ("junction 10", "J10" in compact labels) |
| snelweg | motorway |
| N-weg, provinciale weg | A road, B road |
| lokale weg | local road |
| straat | street |
| verkeerslichten (tijdelijk) | temporary traffic lights |
| verkeersregelaars | stop/go boards (when that is what the notice says); otherwise "traffic control" |
| snelheidsbeperking | speed limit ("40mph speed limit") |
| file | queue, congestion ("queueing traffic", "stationary traffic", "slow traffic") |
| vertraging | delay, delays ("delays of up to 10 minutes") |
| hinder | disruption |
| ongeval, incident | incident, collision (never "accident") |
| evenement | event |
| wegbeheerder | highway authority (prefer the organisation's name) |
| aannemer / uitvoerder | contractor / the organisation doing the work |
| nutsbedrijf | utility company |
| melding | notice (the record an authority publishes); in counts use the specific noun |
| gemeente | council area (page type "area"); in text: the area's name |
| woonplaats, plaats | town, village, place |
| provincie | region |
| vrachtverkeer | lorries, HGVs |
| fietsers / fietspad | cyclists / cycle lane, cycle track |
| voetgangers / stoep | pedestrians / pavement |

### Traffic management wording (Street Manager types)

| Source value | English label on the site |
|---|---|
| road_closure | Road closed |
| contra_flow | Contraflow |
| lane_closure | Lane closed |
| multi_way_signals | Multi-way temporary traffic lights |
| two_way_signals | Two-way temporary traffic lights |
| convoy_working | Convoy working (you follow a lead vehicle) |
| stop_go_boards | Stop/go boards |
| priority_working | Priority signs (one direction gives way) |
| give_and_take | Give and take (narrow road, no lights) |
| some_carriageway_incursion | Works partly in the road |
| no_carriageway_incursion | Works off the road |

### Time and status

| Dutch | English |
|---|---|
| nu | now |
| Nu actief | Active now |
| Nu dicht / Nu afgesloten | Closed now |
| Binnenkort afgesloten | Closing soon |
| gepland / Gepland | planned / Planned |
| Start za 13 sep 22:00 / begint … | Starts Sat 13 Sep 22:00 / starts … |
| tot … | until … |
| tot en met vr 25 sep | until the end of Fri 25 Sep |
| vanaf … | from … |
| tot minstens …, daarna nog niet bekend | until at least …, not yet known after that |
| einde niet opgegeven | no end date given |
| einddatum onbekend | end date unknown |
| Afgelopen | Ended |
| Langdurige maatregel / langdurig | Long-term measure / long-term |
| hele dag / het hele weekend / de hele periode | all day / all weekend / the whole period |
| nog 2 u 15 min | 2 hr 15 min left |
| Stand ma 23 nov 14:10 | As of Mon 23 Nov 14:10 |
| bijgewerkt | updated |
| de komende 7 / 30 dagen | the next 7 / 30 days |

### Interface

| Dutch | English |
|---|---|
| Kaart | Map |
| Lijst | List |
| Zoek je weg of plaats | Search for a road or place |
| Zoeken | Search |
| Uitleg | Help |
| Veelgestelde vragen | Frequently asked questions (nav label: FAQ) |
| Wijzigingen | What's new |
| Over (deze site) | About |
| Bron | Source |
| Bekijk op de kaart | View on the map |
| Meer over … | More about … |
| Deel | Share |
| Bewaar deze plek | Save this place |
| Sluiten / Terug | Close / Back |
| Toon meer / minder | Show more / Show less |
| Ernstigste eerst | Most serious first |
| Wat het eerst begint | Starting soonest |
| Dichtbij | Nearest |
| Geen … gevonden | No … found |
| … worden geladen | Loading … |
| gegevens niet actueel | data may be out of date |
| advertentie | Advertisement |

## Page titles

Lead with the search term, keep titles at 60 characters or fewer, and put the answer in the
description. One page per subject: there is no separate "roadworks" and "road closures" page for
the same town.

- Place: `Roadworks and road closures in Shrewsbury today`
- Area: `Road closures in Norfolk today: map and list`
- Road: `M25 closures tonight and this weekend`; H1 `Is the M25 closed?`
- Street: `London Road, Sheffield: closed until Fri 18 Dec`

## Contract codes that stay Dutch

Never shown to a visitor, shared with the Dutch pipeline contract (`docs/build-contracts.md`):
`dicht`, `rijbaan`, `hinder`, `geen`, `onbekend`, `nvt` (impact and verdict); `werk`,
`afsluiting`, `file`, `incident`, `brug`, `evenement`, `overig` (category); the property names
`gemeente`, `woonplaats`, `prov`; road type `lokaal`. CSS custom properties derived from them
(`--v-dicht`, `--c-afsluiting`) stay as they are.

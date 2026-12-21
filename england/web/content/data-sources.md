---
slug: data-sources
layout: static
title: Data sources, licences and credits
description: Where the roadworks on {{site.name}} come from: Street Manager, National Highways and TfL, what each covers, how often it is read and its licence.
heading: Data sources, licences and credits
kicker: About
lead: {{site.name}} makes no traffic information of its own. Everything on the map comes from open data published by the public sector. This page lists every source, what it covers and what it leaves out, how often it is read, and the credit each licence asks for.
updated: 2026-12-09
---

## Publisher

{{publisher.sentence}} The publisher of {{site.longName}} ({{site.url}}) can be reached at [{{site.contactEmail}}](mailto:{{site.contactEmail}}); see also the [contact page](/contact/). {{publisher.registration}}

Independent. Not a government website. None of the organisations below runs this site or endorses its content; see the [disclaimer](/disclaimer/).

## Council and utility works: DfT Street Manager

**What it is.** Anyone who wants to dig up or work in a road in England, such as a water, gas, electricity or telecoms company or the council's own contractor, needs a permit from the highway authority, which for local roads is the council. Councils and utility companies record those permits and every notice that follows (works started, works stopped, dates changed) in Street Manager, a service of the Department for Transport. The Department publishes the permit notices as open data: as a stream of messages as they happen, and as a monthly archive.

**What the site takes from it.** A permit appears on the map while it is coming or running:

| What the latest notice says | What you see |
|---|---|
| Works in progress, planned end not yet reached | Active |
| Works in progress, planned end passed up to two days ago | Active, marked "probably", with "Was due to finish on …" |
| Works in progress, planned end passed two to 14 days ago | Overrunning: "Impact unclear", with "Was due to finish on …" |
| Works in progress, planned end more than 14 days ago | Not shown |
| Permit granted, start within 30 days | Planned |
| Permit granted, planned start passed up to three days ago, no start notice yet | Active, "start not confirmed" |
| Completed, cancelled, refused, revoked or not yet decided | Not shown |

Permits with a road closure or any form of traffic control (temporary traffic lights, stop/go boards, a closed lane, a contraflow, convoy working, priority signs, give and take) are drawn on the map and listed on every page. Permits for works partly in the road or off the road, without traffic control, are listed on the place pages only.

**What it doesn't have.** No working hours and no description of the works, so a closure counts for its whole period. No diversion routes. No road number, unless the street name starts with one (about 1.6% of permits in November 2026). Nothing on roads the council doesn't look after, such as private roads. National Highways' own road closure permits are left out, because National Highways publishes the same closures with their hours in its own feed (below).

**How often.** The notices arrive as they are sent, and the site reads them every {{refreshMinutes}} minutes. In November 2026, half of all works starts reached the open data within about 25 minutes of the work starting.

**Licence and credit.** Open Government Licence v3.0. Required credit: *Contains public sector information licensed under the Open Government Licence v3.0.*

## Motorways and major A roads: National Highways

**What it is.** The scheduled road closures that National Highways publishes for the strategic road network: the motorways and trunk A roads of England. The feed lists full closures for the next 14 days, one entry per stretch of road per night, and National Highways refreshes it once a day.

**What the site takes from it.** The nights of one closure on one road are joined into one notice, with each night's times. What is closed is read from the closure text: the whole road, one direction, only slip roads or link roads, lanes, or a contraflow. Where the wording leaves room for doubt, the heavier reading wins; where nothing in it can be recognised, the answer is "Impact unclear" (2 of the 559 closures in the feed of 9 December 2026). A "Diversion via …" sentence is shown as the diversion.

**What it doesn't have.** Unplanned closures, and most lane closures: National Highways publishes those through a separate feed that needs a key, which this site doesn't use yet. No incidents.

**How often.** A copy younger than an hour is reused. If the feed can't be reached, the last good copy is shown for up to 36 hours, after which these closures disappear from the site rather than showing old news.

**Licence and credit.** Open Government Licence. Required credit: *Contains public sector information licensed under the Open Government Licence v3.0.*

## London: Transport for London

**What it is.** The road disruptions Transport for London publishes through its Unified API: the disruptions it considers notable on London's roads, on its own red routes and on other London roads.

**What the site takes from it.** Works and closures, planned events such as marathons and parades, and live incidents: collisions, breakdowns and hazards. When a disruption closes a side street, that street gets a notice of its own. TfL's own advice to drivers is shown with the notice.

**How often.** Read on every refresh, every {{refreshMinutes}} minutes. If the feed can't be reached, the last list is shown for up to an hour.

**Licence and credit.** Required credits: *Powered by TfL Open Data* and *Contains OS data © Crown copyright and database rights 2016*.

## Areas and regions: Office for National Statistics

**What it is.** The boundaries of England's counties and unitary authorities (December 2025) and its nine regions (December 2025), from the Office for National Statistics geography portal, in their simplest drawn form. They are used when the site is built, to group places and roads into areas and regions and to put National Highways and Transport for London notices in the right area.

**Licence and credit.** Required credits: *Source: Office for National Statistics licensed under the Open Government Licence v.3.0* and *Contains OS data © Crown copyright and database right 2026*.

## The map: OpenFreeMap and OpenStreetMap

The background map comes from [OpenFreeMap](https://openfreemap.org), which serves map tiles made with OpenMapTiles from [OpenStreetMap](https://www.openstreetmap.org/copyright) data (ODbL). Required credit: *OpenFreeMap © OpenMapTiles Data from OpenStreetMap*.

## Search

The search box first looks in the site's own lists of roads, places and areas. A postcode, or a name the lists don't know, is looked up with [postcodes.io](https://postcodes.io), a free postcode service built on open data from the Office for National Statistics and Ordnance Survey. Only the text you typed is sent; see the [privacy notice](/privacy/).

## Credits on the map

The credits also appear, shortened, on every map: *{{site.attribution}}*.

## Software and services

- **Map software:** [MapLibre GL JS](https://maplibre.org), BSD 3-Clause licence, © MapLibre contributors; includes code from mapbox-gl-js v1.13 © 2020 Mapbox.
- **Icons:** [Lucide](https://lucide.dev), ISC licence.
- **Fonts:** Overpass (Red Hat) and IBM Plex Sans and IBM Plex Mono (IBM), under the SIL Open Font License 1.1 ([licence](/fonts/OFL.txt)). They are served from this site, so your browser makes no connection to a font service.
- **Hosting:** Cloudflare (Pages for the site, R2 for the data files). Visitor statistics, when switched on, through Cloudflare Web Analytics, which sets no cookies; see the [privacy notice](/privacy/).
- **Advertising:** Google AdSense. Personalised ads only with your consent; see the [cookie policy](/cookies/).

## How the site works

{{site.name}} is a static website with no database and no user accounts. An automated process collects the open data every {{refreshMinutes}} minutes, works out the answer for each notice, finds its place and area, and publishes compact files for the map. The files for each road and area are sent about once an hour, the smaller works for the place pages every six hours. The pages for roads, areas, places and streets are rebuilt several times a day from the same data, and your browser loads the latest notices when you open one. A page that has had nothing to show for 60 days (14 days for a town page) stays available, but search engines are asked not to list it.

What the site adds to the data is limited to three things: the place and area of each notice, the answer to "Can I get through?", and joining notices that belong together, such as the nights of one closure. It never changes what the source says.

## Copyright

Text, design and source code of {{site.name}} are © {{year}} {{site.name}}, unless stated otherwise. The roadworks data is open government data and does not belong to this site; to use it yourself, get it from the sources above under their own licences. You may always link to this site.

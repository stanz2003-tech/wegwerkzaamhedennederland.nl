---
slug: about
layout: static
title: About: roadworks in England on one map
description: What {{site.name}} is, where its roadworks and closure data comes from, how often it is updated, what it can't tell you and who makes it.
heading: About this site
kicker: About
lead: {{site.name}} puts the road closures and roadworks of England on one map and answers one question for each road, place and street: can I get through? It is free, needs no account or app, and is built from open government data.
updated: 2026-12-09
---

## What this site is

{{site.name}} is an independent map of everything that closes or slows down England's roads, now and in the weeks ahead. You see where a road is closed, where temporary traffic lights or a contraflow will slow you down, which motorways close tonight and what is planned for the weekend. Motorways and major A roads have their own page, such as [the M25](/road/m25/), and so does every council area and every town or village with works, down to single streets that are closed for two weeks or longer.

It is meant for anyone who drives: commuters checking their usual route, drivers planning a long trip or a night journey, delivery and lorry drivers, and residents who want to know why there are barriers in their street and for how long.

## Where the information comes from

Everything comes from open data published by the public sector:

- **Council and utility works**: the permits that councils grant for works on their roads, recorded in Street Manager, the Department for Transport's service, and published as open data.
- **Motorways and major A roads**: the planned closures National Highways publishes for the next 14 days.
- **London**: the road disruptions Transport for London publishes, including live incidents.

Area boundaries come from the Office for National Statistics, the map from OpenFreeMap and OpenStreetMap. Every source, what it covers and the credit its licence asks for are listed on [data sources](/data-sources/).

## How current it is

The map and the lists are refreshed every {{refreshMinutes}} minutes; the works on road, area and place pages about once an hour. National Highways updates its closures once a day. The time of the last update is shown on the map and on every page. If a source can't be reached, the site keeps showing the last good copy for a limited time (36 hours for National Highways, one hour for Transport for London) and then shows nothing from that source rather than old news.

What you see is what the authority or utility company has recorded. Works that finish early, run on or were never recorded may show late or not at all. The [frequently asked questions](/faq/) explain the most common cases.

## What this site doesn't do

- **No live incidents outside London.** No open source publishes collisions or breakdowns on local roads elsewhere in England, so the site doesn't pretend to have them.
- **No working hours for council works.** Permits have dates but no hours, so a closure counts for its whole period.
- **No diversion routes for council works.** The permit data has none. National Highways closures do come with a diversion.
- **No queues or journey times.** For those, your sat-nav and traffic radio are the better source.
- **No answers per vehicle.** The sources don't say whether a measure applies to lorries, buses or bikes, so the site answers for drivers. A closed footpath is shown as "Footpath closed".
- **No navigation.** Use the map to prepare. On the road, always follow the signs and the instructions of traffic officers and the police.

## Independent

Independent. Not a government website. {{site.name}} is a private project and is not run by, or connected with, the Department for Transport, National Highways, Transport for London, any council, Street Manager, Traffic England or one.network. The site is paid for by advertising from Google AdSense. Ads never appear above the answer to "Can I get through?" and never on top of the map. Personalised ads are shown only if you agree to them, and no data about visitors is sold. See the [privacy notice](/privacy/) and the [cookie policy](/cookies/).

## How the answer is checked

A map that says you can get through when the road is closed is worse than no map. So the software that turns notices into answers follows a few rules:

- **Never lighter than the source.** If a permit says "Road closure", the site says "Road closed", even when the works look small.
- **When in doubt, the heavier reading.** National Highways describes its closures in free text. The site reads that text phrase by phrase; where the wording leaves room for doubt, it takes the reading that closes more. Tested on all 559 closures of the National Highways feed of 9 December 2026, the site could not read 2, and those say "Impact unclear" rather than guess.
- **Tested on real feeds.** The reading of Transport for London disruptions was checked on two complete feeds, of 112 and 102 disruptions, before launch: every one received an answer.

Mistakes found are fixed and recorded on [what's new](/whats-new/). How to read a notice is explained in the [help](/help/) guides.

## Who makes it

{{publisher.byline}} The same publisher has run a map of roadworks in the Netherlands since September 2026, and {{site.name}} is built on the same software, rewritten for England's data, roads and words. The traffic data itself is refreshed automatically all day.

Questions, comments or spotted a mistake? See the [contact page](/contact/). Mistakes in the roadworks data itself are fixed fastest by the highway authority; the contact page explains how.

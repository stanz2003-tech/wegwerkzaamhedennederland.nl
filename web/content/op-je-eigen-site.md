---
slug: op-je-eigen-site
layout: static
title: Kaart met wegwerkzaamheden op je eigen site
description: Zet een kaartje met de wegwerkzaamheden en afsluitingen van jouw gemeente op je eigen website of intranet. Gratis, zonder advertenties en zonder cookies.
heading: Kaartje op je eigen site
kicker: Voor gemeenten, dorpsraden en lokale media
lead: Met één regel code staat er een kaartje met de wegwerkzaamheden in jouw gemeente op je eigen website of intranet. Het werkt zichzelf bij, toont geen advertenties en zet geen cookies.
updated: 2026-12-21
---

## Wat je krijgt

- Een kaart die precies op jouw gemeente is ingezoomd, met alles wat nu dicht is of hinder geeft en wat binnen een week begint (lichter getekend).
- Wie met de muis over een melding gaat, ziet wat er dicht is, waar en tot wanneer. Op een telefoon: houd je vinger op de melding.
- Wie klikt of tikt, komt in een nieuw tabblad bij die melding op {{site.name}}, met de omleiding en de planning. Je eigen pagina blijft open.
- Onderaan staat hoeveel meldingen er nu zijn en wanneer de gegevens zijn bijgewerkt. De kaart haalt elke tien minuten nieuwe gegevens op.
- Geen advertenties, geen cookies, geen toestemmingsmelding. Het kaartje wordt nooit in zoekmachines opgenomen.

## De code

Plak dit op de plek waar het kaartje moet komen. Vervang `altena` door jouw gemeente:

```html
<iframe src="https://www.wegwerkzaamhedennederland.nl/kaartje/?gemeente=altena"
        title="Wegwerkzaamheden in de gemeente"
        width="100%" height="450" style="border:0" loading="lazy"></iframe>
```

De naam van je gemeente staat in het adres van je gemeentepagina: zoek je gemeente op bij [plaatsen en gemeenten](/plaatsen/) en neem het laatste deel van het adres over. Voor Súdwest-Fryslân is dat bijvoorbeeld `sudwest-fryslan`, voor 's-Hertogenbosch `s-hertogenbosch`.

Een hoogte tussen 350 en 600 pixels werkt het best. Het kaartje past zich aan de breedte aan, ook op een telefoon.

## Vragen of een versie voor jouw werkgebied

Wil je een kaartje voor een ander gebied dan een gemeente, bijvoorbeeld een regio of een bedrijventerrein? Of werkt er iets niet? Mail naar [{{site.contactEmail}}](mailto:{{site.contactEmail}}).

De gegevens komen uit open data van het NDW; lees [waar de data vandaan komt](/uitleg/waar-komt-de-data-vandaan/).

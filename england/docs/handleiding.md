# Handleiding: Roadworks England eenmalig installeren

Roadworks England is de Engelse zus van Wegwerkzaamheden Nederland: alle vergunde
wegwerkzaamheden en afsluitingen in Engeland op één kaart, met een pagina per weg, per gebied
(county of unitary authority), per plaats en per straat. De code staat al klaar in de map
`england/` van deze repository. Wat nog ontbreekt zijn de dingen die alleen jij kunt doen:
een domein kopen, accounts koppelen, sleutels aanmaken en één aanmelding bij de Britse overheid.

**Kosten:** alleen het domein (± € 5 per jaar voor een `.co.uk` bij Cloudflare). Al het andere valt binnen de
gratis limieten van Cloudflare en GitHub (§14).

**Tijd:** ± 2 uur werk, verspreid over een paar dagen, omdat de aanmelding bij Street Manager
(§5) en het domein even op zich laten wachten.

**Wie doet wat:**

| Stap | Wie | Hoe lang |
|---|---|---|
| 1. Domein kopen | jij (betalen) | 10 min |
| 2. Domein in Cloudflare | jij, of Claude met jouw ja | 20 min + wachten |
| 3. Opslag (R2) en sleutel | jij (sleutel aanmaken) | 15 min |
| 4. De ontvanger online zetten | samen op je laptop (Cloudflare-login) | 15 min |
| 5. Aanmelden bij Street Manager | jij (formulier onder je eigen naam) | 10 min + wachten op DfT |
| 6. Bewaking | jij | 5 min |
| 7. Instellingen in GitHub | jij (geheimen plakken) | 15 min |
| 8. Eerste vulling en eerste run | jij in de GitHub-app, of Claude | 1 uur wachten |
| 9–13. Vindbaar worden, statistieken, mail, AdSense, routeplanner | jij, met Claude | later |

Overal waar `<domein>` staat, vul je je eigen domein in, bijvoorbeeld `roadworksengland.co.uk`.

> **Stand op 19 december 2026.** Klaar: §1 (gekocht bij Cloudflare), §2 helemaal, §3.1 t/m 3.5
> (buckets, adres `data.roadworksengland.co.uk`, CORS, Cache Rule), §4 helemaal (de ontvanger
> draait op `https://roadworks-england-receiver.stanz2003.workers.dev`) en §11 (info@ stuurt door
> naar je Gmail). De twee sleutels van §4.5 staan in `roadworks-england-sleutels.txt` op je
> bureaublad, niet in de repository. Nog te doen door jou: §3.6 (R2-sleutel), §5 (Street
> Manager), §6, §7 en §8.

---

## 1. Domein kopen

Gekozen op 19 december 2026: **roadworksengland.co.uk**, in de lijn van je andere sites
(wegwerkzaamhedennederland.nl en wegwerkzaamhedenbelgie.be). Die naam staat al in de code.

1.1 Koop de naam bij Cloudflare, in hetzelfde account als de Nederlandse site: dashboard →
**Domains** → **Registrations** → **Buy domain** → typ `roadworksengland.co.uk` → **Add to cart**
→ **Continue to checkout**. Je vult zelf je contactgegevens (de eigenaar van het domein) en je
betaalgegevens in. Cloudflare rekent de kostprijs: $ 5,30 per jaar op 19 december 2026, ook bij
verlengen (TransIP vroeg € 24,99 plus btw per jaar). Iedereen mag een `.co.uk` kopen; je hoeft
niet in het Verenigd Koninkrijk te wonen.

1.2 Kies je toch een andere naam, zeg het tegen Claude: die past dan de naam in de site aan
(`england/web/site.config.json` en een handvol andere bestanden, met de tests).

---

## 2. Domein in Cloudflare

Dit gaat net als bij de Nederlandse site (`docs/handleiding.md` §3), in hetzelfde
Cloudflare-account. **Gekocht bij Cloudflare (§1.1)?** Dan staat het domein er al: sla 2.1 en
2.2 over en begin bij 2.3.

2.1 Cloudflare-dashboard → **Add a domain** → typ `<domein>` → plan **Free** → Cloudflare toont
twee *nameservers*.

2.2 Je registrar (bijvoorbeeld TransIP) → je domein → **Nameservers** → vervang ze door de twee van Cloudflare → opslaan.
Na een paar minuten tot een paar uur staat het domein in Cloudflare op **Active**.

2.3 Domein → **SSL/TLS** → *Overview* → **Full (strict)**. Daarna **SSL/TLS** → *Edge
Certificates* → **Always Use HTTPS** aan.

2.4 Domein → **Caching** → *Configuration* → **Browser Cache TTL** → **Respect Existing
Headers**. Zonder deze instelling houden browsers de data vier uur vast en ziet een bezoeker
oude wegwerkzaamheden.

2.5 Het adres zonder `www` doorsturen: domein → **Rules** → *Templates* → **Redirect from Root to
WWW** → *Deploy* **(controleer** de plaats van de sjablonen**)**.

---

## 3. Opslag: twee R2-buckets en één sleutel

De pipeline zet elke 20 minuten de kaartbestanden in R2. Engeland krijgt twee buckets:

- `roadworks-england-data`: de openbare data, voor bezoekers bereikbaar op `data.<domein>`;
- `roadworks-england-state`: het geheugen van de pipeline (welke vergunningen open staan). Dit is
  niet voor bezoekers en krijgt dus **geen** eigen adres.

3.1 **Data-bucket.** Dashboard → **R2** → **Create bucket** → naam `roadworks-england-data` →
*Location* **Automatic** → **Create bucket**.

3.2 **Adres koppelen** (pas als het domein *Active* is). Bucket → **Settings** → **Custom
Domains** → **Add** → `data.<domein>` → *Connect domain*. Laat *Public Development URL* (`r2.dev`)
uit.

3.3 **CORS-regel.** Bucket → **Settings** → **CORS Policy** → **Add CORS policy** → plak:

```json
[
  {
    "AllowedOrigins": ["*"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag", "Content-Length"],
    "MaxAgeSeconds": 86400
  }
]
```

3.4 **Cache Rule.** Domein `<domein>` → **Caching** → **Cache Rules** → **Create rule** → naam
`R2 data cache` → *Custom filter expression* → **Hostname** *equals* `data.<domein>` → *Eligible
for cache* → *Edge TTL*: **Use cache-control header if present, bypass cache if not** → *Browser
TTL*: **Respect origin** → **Deploy**. Precies zoals bij de Nederlandse site (§4.7 daar).

3.5 **Geheugen-bucket.** **Create bucket** → naam `roadworks-england-state` → **Automatic** →
**Create bucket**. Verder niets: geen adres, geen CORS.

3.6 **Sleutel voor GitHub.** **R2** → *Account details* → **API tokens** → **Manage** → **Create
Account API token** → naam `roadworks-england-github` → *Permissions*: **Object Read & Write** →
*Specify bucket(s)*: alleen `roadworks-england-data` **en** `roadworks-england-state` → geen
vervaldatum → **Create API Token**. Kopieer meteen **Access Key ID** en **Secret Access Key**: de
Secret zie je maar één keer. Die twee plak je in §7 in GitHub, nergens anders.

---

## 4. De ontvanger online zetten

Street Manager (de Britse overheid) zoekt je niet op: het **stuurt** elke wijziging aan een
vergunning naar een adres dat jij opgeeft. Dat adres is "de ontvanger", een klein programma bij
Cloudflare (Worker met een D1-database, gratis). Het bewaart de berichten zeven dagen, en de
pipeline haalt ze elke 20 minuten op.

Dit moet op je laptop, omdat het een Cloudflare-login vraagt. Claude kan de opdrachten voor je
klaarzetten; jij logt in.

4.1 Open PowerShell in de map van de repository en ga naar de ontvanger:

```powershell
cd england/infra/receiver
```

4.2 Inloggen bij Cloudflare (er opent een browservenster; klik *Allow*):

```powershell
npx wrangler@4 login
```

4.3 De database maken:

```powershell
npx wrangler@4 d1 create roadworks-england-receiver
```

Je krijgt een regel met `database_id = "…"`. Geef die waarde aan Claude, of zet hem zelf in
`england/infra/receiver/wrangler.toml` op de plek van `REPLACE-WITH-THE-ID-FROM-WRANGLER-D1-CREATE`.
Dit is geen geheim.

4.4 Online zetten:

```powershell
npx wrangler@4 deploy
```

Wrangler toont het adres, in de vorm `https://roadworks-england-receiver.<jouw-naam>.workers.dev`.
Noteer het: dat wordt `EN_RECEIVER_URL` in §7.

4.5 Twee geheime sleutels maken. Deze opdracht maakt een willekeurige reeks; draai hem twee keer
en noteer beide uitkomsten apart (*sleutel A* en *sleutel B*):

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

4.6 Sleutel A wordt het geheime deel van het adres voor Street Manager, sleutel B het wachtwoord
waarmee de pipeline de berichten ophaalt. Zet ze in Cloudflare (plak de sleutel als erom gevraagd
wordt):

```powershell
npx wrangler@4 secret put SNS_KEY
```

```powershell
npx wrangler@4 secret put EXPORT_TOKEN
```

4.7 **Controle.** Open `https://roadworks-england-receiver.<jouw-naam>.workers.dev/` in de
browser. Je ziet: *Roadworks England: Street Manager receiver*.

Het adres voor Street Manager is nu
`https://roadworks-england-receiver.<jouw-naam>.workers.dev/sns/<sleutel A>`. Geef dat adres
alleen aan Street Manager: wie het kent, kan er berichten naartoe sturen (ze worden wel gecontroleerd
op de handtekening van Amazon, dus nepberichten komen er niet door).

4.8 **Extra bescherming (optioneel, later).** Elk verzoek aan de ontvanger telt mee voor de gratis
grens van 100.000 per dag, ook een verzoek van een vreemde. Op een drukke werkdag gebruikt Street
Manager er al ± 50.000. Wie het adres vindt en het bestookt, kan de grens dus opmaken; de gemiste
berichten komen dan pas met het maandarchief terug. Wil je dat uitsluiten: geef de ontvanger een
eigen adres onder je domein (Worker → **Settings** → **Domains & Routes** → **Add** → *Custom
domain* `receiver.<domein>`) en maak bij het domein één **Rate limiting rule** (**Security** →
**WAF** → *Rate limiting rules*; één regel is gratis) voor dat adres, bijvoorbeeld 100 verzoeken per
10 seconden per IP-adres. Zet daarna `EN_RECEIVER_URL` op het nieuwe adres en meld het nieuwe
adres bij Street Manager. Zolang er niets misgaat, is dit niet nodig.

---

## 5. Aanmelden bij Street Manager open data

Dit doe je zelf, onder je eigen naam: het is een aanvraag bij het Britse ministerie van Verkeer
(Department for Transport, DfT).

5.1 Doe dit pas als de ontvanger online staat (§4.7): de bevestigingslink die Amazon stuurt, werkt
maar drie dagen. Mist de ontvanger hem, dan moet je je opnieuw aanmelden.

5.2 Zoek op **"Street Manager open data"** en open de pagina *Open Data Overview* op
gov.uk (*Plan and manage roadworks information*). Onder *Registration and onboarding approach*
staat een link naar de **Open Data registration page**. Daar meld je het adres aan en accepteer je
de gebruiksvoorwaarden (*Terms of Use*).

5.3 Het formulier heet *Create account*
(`https://www.manage-roadworks.service.gov.uk/open-data-onboarding`). Vul in:
- je naam, bij *Organisation* `Roadworks England`, en een e-mailadres (info@ van de site mag);
- bij *topics* alleen **Permit**. Pas als je dat vakje aanvinkt, verschijnt het veld *Endpoint for
  permit notifications*: daar komt het adres uit §4.7 (met `/sns/<sleutel A>` erachter). Meldt DfT
  je ook aan voor *activity* en *section 58*, dan is dat geen probleem: de ontvanger bevestigt
  alleen *permit* en negeert de rest;
- bij gebruik **Commercial use** en **Data aggregation** (de site heeft advertenties);
- het vinkje bij de voorwaarden, dan **Submit application**. DfT verwerkt de aanvraag binnen één
  werkdag. Ingediend op 19 december 2026.

5.4 Na de goedkeuring stuurt Amazon een bevestigingsbericht naar de ontvanger; die bevestigt
zelf. Vanaf dat moment komen er berichten binnen (op een werkdag ± 50.000). Controle:
`meta.json` → `sources.streetManager.messages` is groter dan 0, of Cloudflare-dashboard →
**Workers & Pages** → `roadworks-england-receiver` → **Logs**.

5.4a Komen er geen berichten, dan schrijft de ontvanger elk bevestigingsbericht met de afloop in een
logboek in de database, inclusief de bevestigingslink (sinds 21 december 2026). Lezen gaat op je
laptop in `england/infra/receiver`:

```
npx wrangler@4 d1 execute roadworks-england-receiver --remote --command "SELECT * FROM sns_journal ORDER BY id DESC LIMIT 20"
```

- `confirmed`: het abonnement is bevestigd. Komt er toch niets, vraag het DfT dan via het ticket.
- `confirmation failed: …`: open de `subscribe_url` binnen drie dagen één keer in je browser.
- `refused: topic`: DfT stuurde een ander onderwerp dan *permit*. Dat klopt, mits er ook een
  regel voor *permit* staat.
- Een leeg logboek: er is niets aangekomen. Vraag DfT dan of het endpoint-adres klopt en of ze de
  bevestiging opnieuw willen sturen.

5.5 Tot de aanmelding rond is, werkt de site al wel: met de maandarchieven van Street Manager
(§8.1), National Highways en TfL. Alleen nieuwe vergunningen komen er dan pas een maand later bij.

---

## 6. Bewaking

Maak bij healthchecks.io (hetzelfde account als voor de Nederlandse site) een tweede check:
**Add Check** → naam `Roadworks England` → *Period* **20 minutes** → *Grace Time* **30
minutes** → *Save*. Kopieer de ping-URL (`https://hc-ping.com/…`): dat wordt
`EN_HEALTHCHECK_URL`. Je krijgt een mail als de Engelse data 50 minuten niet ververst is.

---

## 7. Instellingen in GitHub

GitHub → de repository → **Settings** → *Secrets and variables* → **Actions**.

7.1 **Secrets** (tabblad *Secrets* → **New repository secret**):

| Name | Waarde |
|---|---|
| `EN_R2_ACCESS_KEY_ID` | Access Key ID uit §3.6 |
| `EN_R2_SECRET_ACCESS_KEY` | Secret Access Key uit §3.6 |
| `EN_R2_BUCKET` | `roadworks-england-data` |
| `EN_R2_STATE_BUCKET` | `roadworks-england-state` |
| `EN_RECEIVER_URL` | het adres uit §4.4, **zonder** `/sns/…` en zonder slash aan het eind |
| `EN_RECEIVER_TOKEN` | sleutel B uit §4.5 |
| `EN_HEALTHCHECK_URL` | de ping-URL uit §6 |

Deze staan er al voor de Nederlandse site en gelden ook voor Engeland: `R2_ACCOUNT_ID`,
`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`.

7.2 **Variabelen** (tabblad *Variables* → **New repository variable**):

| Name | Waarde |
|---|---|
| `EN_DATA_BASE` | `https://data.<domein>/v1/` (met slash aan het eind) |
| `EN_PAGES_PROJECT` | `roadworks-england` |
| `EN_SITE_URL` | `https://www.<domein>/` |

7.3 **De wekker.** **Settings** → **Environments** → **New environment** → naam
`wekker-england` → *Configure environment* → **Wait timer** aan, **15** minuten → *Save
protection rules*. De wekker zorgt dat de data elke ± 20 minuten ververst (15 minuten wachten
plus de run zelf), net als bij de Nederlandse site.

Zolang deze instellingen ontbreken, doen de Engelse taken in GitHub niets: ze worden groen met de
melding "not configured yet". Je krijgt dus geen foutmails.

---

## 8. Eerste vulling en eerste run

Doe dit nadat §3 en §7 klaar zijn. Alles via **Actions** in de GitHub-app of op github.com.

8.1 **Geheugen vullen.** **Actions** → **Archive England** → **Run workflow** → bij *Months*:
de laatste drie volle maanden, met spaties ertussen, bijvoorbeeld `2026-09 2026-10 2026-11` →
**Run workflow**. Dit downloadt de maandarchieven van Street Manager (± 1 GB per maand) en duurt
30 tot 60 minuten. Waarom drie: een werk staat alleen in het archief van een maand waarin er iets
aan veranderde. Een lang werk dat in september begon en daarna geen bericht meer gaf, mist
anders. Hoeveel dat er met één maand zouden zijn, is niet gemeten; drie maanden kost alleen wat
meer wachttijd.

8.2 **Eerste data.** Is 8.1 groen: **Actions** → **Data England** → **Run workflow**. Na ± 5
minuten staat de data in R2. Controle: open `https://data.<domein>/v1/meta.json`; bovenaan staat
`"generated"` met de tijd van nu (in UTC). Vanaf nu draait de keten vanzelf elke ± 20 minuten.

Wordt de run rood met "Validation floor not met", dan is het geheugen leeg (8.1 nog niet gedaan of
mislukt). Dat is expres: de site publiceert dan niets in plaats van een halve kaart.

8.3 **De website.** **Actions** → **Deploy England** → **Run workflow**. De eerste run maakt het
Pages-project `roadworks-england` zelf aan. Daarna: Cloudflare → **Workers & Pages** →
`roadworks-england` → **Custom domains** → **Set up a custom domain** → `www.<domein>` → en
nog een keer voor `<domein>`.

8.4 **Controle.** Open `https://www.<domein>`. De kaart toont heel Engeland, en onderaan staat
"Updated … min ago". De website wordt daarna vier keer per dag opnieuw gebouwd.

8.5 **Het gat dichten.** Tussen het einde van de maand uit 8.1 en de dag van de aanmelding (§5)
mist het geheugen berichten. Dat lost zichzelf op: op de 2e, 9e en 23e van elke maand speelt
**Archive England** het archief van de vorige maand af (Street Manager publiceert het meestal op
de 1e, soms weken later).

---

## 9. Vindbaar worden

9.1 **Google Search Console.** search.google.com/search-console → **Add property** → **Domain**
→ `<domein>`. Google vraagt een TXT-record; met Cloudflare kan Search Console dat meestal zelf
toevoegen (knop *Verify via Cloudflare*). Daarna **Sitemaps** → `sitemap.xml` → *Submit*.

9.2 **Bing.** bing.com/webmasters → **Import from Google Search Console**. IndexNow (Bing en
anderen) gaat automatisch: de taak **IndexNow England** meldt elke ochtend de nieuwe pagina's.

9.3 **Indexering aanvragen.** Klik in de eerste weken elke dag ± 10 keer op *Indexering
aanvragen* voor de belangrijkste pagina's (de grote gebieden, M25, M1, M6, Londen). Claude kan de
lijst klaarzetten.

---

## 10. Bezoekersstatistieken

Cloudflare → **Analytics & Logs** → **Web Analytics** → **Add a site** → `www.<domein>` → kies
het **JS-fragment** (niet de automatische installatie: die telde bij de Nederlandse site een maand
lang 0). Geef het *token* uit het fragment aan Claude; dat komt in
`england/web/site.config.json` (`analytics.token`). Het token is geen geheim.

---

## 11. Mail: info@<domein>

Cloudflare → domein → **Email** → **Email Routing** → aanzetten (Cloudflare zet zelf de
MX-records) → regel **info@<domein>** → doorsturen naar je eigen Gmail. Test met een mail vanaf
een ander adres. Het adres staat op de contact- en privacypagina's van de site.

---

## 12. AdSense

12.1 **Site toevoegen.** AdSense → **Sites** → **Add site** → `<domein>`. Het is hetzelfde
account als de Nederlandse site (`pub-2154960775763414`); het bestand `ads.txt` staat er al.

12.2 **Toestemming voor cookies.** In het Verenigd Koninkrijk mogen advertentiecookies alleen
met toestemming (de toezichthouder ICO is daar streng in; boetes tot £ 17,5 miljoen). Google
eist daarom in het VK, net als in de EU, een toestemmingsmelding van een goedgekeurde aanbieder.
De eenvoudigste: AdSense → **Privacy & messaging** → **European regulations** → bericht maken of
het bestaande bericht ook voor `<domein>` aanzetten **(controleer** de namen in het menu**)**.
Zet daarin de knop **Do not consent** (niet toestemmen) aan: de cookiepagina van de site belooft
bezoekers dat ze kunnen weigeren, en de ICO eist dat weigeren even makkelijk is als toestemmen.
Zonder dat bericht toont Google in het VK hoogstens beperkte advertenties, die veel minder
opleveren. De melding komt mee met Google's advertentiecode; aan de site hoeft daarvoor niets te
veranderen.

12.3 **Wanneer beoordeling aanvragen?** Niet meteen. Wacht tot:
- de site minstens 3 tot 4 weken draait en de data elke dag vers is;
- Google een paar honderd pagina's heeft opgenomen (Search Console → *Pages*), waaronder *About*,
  *Contact*, *Privacy* en de gidsen;
- info@ werkt (§11).

Claude controleert dat vooraf met de checklist uit het AdSense-draaiboek. De klik op
*Beoordeling aanvragen* doe jij, of Claude met jouw uitdrukkelijke ja.

12.4 **Na goedkeuring.** Maak per plek een eigen advertentieblok aan (Claude zegt welke) en zet
Auto ads op dezelfde manier als bij de Nederlandse site: **anker en zijbalken aan**,
**vignetten, in-page en intentie uit**, **Automatisch optimaliseren uit**.

---

## 13. Routeplanner (optioneel)

Sinds 19 december 2026 gebruikt de Engelse site dezelfde Geoapify-sleutel als de Nederlandse en
Belgische site (`ROUTING_URL`): in het Geoapify-project "Wegwerk" staat
`^https://(www\.)?roadworksengland\.co\.uk$` bij de toegestane adressen. De drie sites delen dan de
gratis limiet van 3.000 routes per dag. Wordt Engeland druk, maak dan een eigen sleutel; die gaat
vóór de gedeelde:

13.1 myprojects.geoapify.com → je bestaande account → **nieuw project** "Roadworks England" →
kopieer de **API key**.

13.2 Beperk de sleutel tot `https://www.<domein>` (bij de sleutel → *restrictions*).

13.3 GitHub → *Variables* → `EN_ROUTING_URL` =
`https://api.geoapify.com/v1/routing?apiKey=<sleutel>` → **Actions** → **Deploy England** →
**Run workflow**.

Zonder `EN_ROUTING_URL` én zonder `ROUTING_URL` toont de site geen routeknop; de rest werkt gewoon.

---

## 14. Kosten en limieten

| Wat | Gratis limiet | Engeland gebruikt |
|---|---|---|
| R2-schrijfacties | 1.000.000 per maand, **gedeeld** met Nederland (± 610.000) en België (60.000–150.000, schatting) | hoogstens 185.000 per maand (`england/docs/spec.md` §6) |
| R2-opslag | 10 GB | < 1 GB |
| Workers-verzoeken (ontvanger) | 100.000 per dag | ± 50.000 op de drukste werkdag |
| D1-schrijfacties | 100.000 per dag | ± 35.000 per werkdag |
| D1-opslag | 500 MB | ± 200 MB (zeven dagen) |
| Pages | 20.000 bestanden per site | de generator blijft eronder |
| GitHub Actions | gratis voor een openbare repository | ± 72 korte runs per dag |

Kijk na de eerste volle maand in Cloudflare → **R2** → *Metrics* → *Class A operations*. Samen
met Nederland en België moet dat onder de 1.000.000 blijven; de drie samen komen op ± 830.000, in het slechtste geval ± 945.000,
dus de ruimte is klein. Zie je meer dan 950.000, vraag Claude dan om de Engelse weg- en
gebiedsbestanden om de twee uur te laten versturen in plaats van elk uur (`spec.md` §6). Gaat
het er toch overheen, dan rekent Cloudflare $ 4,50 per miljoen extra: een paar cent, de site
blijft gewoon werken.

---

## 15. Problemen oplossen

| Wat je ziet | Oorzaak | Wat te doen |
|---|---|---|
| Alle Engelse taken groen met "not configured yet" | een secret of variabele ontbreekt | §7; de melding noemt welke |
| **Data England** rood met "Validation floor not met" | het geheugen is leeg of kwijt | **Archive England** draaien met de laatste volle maand (§8.1), daarna **Data England** |
| **Data England** rood met "items fell from … to …" | het aantal werken zakte in twintig minuten met meer dan 40%: bijna altijd een beschadigd geheugen | eerst **Archive England** (§8.1). Weet je zeker dat de daling klopt, dan **Run workflow** met het vinkje *Publish even if …* |
| **Data England** rood bij de stap *Are the sources healthy?* met "receiver has failed" | de ontvanger antwoordt al twee uur niet, of `EN_RECEIVER_URL`/`EN_RECEIVER_TOKEN` klopt niet. De data wordt wel gepubliceerd, maar nieuwe werken komen er niet bij | adres openen (§4.7); `EXPORT_TOKEN` en `EN_RECEIVER_TOKEN` moeten gelijk zijn; zo nodig de ontvanger opnieuw online zetten (§4.4) |
| idem, met "dropped messages" (`"gap": true` in `meta.json`) | de keten lag meer dan een week stil | vanzelf opgelost op de 2e van de maand; sneller: **Archive England** met de huidige maand zodra die er is |
| Gele waarschuwing over National Highways of TfL | die bron antwoordt even niet; hun laatste lijst blijft een tijd staan (Highways 36 uur, TfL een uur) | niets: dat lost de bron zelf op |
| Geen nieuwe Data England-runs | de keten is gestopt | **Actions** → **Data England** → **Run workflow**; het schema (elk half uur) pakt hem ook vanzelf op |
| Data vers, maar de site toont oude data | cache of deploy | **Deploy England**-runs bekijken; Browser Cache TTL (§2.4) |

Voor een storing kun je Claude ook vragen: "de Engelse data is niet actueel". De stappen staan in
`CLAUDE.md` en werken voor Engeland hetzelfde, met `data-england.yml` en `wekker-england.yml`.

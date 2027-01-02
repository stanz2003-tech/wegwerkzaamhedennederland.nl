# Handleiding: Wegwerk eenmalig installeren

Voor de eigenaar, zonder technische voorkennis. De nummers komen overeen met de checklist in
`README.md`. Menu-namen staan in het Engels omdat de dashboards van GitHub en Cloudflare Engels
zijn. De klikpaden zijn op 8 september 2026 gecontroleerd in de officiële documentatie;
onderdelen die niet letterlijk te controleren waren zijn gemarkeerd met **(controleer)**.
Ziet een scherm er anders uit, zoek dan op de genoemde term — namen veranderen zelden helemaal.

Werkwijze: houd tijdens de installatie een **privé-notitie** bij (bijvoorbeeld in je
wachtwoordmanager) met de waarden uit de tabel hieronder. Zet ze **nooit** in een bestand in deze
map: de repository is openbaar.

| Waarde | Waar je hem vandaan haalt | Waar hij naartoe gaat |
|---|---|---|
| Domeinnaam | §2 | overal |
| Cloudflare Account ID | §4.3 | GitHub-secrets `R2_ACCOUNT_ID` en `CLOUDFLARE_ACCOUNT_ID` |
| R2 Access Key ID + Secret Access Key | §4.6 | `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` |
| Bucketnaam (`wegwerk-data`) | §4.2 | `R2_BUCKET` |
| Cloudflare API-token voor Pages | §5.2 | `CLOUDFLARE_API_TOKEN` |
| Pages-projectnaam (`wegwerk`) | §5.1 | variabele `CF_PAGES_PROJECT` |
| healthchecks.io ping-URL | §6.1 | `HEALTHCHECK_URL` |
| Data-URL `https://data.<domein>/v1/` | §4.4 | variabele `DATA_BASE` |
| GitHub-token `wegwerk-waakhond` + vervaldatum | §7.4 | Worker-secret `GITHUB_TOKEN` (niet in GitHub) |
| healthchecks.io ping-URL van de waakhond | §7.4 | Worker-secret `HEALTHCHECK_URL` |

Vervang overal `<domein>` door je echte domeinnaam, bijvoorbeeld `wegwerkzaamhedennederland.nl`.

---

## 1. GitHub: account, repository en code publiceren

**Waarom publiek?** GitHub Actions (de "gratis computer" die elke 5 minuten de data ophaalt) is
alleen voor publieke repositories gratis en onbeperkt. Er staan geen geheimen in de code; de
wachtwoorden en tokens komen in de afgeschermde *Secrets* (§7).

1.1 **Account.** Ga naar github.com → *Sign up*. Bevestig je e-mailadres. Zet tweestapsverificatie
aan (*Settings > Password and authentication*) en bewaar de herstelcodes.

1.2 **GitHub Desktop.** Download van desktop.github.com, installeer, en meld je aan
(*File > Options > Accounts > Sign in*).

1.3 **Deze map toevoegen.** In GitHub Desktop: *File > Add local repository…* → *Choose…* →
kies de map `Wegwerkzaamheden Nederland.nl` → *Add repository*. (Je kunt de map ook op het
venster slepen. Meldt Desktop "This directory does not appear to be a Git repository", klik dan
op *create a repository here instead*.)

1.4 **Eerste commit.** Links staat het tabblad *Changes* met alle bestanden aangevinkt. Typ
onderin bij *Summary* bijvoorbeeld `Eerste versie` en klik **Commit to main**.

> **Kijk eerst of er niets groots tussen staat.** Heeft iemand de pipeline al eens op deze
> computer laten draaien, dan kan de map `pipeline/cache/last/` in de lijst staan met
> bestanden als `planning.ndjson` van tientallen megabytes. Die horen er niet in: haal het
> vinkje bij `pipeline/cache/last` weg (of verwijder de map van je schijf) vóór je commit.
> De drie kleine bestanden `pipeline/cache/etags.json`, `geocode.json` en
> `bruggen-seen.json` mógen wel mee — die heeft de pipeline nodig.

1.5 **Publiceren.** Klik bovenin op **Publish repository**. Naam: bijvoorbeeld `wegwerk`.
Haal het vinkje bij **Keep this code private** weg (anders is Actions niet gratis). Klik
**Publish repository**.

1.6 **Controleren.** Open github.com/<jouw-naam>/wegwerk. Tabblad **Actions**: links staan de
workflows *CI*, *Data* en *Deploy*. *CI* draait meteen een keer (moet groen worden). *Data* start
vanaf nu elke 5 minuten, maar meldt tot §7 netjes "not configured yet" en slaat de run over (grijs,
geen fout). *Deploy* wordt één keer rood met "Missing repository settings" — dat hoort, tot §7.

1.7 **Instelling (alleen als het nodig blijkt).** De workflow *Data* schrijft kleine
cache-bestanden terug in de repository. Faalt de stap *Commit updated caches* met "403", zet dan
*Settings > Actions > General > Workflow permissions* op **Read and write permissions** → *Save*.
Normaal is dit niet nodig, omdat de workflow zelf om die rechten vraagt.

---

## 2. Domein bestellen bij TransIP

2.1 Ga naar transip.nl → zoek `wegwerkzaamhedennederland.nl` → *Bestellen*. Maak een account en
betaal. Prijs (8 september 2026): €0,49 voor het eerste jaar, daarna €16,50 per jaar excl. btw
(één weergave toonde €14,99; controleer bij het bestellen). Cloudflare Registrar biedt geen `.nl`
aan, daarom TransIP.

2.2 Optioneel: bestel ook `wegwerkzaamheden-nederland.nl` als reservedomein/doorverwijzing.
De overige vrije namen uit `docs/onderzoek.md` §8 (`wegwerkkaart.nl`, `isdewegdicht.nl`,
`wegdicht.nl`) zijn merk- en campagneopties, niet nodig.

2.3 Controleer in het TransIP-controlepaneel dat **automatisch verlengen** aan staat
**(controleer** de plek: *Domein* → domeinnaam → instellingen/verlenging**)**. Zet een tweede
betaalmethode of herinnering in je agenda; een verlopen domein is het grootste risico.

---

## 3. Cloudflare-account en domein koppelen

3.1 **Account.** Ga naar dash.cloudflare.com/sign-up, maak een account (gratis) en bevestig je
e-mail. Zet ook hier tweestapsverificatie aan (*My Profile > Authentication*).

3.2 **Domein toevoegen.** Dashboard → **Domains** (linker menu; heet soms *Websites*) →
**Onboard a domain** (of *Add a domain*) → typ het domein zonder `www` → laat *Quick scan for DNS
records* aan **(controleer)** → *Continue* → kies het **Free**-plan → *Continue*. Op het scherm
*Review DNS records* mag de lijst leeg zijn; wat TransIP eventueel heeft aangemaakt (parkeerpagina)
mag weg. *Continue*.

3.3 **Nameservers.** Cloudflare toont nu twee nameservers in de vorm `naam.ns.cloudflare.com`.
Log in bij TransIP → **Domein** (of *Domein & Hosting*) → klik op de domeinnaam → scroll naar
**DNS instellingen** → **Nameservers** → kies eigen/andere nameservers, vul de twee van Cloudflare
in → **Opslaan**. TransIP meldt een verwerkingstijd van 4 tot maximaal 24 uur. Staat bij TransIP
DNSSEC aan, zet dat dan éérst uit **(controleer)**; anders werkt de overstap niet.

3.4 **Klaar.** Cloudflare mailt "…is now active on a Free plan" en het domein staat op *Active*.
Ga pas dan verder met §4.4 en §5.3 (subdomeinen koppelen). De rest van §4 kun je alvast doen.

3.5 **Beveiliging (aanbevolen).** Domein → *SSL/TLS* → *Overview*: **Full (strict)**.
*SSL/TLS > Edge Certificates*: **Always Use HTTPS** aan. **(controleer** standaardwaarden**)**.

3.6 **Reservedomein (optioneel).** Voeg `wegwerkzaamheden-nederland.nl` net zo toe (3.2–3.3) en
laat het doorverwijzen: domein → *Rules* → *Redirect Rules* → *Create rule* → naam `Naar
hoofddomein` → *All incoming requests* → *Dynamic* → expression
`concat("https://www.wegwerkzaamhedennederland.nl", http.request.uri.path)` → statuscode 301 →
*Deploy*. Maak voor dat domein ook een DNS-record aan (*DNS > Records > Add record*: type `A`, naam
`@`, IPv4 `192.0.2.1`, *Proxied* aan) zodat de regel iets heeft om op te reageren **(controleer)**.

---

## 4. Cloudflare R2: bucket, subdomein, CORS, token en Cache Rule

R2 is de opslag waar de pipeline elke 5 minuten de kaartbestanden neerzet. Bezoekers halen ze op
via `https://data.<domein>/v1/…`.

4.1 **R2 activeren.** Dashboard → **Storage & databases** → **R2** → *Overview* → doorloop het
scherm om R2 aan je account toe te voegen (gratis plan). Cloudflare kan hierbij om een
betaalmethode vragen **(controleer)**; binnen de gratis limieten (10 GB opslag, 1 miljoen
schrijf- en 10 miljoen leesoperaties per maand) wordt niets afgeschreven. Ons gemeten gebruik
(13 september 2026): minder dan 100 MB opslag en ≈ 820.000 schrijfoperaties per maand — per run
(≈ 8.640 per maand) veranderen ≈ 50 kernbestanden, en de 692 weg- en gemeentebestanden worden
alleen geüpload op de ≈ 2.880 runs per maand waarin de NDW-planningsfeed is veranderd (dan
≈ 135 stuks). Dat is 82 % van de gratis grens; zet in je agenda om dit één keer per kwartaal te
bekijken (*R2 > Overview*). Zit het boven ± 950.000, dan kan een ontwikkelaar de weg- en
gemeentebestanden minder vaak laten uploaden (`infra/README.md`, "R2 Class A operations").

4.2 **Bucket maken.** *R2 > Overview* → **Create bucket** → naam `wegwerk-data` (kleine letters,
cijfers en streepjes; 3–63 tekens) → *Location*: **Automatic** (kies níet *Specify jurisdiction*;
doe je dat toch met *European Union*, voeg dan in §7 het extra secret `R2_JURISDICTION` = `eu`
toe) → *Default storage class*: Standard → **Create bucket**.

4.3 **Account ID.** Op de pagina *R2 > Overview* staat rechts **Account details** met je
**Account ID** (32 tekens) en een kopieerknop. Noteer het: dit wordt zowel `R2_ACCOUNT_ID` als
`CLOUDFLARE_ACCOUNT_ID`.

4.4 **Subdomein koppelen** (pas nadat het domein in Cloudflare *Active* is, §3.4). Klik op de
bucket → **Settings** → **Custom Domains** → **Add** → typ `data.<domein>` → *Continue* →
*Connect domain*. Cloudflare maakt het DNS-record zelf aan; na een minuut staat er *Active*.
Laat *Public Development URL* (`r2.dev`) **uit** — die is beperkt in snelheid.

4.5 **CORS-regel.** De site (`www.<domein>`) haalt data van een ander subdomein
(`data.<domein>`); browsers eisen daarvoor een CORS-regel op de bucket. Bucket → **Settings** →
**CORS Policy** → **Add CORS policy** → plak:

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

→ **Save**. (`*` is hier prima: het gaat om openbare open data.)

4.6 **API-token voor de pipeline.** *R2 > Overview* → **Account details** → **API tokens** →
**Manage** → **Create Account API token** (kies de account-variant als beide worden aangeboden)
→ naam `wegwerk-github-upload` → *Permissions*: **Object Read & Write** → *Specify bucket(s)*:
alleen `wegwerk-data` → *TTL*: **Forever** / geen vervaldatum **(controleer** de naam van de optie**)**
→ *Client IP Address Filtering*: leeg laten → **Create API Token**. Kopieer nu direct
**Access Key ID** en **Secret Access Key** — de Secret wordt maar één keer getoond. (Het lange
"Token value" bovenaan heb je niet nodig.) Noteer ook de getoonde endpoint-URL ter controle:
`https://<account-id>.r2.cloudflarestorage.com`.

4.7 **Cache Rule.** Cloudflare cachet JSON-bestanden standaard niet; met één regel wel, zodat
duizenden bezoekers de bestanden van Cloudflare krijgen en niet uit de bucket. Dashboard → jouw
domein → **Caching** → **Cache Rules** → **Create rule** → *Rule name* `R2 data cache` →
*When incoming requests match…*: **Custom filter expression** → *Field* **Hostname**, *Operator*
**equals**, *Value* `data.<domein>` → *Cache eligibility*: **Eligible for cache** → *Edge TTL*:
**Use cache-control header if present, bypass cache if not** → *Browser TTL*: **Respect origin** →
**Deploy**. De pipeline zet op elk bestand een `Cache-Control`-header (60 s voor live-data en
`meta.json`, 120 s voor bruggen, 300 s voor de rest), dus de cache volgt precies die tijden.

Zet daarnaast de **zone-brede** instelling **Caching → Configuration → Browser Cache TTL** op
**Respect Existing Headers**. De standaard (*4 hours*) overschrijft de `Cache-Control`-header van
elk bestand, zodat browsers `meta.json` vier uur vasthouden en de site verouderde data toont.
Dezelfde instelling laat ook de website zelf haar eigen cachetijden houden: het bestand
`web/public/_headers` zegt dat de scripts, stijlen (`/assets/…`) en lettertypen (`/fonts/…`) een
jaar in de browser mogen blijven (hun bestandsnaam verandert bij elke wijziging), en de pagina's
zelf bij elk bezoek opnieuw gecontroleerd worden.

4.8 **Controle (na §8).** Open in de browser twee keer `https://data.<domein>/v1/meta.json`.
Ziet een ontwikkelaar in de response-headers `cf-cache-status: HIT`, dan werkt de cache.

---

## 5. Cloudflare Pages: de website

De website wordt gebouwd en gepubliceerd door de GitHub-workflow *Deploy* (optie A, aanbevolen).
Optie B laat Cloudflare zelf bouwen; kies één van de twee.

5.1 **Projectnaam kiezen.** Bijvoorbeeld `wegwerk` (kleine letters, streepjes toegestaan). Deze
naam wordt de GitHub-variabele `CF_PAGES_PROJECT` (§7) en het gratis adres `wegwerk.pages.dev`. Je
hoeft het project **niet** zelf aan te maken: de eerste *Deploy*-run doet dat.

5.2 **API-token voor Pages.** Klik rechtsboven op je profielicoon → **My Profile** → **API
Tokens** → **Create Token** → onderaan **Create Custom Token** → *Get started* → naam
`wegwerk-github-deploy` → *Permissions*: **Account** · **Cloudflare Pages** · **Edit** →
*Account Resources*: *Include* · jouw account → *Client IP Address Filtering* en *TTL* leeg laten →
**Continue to summary** → **Create Token** → kopieer het token (één keer zichtbaar) →
`CLOUDFLARE_API_TOKEN`.

5.3 **Domeinen koppelen (na de eerste geslaagde Deploy, §8.3).** Dashboard → **Workers & Pages**
→ project `wegwerk` → tabblad **Custom domains** → **Set up a custom domain** → `www.<domein>` →
*Continue* → *Activate domain* (het DNS-record wordt automatisch toegevoegd omdat het domein al bij
Cloudflare staat). Herhaal voor `<domein>` zonder `www`.

5.4 **Eén hoofdadres.** De site gebruikt `https://www.<domein>` als officieel adres (zet dit in
`web/site.config.json` → `url`, zonder slash aan het eind, §9). Stuur het adres zonder `www`
door: domein → **Rules** → *Overview* → *Templates* → **Redirect from Root to WWW** → *Deploy*
**(controleer** de plaats van de sjablonen**)**.

5.5 **Optie B: Cloudflare bouwt zelf** (alleen als je optie A niet wilt). **Workers & Pages** →
**Create application** → **Pages** → **Connect to Git** → koppel je GitHub-account en kies de
repository → *Set up builds and deployments*: *Framework preset* **None**, *Build command*
`npm run build -w @wegwerk/web`, *Build output directory* `web/dist`, *Root directory* `/`,
*Environment variables*: `NODE_VERSION` = `24` en `VITE_DATA_BASE` = `https://data.<domein>/v1/` →
**Save and Deploy**. Daarna verplicht: project → **Settings** → **Build** → **Build watch paths** →
*Include paths*: `web/*`, `pipeline/static/*`, `package.json`, `package-lock.json`. Zonder deze
lijst start elke cache-commit van de *Data*-workflow (vele per dag) een build en zijn de 500
gratis builds per maand binnen een paar dagen op. Schakel in GitHub de workflow *Deploy* uit
(*Actions* → *Deploy* → knop met drie puntjes → *Disable workflow*) en sla de secrets
`CLOUDFLARE_*` en de variabelen uit §7 over.

---

## 6. Bewaking: e-mail als er iets stilvalt

6.1 **healthchecks.io (hartslag van de pipeline).** Ga naar healthchecks.io → *Sign Up* (plan
*Hobbyist*, gratis, 20 checks). Klik **Add Check** → *Name* `Wegwerk data-pipeline` → *Period*
**10 minutes** → *Grace Time* **20 minutes** → *Save*. Kopieer de ping-URL in de vorm
`https://hc-ping.com/xxxxxxxx-xxxx-…` → dit wordt `HEALTHCHECK_URL`. Controleer onder
**Integrations** dat je e-mailadres als integratie is toegevoegd en voor deze check aan staat
**(controleer:** bij een nieuw account staat het account-e-mailadres er meestal al**)**. De ping
komt van de *Wekker*-workflow, en alleen als de site antwoordt én de gepubliceerde data jonger is
dan 30 minuten — dus niet al zodra een taak groen werd. Zolang de keten elke tien minuten rondgaat
is de check *up*; blijft de ping 30 minuten uit (10 + 20), dan krijg je een e-mail "is DOWN", welke
schakel er ook stuk is: de pipeline, de upload, de CDN of de wekker zelf.

6.2 **UptimeRobot (is de site bereikbaar en vers?).** Ga naar uptimerobot.com → gratis account
(50 monitors, interval 5 minuten, e-mailalerts). Maak drie monitors met **New monitor**
**(controleer** veldnamen**)**:
1. type **HTTP(s)**, URL `https://www.<domein>/`, interval 5 minuten;
2. type **Keyword**, URL `https://data.<domein>/v1/meta.json`, keyword `generated`, alarm als het
   woord **niet** aanwezig is;
3. bij monitor 1 de optie voor **domain expiration** / **SSL & Domain expiry** aan (waarschuwt
   enkele weken voor het verlopen van het domein; het exacte aantal dagen staat niet in de
   gecontroleerde documentatie en is dus niet nagemeten).
Alerts gaan naar het e-mailadres van je account.

---

## 7. GitHub-secrets en -variabelen invullen

Ga naar github.com/<jouw-naam>/wegwerk → **Settings** (tabblad rechts; staat het er niet, kijk
onder *More*) → in de zijbalk onder *Security*: **Secrets and variables** → **Actions**.

7.1 **Secrets** (tabblad *Secrets* → **New repository secret** → *Name* exact zoals hieronder →
*Secret* = de waarde → **Add secret**). Herhaal voor elke regel:

| Name | Waarde |
|---|---|
| `R2_ACCOUNT_ID` | Account ID uit §4.3 |
| `R2_ACCESS_KEY_ID` | Access Key ID uit §4.6 |
| `R2_SECRET_ACCESS_KEY` | Secret Access Key uit §4.6 |
| `R2_BUCKET` | `wegwerk-data` |
| `HEALTHCHECK_URL` | ping-URL uit §6.1 |
| `CLOUDFLARE_ACCOUNT_ID` | hetzelfde Account ID als `R2_ACCOUNT_ID` |
| `CLOUDFLARE_API_TOKEN` | token uit §5.2 |
| `R2_JURISDICTION` | alleen als je in §4.2 een jurisdictie koos: `eu` |

7.2 **Variabelen** (tabblad **Variables** → **New repository variable**):

| Name | Waarde |
|---|---|
| `DATA_BASE` | `https://data.<domein>/v1/` — begint met `https://`, eindigt met `/` |
| `CF_PAGES_PROJECT` | `wegwerk` (§5.1) |
| `ROUTING_URL` | *optioneel*: leeg = FOSSGIS; met advertenties de Geoapify-link uit §12 |

Een typefout in een naam is de meest voorkomende fout: de *Data*-workflow zegt dan "not
configured yet: missing secret(s) …" en noemt de ontbrekende naam.

7.3 **De wekker (de pauze tussen twee runs).** GitHub voert zijn eigen tijdschema slecht uit — een
cron van elke vijf minuten leverde in september 2026 gemiddeld één run per vier uur op. Daarom
start elke *Data*-run aan het eind de *Wekker*-workflow, die acht minuten wacht, de site controleert
en dan de volgende *Data*-run start. Die acht minuten komen van een instelling, niet uit de code:
*Settings* → **Environments** → **New environment** → *Name* `wekker` → **Configure environment** →
vink **Wait timer** aan → `8` minuten → **Save protection rules**. Verder niets invullen. Wachten op
een wait timer kost geen tegoed en bezet geen runner.

Vergeet je dit, dan gaat er niets stuk: de *Wekker* ziet dat de vorige run te kort geleden begon,
geeft een gele waarschuwing ("Staat de wait timer … nog aan?") en stopt de keten. Het schema van
*Data* (twee keer per uur, om :07 en :37) neemt het dan over, en zodra de timer staat loopt de
keten vanzelf weer.

7.4 **De waakhond (start de keten opnieuw als GitHub hem laat vallen).** De keten van §7.3 is
vier keer stilgevallen (27 september, 30 oktober, 4 en 9 november 2026): GitHub raakte een run
kwijt of maakte de stap *Wekker zetten* niet aan, en liet op die avonden ook het reserveschema
van :07 en :37 vallen. Elke pagina meldde dan "gegevens niet actueel", tot iemand op
*Run workflow* klikte (9 november: van 18:17 tot 19:30). De waakhond doet die klik voor je. Het
is een klein programma bij Cloudflare (een *Worker*, gratis) dat elke vijf minuten kijkt:

- de data is hooguit 20 minuten oud → niets doen;
- de data is ouder, maar er wacht of loopt een *Wekker*- of *Data*-run → niets doen: de keten
  leeft, en een extra run lost een storing bij NDW of de upload niet op (zie §8.5);
- er loopt niets meer → *Data* starten op `main`, precies zoals *Run workflow*. Hangt er nog een
  run die al meer dan een uur "bezig" is, dan annuleert hij die eerst; anders blijft de nieuwe run
  erachter wachten.

Hooguit één herstart per 20 minuten, en een *Run workflow* van jezelf telt mee. Alleen als GitHub
een start helemaal kwijtraakt (dat gebeurde op 4 november), probeert hij het vijf minuten later
opnieuw. Een tweede keten kan hij niet starten. Met deze regels had hij op 9 november om 18:40 ingegrepen, zodat de
waarschuwing er niet was gekomen. Instellen kost ongeveer een kwartier, en de stappen 1 en 2 kun
alleen jij doen.

**Stap 1 — GitHub-token maken.** GitHub → rechtsboven je profielfoto → **Settings** → links
onderaan **Developer settings** → **Personal access tokens** → **Fine-grained tokens** →
**Generate new token**:

| Veld | Waarde |
|---|---|
| *Token name* | `wegwerk-waakhond` |
| *Resource owner* | je eigen account |
| *Expiration* | zo lang als GitHub toestaat (bijvoorbeeld 1 jaar); **zet de datum in je agenda** |
| *Repository access* | **Only select repositories** → `wegwerkzaamhedennederland.nl` |
| *Permissions* | **Repository permissions** → **Actions** → **Read and write**. Verder niets; *Metadata: Read-only* zet GitHub er zelf bij **(controleer:** in nieuwere schermen heet dit *Add permissions* → *Actions***)** |

→ **Generate token** → kopieer het token (begint met `github_pat_`; GitHub toont het één keer).
Plak het alleen in stap 2, niet in een bestand in deze map en niet in een chat. Wie dit token
heeft, kan in deze ene repository workflows starten, stoppen en opnieuw draaien en hun logs lezen
(ook *Deploy*), maar geen code wijzigen en geen secrets zien. Lekt het toch: verwijder het in
GitHub en maak een nieuw.

**Stap 2 — de waakhond uitrollen.** Je hebt Node.js 22 of nieuwer nodig (`node --version` in
een terminal; anders installeren via nodejs.org, versie *LTS*). Open in Verkenner de map
`infra\watchdog` van deze repository, typ in de adresbalk `powershell` en druk op Enter. Typ dan
één voor één:

```
npx wrangler@4 login
npx wrangler@4 deploy
npx wrangler@4 secret put GITHUB_TOKEN
```

- `login` opent de browser: log in bij Cloudflare en klik **Allow**. (Vraagt `npx` of het
  `wrangler` mag installeren: `y`.)
- `deploy` eindigt met een regel als `Deployed wegwerk-watchdog triggers` en daaronder
  `schedule: */5 * * * *` **(controleer** de exacte tekst**)**. Wordt er gevraagd om een
  `workers.dev`-subdomein: dat is niet nodig, de waakhond heeft geen webadres.
- `secret put GITHUB_TOKEN` vraagt om de waarde: plak het token uit stap 1 en druk op Enter (je
  ziet het token niet terwijl je plakt; dat hoort zo).

Tussen `deploy` en `secret put` kan er één controle zijn met de melding "GITHUB_TOKEN ontbreekt";
dat is onschuldig.

**Stap 3 (aanbevolen) — de waakhond zelf bewaken.** Een token verloopt. Om dat te merken
vóórdat het ertoe doet: healthchecks.io → **Add Check** → *Name* `Wegwerk waakhond` → *Period*
**5 minutes** → *Grace Time* **15 minutes** → *Save* → kopieer de ping-URL. In dezelfde
terminal: `npx wrangler@4 secret put HEALTHCHECK_URL` → plak de URL → Enter. Binnen vijf minuten
staat de check op *up*. Een mail "Wegwerk waakhond is DOWN" betekent bijna altijd: token verlopen
of ingetrokken → stap 1 opnieuw, daarna alleen `npx wrangler@4 secret put GITHUB_TOKEN`.

**Stap 4 — controleren.** Cloudflare-dashboard → **Workers & Pages** → `wegwerk-watchdog` →
**Logs** (of in de terminal `npx wrangler@4 tail`, stoppen met Ctrl+C). Elke vijf minuten
verschijnt een regel; het veld `action` zegt wat de waakhond besloot en `reason` waarom:

| `action` | Betekenis |
|---|---|
| `ok` | de data is vers; niets gedaan |
| `wait` | de data is oud, maar de keten loopt nog (of is net opnieuw gestart); niets gedaan |
| `dispatch` | de keten stond stil; de waakhond heeft *Data* gestart (en eventueel een vastgelopen run geannuleerd, zie `cancelled`). In *Actions* staat dan een *Data*-run met jouw naam als starter |
| `unknown` | GitHub was niet te lezen. Staat er bij `errors` "token ongeldig of verlopen": stap 1 opnieuw |

Zonder iets uit te rollen kun je ook zien wat de waakhond nu zou doen. Typ in de hoofdmap van de
repository `node infra/watchdog/dry-run.mjs`. Dat start niets.

**Onderhoud en uitzetten.** Maak vóór de vervaldatum van het token een nieuw token (stap 1). Zet
het met `npx wrangler@4 secret put GITHUB_TOKEN` in de map `infra\watchdog` en verwijder daarna
het oude token in GitHub. Uitzetten kan altijd: `npx wrangler@4 delete` in die map, of de Worker
verwijderen in het dashboard. De keten in GitHub werkt daarna gewoon door zoals in §7.3.

---

## 8. Eerste run

8.1 **Data.** Tabblad **Actions** → links **Data** → rechts **Run workflow** → *Branch* `main` →
vinkje **Force a full run** aan → **Run workflow**. Ververs de pagina en klik op de nieuwe run.
Na 1–3 minuten zijn alle stappen groen; onder *Summary* staan twee regels. Zo zien die eruit
(getallen uit een echte run, de jouwe wijken af):

```
ok planning=17446 actueel=1110 bruggen=1610 active=5505 upcoming=7787 live=498 dropped=0 geocoded=0/13876 ms=9750 rss=501MB
upload ok uploaded=52 skipped=0 removed=0 bytes=20442403 prev=none ms=100
```

De eerste regel begint bij een geslaagde run altijd met `ok`; `planning`, `actueel` en
`bruggen` zijn de aantallen meldingen uit de drie NDW-bestanden. De tweede regel zegt hoeveel
bestanden zijn geüpload (`uploaded`) en hoeveel ongewijzigd waren (`skipped`). Bij de eerste
run is dat 52 en 0; bij latere runs meestal rond de 50 en een paar overgeslagen.

8.2 **Controleren.** Open `https://data.<domein>/v1/meta.json` in je browser: je ziet tekst die
begint met `{"generated":"2026-…`. Op healthchecks.io staat de check nu op *up*.

8.3 **Deploy.** *Actions* → **Deploy** → **Run workflow** → `main` → **Run workflow**. De stap
*Ensure the Pages project exists* maakt het project aan, *Deploy to Cloudflare Pages* zet de site
op `https://wegwerk.pages.dev`. Koppel nu de domeinen (§5.3) en test `https://www.<domein>/`.

8.4 **Vanaf nu automatisch.** De *Data*-workflow draait elke 5 minuten (soms enkele minuten
later, bijvoorbeeld op het hele uur; dat is normaal). In de geschiedenis van de repository
verschijnen commits `chore(data): update caches [skip ci]` — dat zijn de kleine cachebestanden die
de pipeline terugschrijft, en tegelijk het teken van leven waardoor GitHub het schema niet
uitschakelt.

8.5 **Gaat iets mis?** Klik op de rode run; de mislukte stap toont de melding. Veelvoorkomend:
`Missing environment variable(s)` of `403` → §7 en §4.6; `ENOTFOUND` → `R2_ACCOUNT_ID` klopt
niet; `Validation floor not met` → NDW leverde te weinig data, wacht op de volgende run.

---

## 9. Teksten en gegevens invullen

9.1 Open `web/site.config.json` in een teksteditor (Kladblok werkt; let op de aanhalingstekens
en komma's). Vul in: `url` → `https://www.<domein>` (zonder slash aan het eind),
`contactEmail`; `owner.kvk` en `owner.btw` pas als je een KvK-nummer hebt. Je naam en woonplaats
staan bewust nergens op de site (sinds 2026-10-12); de pagina's spreken van "de uitgever van
Wegwerk". Wil je dat later wel, vul dan `owner.name` in, met `owner.address` (straat, huisnummer,
postcode en plaats) of alleen `owner.city`: colofon, contact en de pagina Over noemen je dan als
uitgever. De wet (art. 3:15d BW) vraagt van een site met advertentie-inkomsten naam en
vestigingsadres; het helpt ook bij de beoordeling door Google AdSense. `dataBase` laat je staan: in productie gebruikt de site de variabele
`DATA_BASE`.

9.2 Open de pagina's in `web/content/` (`over.md`, `contact.md`, `privacy.md`, `cookies.md`,
`disclaimer.md`, `veelgestelde-vragen.md`, …) en vervang de plaatsaanduidingen tussen `[…]`
(naam, plaats, e-mail). Wijzig alleen tekst, niet de regels tussen `---` bovenaan.

9.3 GitHub Desktop → *Changes* → *Summary* `Gegevens ingevuld` → **Commit to main** → **Push
origin**. De *Deploy*-workflow start vanzelf en de site is binnen ± 5 minuten bijgewerkt. Zo pas
je later ook elke tekst aan.

---

## 10. Later: analytics en advertenties

10.1 **Cloudflare Web Analytics (gratis, zonder cookies, geen banner nodig).** Dashboard →
**Analytics & Logs** → **Web Analytics** → **Add a site** → kies `www.<domein>` → *Done* →
**Manage site** → kopieer uit het JS-snippet de waarde van `"token"` (32 tekens) → in
`web/site.config.json`: `"analytics": { "provider": "cloudflare", "token": "<waarde>" }` → commit
en push (§9.3).

10.2 **Google AdSense.** Vraag pas aan als de tekstpagina's (wegen, plaatsen, uitleg) live zijn
en Google ze heeft geïndexeerd; een site met alleen een kaart wordt afgewezen
(`docs/onderzoek.md` §6.1). Er is geen minimumbezoek; wel moet de privacyverklaring Google en
advertentiecookies noemen (staat in `web/content/privacy.md`). Stappen: adsense.google.com →
aanmelden → site toevoegen → je krijgt een id `ca-pub-…`. Zet in `web/site.config.json` →
`ads.adsenseClient` dat id en `ads.enabled` op `true`; commit en push. De site plaatst dan
automatisch het AdSense-script en het bestand `/ads.txt` (`google.com, pub-…, DIRECT,
f08c47fec0942fa0`). Vraag in AdSense de beoordeling aan (enkele dagen tot 2–4 weken). Maak daarna
advertentieblokken aan en zet hun ids in `ads.slots`. De pagina's hebben twee plekken (op een
breed scherm staat naast `top` een tweede vak, `side`; dat valt terug op het blok van `top`): `top`
(onder het kaartje, vóór de lijst met meldingen; in een gids of de veelgestelde vragen tussen twee
hoofdstukken) en `article` (onder de lijst en de vragen, of onder de tekst). `top` staat er vanaf
het begin; `article` opent pas als de lezer er op één scherm afstand van is, en alleen als er dan
minstens één scherm pagina tussen de twee advertenties zit. Zolang `top` leeg is, gebruikt dat vak
het blok van `article`; met een eigen blok zie je in AdSense per plek wat het opbrengt. Op één kolom (telefoon) staat er nog een vak in de lijst zelf, `feed`,
na de eerste twaalf meldingen; ook dat gebruikt het blok van `article` zolang het leeg is. `panel` en
`list` worden nergens gebruikt en mogen leeg blijven.
Kies **Advertenties → Per advertentieblok → Displayadvertenties**, vorm *Vierkant*, formaat
*Responsief* **(controleer** de namen**)**; uit de code die AdSense toont heb je alleen het getal
achter `data-ad-slot` nodig.
De site vraagt zelf om een rechthoek die in het gereserveerde vak past en klapt het vak in als
Google er geen advertentie voor heeft. Ga naar **Privacy & messaging** →
*European regulations* → maak de toestemmingsmelding (Google's eigen CMP, TCF v2.3) in het
Nederlands, met de knop **"Niet akkoord"/"Do not consent"** ingeschakeld, en publiceer. Uitbetaling
vanaf €70; zie `docs/onderzoek.md` §6.4 voor KvK en btw.

10.3 **IndexNow (automatisch, niets te doen).** Elke ochtend meldt de workflow *IndexNow* nieuwe
pagina's en weg- en gemeentepagina's met gewijzigde werkzaamheden bij Bing en de andere
IndexNow-zoekmachines (Yandex, Seznam, Naver). Google doet niet mee; die leest de sitemap. De sleutel
staat in `web/site.config.json` (`indexnow.key`) en als `/<sleutel>.txt` op de site — die is openbaar
bedoeld. Wordt een run rood, dan meldt de job wat IndexNow terugzei; de volgende run probeert alles
opnieuw. Bijgehouden wat al gemeld is: `infra/indexnow-state.json` (commits
`chore(indexnow): update state`).

---

## 11. Problemen oplossen (voor wie verder kijkt)

| Melding of symptoom | Oorzaak | Oplossing |
|---|---|---|
| *Data* → "not configured yet: missing secret(s) X" | secret ontbreekt of naam verkeerd gespeld | §7.1 |
| *Upload changed files to R2* → `403` / `SignatureDoesNotMatch` / `InvalidAccessKeyId` | token verkeerd, ingetrokken of niet op deze bucket | nieuw token (§4.6), secrets bijwerken |
| *Upload* → `NoSuchBucket` | `R2_BUCKET` klopt niet | §4.2 / §7.1 |
| *Upload* → `getaddrinfo ENOTFOUND` | `R2_ACCOUNT_ID` klopt niet, of bucket heeft een jurisdictie | §4.3; eventueel `R2_JURISDICTION` |
| *Deploy* → "Missing repository settings" | variabele of secret ontbreekt | §7 |
| *Deploy* → `Authentication error` | Pages-token heeft geen *Cloudflare Pages: Edit* | §5.2 |
| Site laadt, kaart blijft leeg; browserconsole noemt "CORS" | CORS-regel ontbreekt op de bucket | §4.5 |
| Site laadt, kaart blijft leeg, geen CORS-fout | `DATA_BASE` verkeerd (slash vergeten of verkeerd subdomein) | §7.2, daarna *Deploy* opnieuw |
| `cf-cache-status: DYNAMIC` op de data-URL | Cache Rule ontbreekt of hostnaam klopt niet | §4.7 |
| Gele balk "scheduled workflow is disabled" | 60 dagen zonder activiteit | *Enable workflow* |
| E-mail van healthchecks, maar *Data*-runs zijn groen | `HEALTHCHECK_URL` verkeerd of check-periode korter dan 10 min | §6.1 / §7.1 |
| E-mail "Wegwerk waakhond is DOWN" / `"action":"unknown"` met "token ongeldig of verlopen" in de Worker-logs | GitHub-token van de waakhond verlopen of ingetrokken | nieuw token, `npx wrangler@4 secret put GITHUB_TOKEN` (§7.4) |
| Waakhond-log zegt steeds `wait` met "de keten leeft", maar de data blijft oud | de keten draait, de pipeline faalt (NDW, upload) | rode *Data*-run openen (§8.5); een extra run helpt niet |
| Wekker-runs komen elke ~8 min, maar al lang geen nieuwe *Data*-run; een oude *Data*-run staat op *Queued* | spookrun: GitHub startte een run nooit (25–26 nov 2026) | vangen de wekker (na 45 min) en de waakhond (na 30 min stilte) sinds 26 nov zelf af; *Cancel workflow* helpt niet. Vanaf de telefoon: *Actions → Data → Run workflow*, of een Claude-cloudsessie op deze repo (zie `CLAUDE.md`) |

Technische details van de workflows, het uploadscript en het roteren van tokens:
`infra/README.md`. Achtergrond bij alle keuzes en cijfers: `docs/onderzoek.md`.

---

## 12. De routeplanner: welke routedienst rekent de routes uit?

Op de kaart staat onder "Wanneer?" de knop **Route plannen**. Je vult in waar je vertrekt en waar je
heen gaat (adres, postcode, straat of plaats), en de site laat zien welke wegwerkzaamheden op die
route liggen — voor auto, vracht of fiets en voor het gekozen moment. Is de snelste route dicht,
dan zoekt de site de snelste route eromheen en zet die bovenaan als *aanbevolen*. Met **Open in
Google Maps** rijd je die route met je navigatie.

De adressen komen van PDOK (de overheid, gratis, geen account). De route zelf wordt uitgerekend
door een **routedienst**. Standaard is dat de gratis openbare server van FOSSGIS
(`valhalla1.openstreetmap.de`), een Duitse vereniging die OpenStreetMap ondersteunt. Je hoeft
daarvoor niets in te stellen. Hun voorwaarden (www.fossgis.de → *OSM-Server* → *Nutzungsbedingungen*):

- maximaal één routevraag per seconde — de site wacht daar zelf op;
- een bronvermelding met een link "fout in de kaart melden" — staat onder elke routekaart;
- een e-mailadres van de beheerder op de site — staat op de pagina's *Colofon* en *Contact*;
- **niet** voor een site met veel bezoekers, en commercieel gebruik alleen als de routeplanner
  geen wezenlijk onderdeel van de site is.

**Wanneer moet je verhuizen?** Zodra de advertenties aan gaan (§10), of zodra de routeplanner
dagelijks door honderden mensen gebruikt wordt. De site kan dan zonder programmeur over naar
**Geoapify**: gratis tot 3.000 routevragen per dag (één route plannen kost er 1 tot 3), en ook
voor commercieel gebruik toegestaan.

1. Maak een gratis account op **myprojects.geoapify.com** (plan *Free*, geen creditcard nodig).
2. Maak daar een **project** aan, bijvoorbeeld "Wegwerk". Je krijgt een **API key**: een lange
   reeks letters en cijfers.
3. **Beperk de sleutel tot je eigen site.** De sleutel komt in de code van de website te staan,
   zodat iedereen hem kan zien; dat is bij kaartdiensten normaal. Stel daarom bij de sleutel in
   dat hij alleen werkt vanaf je eigen website: bij de API key → beperkingen (*restrictions*) →
   toegestane websites/origins → `https://www.wegwerkzaamhedennederland.nl`. Een ander kan je
   sleutel dan niet op zijn eigen site gebruiken.
4. GitHub → *Settings* → *Secrets and variables* → *Actions* → tabblad **Variables** → **New
   repository variable** → *Name* `ROUTING_URL`, *Value*
   `https://api.geoapify.com/v1/routing?apiKey=<jouw sleutel>` (zonder de punthaken).
5. *Actions* → *Deploy* → **Run workflow**. Na een paar minuten gebruikt de site Geoapify; onder
   elke routekaart staat dan "Powered by Geoapify".

Verschil met FOSSGIS: Geoapify geeft geen alternatieve routes. Je ziet dus de snelste route, en
alleen als die dicht is ook de route eromheen. Leeg maken van `ROUTING_URL` en opnieuw *Deploy*
draaien zet de site terug op FOSSGIS. (Een andere dienst die de routetaal "Valhalla" spreekt,
zoals Stadia Maps, werkt ook: dan zet je hun route-adres met sleutel in `ROUTING_URL`.)

**Problemen.**

| Melding op de routekaart | Oorzaak | Oplossing |
|---|---|---|
| "De routeplanner is niet bereikbaar" | de routedienst antwoordt niet | meestal na een paar minuten over; blijft het, verhuis (hierboven) |
| "De routeplanner weigert de sleutel van deze site" | Geoapify-sleutel verkeerd overgenomen, ingetrokken, of de beperking (stap 3) noemt een ander webadres | sleutel en beperking nakijken, `ROUTING_URL` bijwerken, *Deploy* opnieuw |
| "De routeplanner is even te druk" | te veel vragen tegelijk, of de 3.000 per dag zijn op | wacht tot morgen; gebeurt het vaak, neem een betaald Geoapify-pakket |

---

## 13. Klopt wat er op de site staat? De teksten-check

De site zet elke melding om in één oordeel ("Weg dicht", "Doorrijden mogelijk" …). Dat oordeel komt
uit de gegevens die de wegbeheerder invult. Dezelfde wegbeheerder schrijft er vaak ook een tekst
bij, of kiest in zijn systeem een "gevolg voor het verkeer" (bijvoorbeeld *Weg dicht in beide
richtingen*). Soms spreken die twee elkaar tegen. Bij elke run vergelijkt de site ze:

- **Zegt de wegbeheerder dat de weg dicht is, maar staat er geen afsluiting in de gegevens?** Dan
  toont de site "Weg dicht", met de uitleg *Waarom dicht?* en de woorden van de wegbeheerder.
  Op twee uitzonderingen na maken woorden een melding alleen strenger, nooit milder: het langdurige
  werk hieronder, en een tekst die alleen nachtafsluitingen noemt terwijl de gegevens geen tijden
  geven. Dan tellen alleen de nachten.
- **Zet Rijkswaterstaat een rijbaan wekenlang op afgesloten, terwijl het verkeer erlangs rijdt?**
  Dat gebeurt als de rijstroken zijn verlegd, zoals in december 2026 op de Afsluitdijk. De site
  herkent dat meestal aan wat er ontbreekt: wie een snelweg echt weken dichtgooit, zet er een
  omleiding bij. Staat die er niet, staat er ook nergens dat de weg dicht is, en regelt dezelfde
  melding het verkeer langs het werk, dan toont de site "Doorrijden mogelijk" met de uitleg *Waarom
  niet dicht?*. Dat geldt pas na twee dagen. Soms schrijft Rijkswaterstaat het zelf: "Het verkeer
  wordt over de andere rijbaan geleid". Dan geldt het meteen, ook als er een omleiding voor de
  opritten bij staat. Het gaat altijd om afsluitingen van tien dagen of langer: een nacht of weekend
  dat als dicht is gemeld, blijft dicht. Een korte afsluiting die niemand meldt, ziet de site niet;
  daarom staat in de uitleg dat de weg een nacht of een weekend wel helemaal dicht kan zijn.
- **Spreken tekst en gegevens elkaar op een andere manier tegen?** Bijvoorbeeld bij de Merwedebrug
  in Gorinchem: de tekst zegt "afsluiting fietspad westzijde", de gegevens zeggen "dicht voor
  auto's". Dan blijft het oordeel staan, maar staat er een gele melding *Melding spreekt zichzelf
  tegen* met de tekst van de wegbeheerder erbij. Alleen de wegbeheerder kan de gegevens rechtzetten.

**Zelf kijken welke meldingen het betreft.** Op een computer met de code (zie §1) draai je:

```
node pipeline/bin/check-teksten.js
```

Je krijgt per soort tegenstrijdigheid het aantal en de eerste tien meldingen, elk met een link naar
de site. Met `--alles` erachter zie je ze allemaal. Wil je een wegbeheerder op een fout wijzen,
dan staat zijn naam onderaan de melding op de site ("Bron: …").

**Zelf een melding rechtzetten.** Is een melding duidelijk verkeerd ingevuld en maakt dat uit voor
automobilisten, dan kan Wegwerk hem zelf corrigeren in `pipeline/static/correcties.json` (vraag het
Claude; er staan er nu drie in: de Merwedebrug en twee bij de Steekterbrug in de N207). Zeggen dat een
weg toch open is, mag alleen met een openbare bron erbij. Zo'n correctie geldt alleen voor die ene versie van
die ene melding. Past de wegbeheerder de melding later aan, dan doet de correctie niets meer en
toont de site weer gewoon wat de wegbeheerder meldt; in het rapport hierboven staat hij dan onder
"Correctie vervallen", zodat je hem kunt opruimen. Op de site staat bij een gecorrigeerde melding
altijd *Door Wegwerk gecorrigeerd* met de reden.

**Zelf iets bij een pagina zetten.** Soms staat iets belangrijks niet in de gegevens. Zo mag je van
11 januari tot half mei 2027 alleen met een ontheffing door de Westerscheldetunnel. Zulke
mededelingen staan in `web/src/data/page-notices.json`: op welke pagina's (van een weg, brug of
tunnel), tot en met welke dag, de tekst, een link en de openbare bron. Na die dag verdwijnt de
mededeling vanzelf. Gaat de tunnel eerder open of duurt het langer, dan moet iemand dat daar
aanpassen (vraag het Claude).

**Namen en telefoonnummers.** Wegbeheerders zetten soms de naam, het telefoonnummer of het mailadres
van een medewerker in de omschrijving. De site laat die zoveel mogelijk weg, op de kaart, op de pagina's
en in de databestanden (`pipeline/src/contact.js`). Staat er tóch nog een naam, bijvoorbeeld zonder nummer of
functie erbij, stuur Claude dan de link van de melding.

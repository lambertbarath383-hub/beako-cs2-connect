# Beako Match Veto

A felület külön, nem linkelt útvonalon fut:

`https://connect.szamarszervers.eu/bkt-matchroom-6f92c1/`

A főoldalhoz, a MIX rendszerhez, a Discord bothoz és a CS2 szerverekhez nincs kapcsolata. Kizárólag a mapveto folyamatot jeleníti meg.

## Cloudflare Worker telepítése

A különálló API Worker neve: `beako-mapveto-api`.

1. A Worker kódját a `cloudflare/beako-mapveto-api/src/index.js` fájl tartalmazza.
2. A `cloudflare/beako-mapveto-api/wrangler.toml` fájl tartalmazza a két Durable Object bindingot és az első migrációt.
3. Cloudflare Workers & Pages alatt nyisd meg a `beako-mapveto-api` Workert, és az Edit code felületen cseréld le a Hello World kódot a `src/index.js` teljes tartalmára.
4. A Worker beállításainál add hozzá a Durable Objects bindings értékeket:
   - `MATCHES` → `MatchRoom`
   - `RATE_LIMITER` → `RateLimiter`
5. Add hozzá a SQLite-backed Durable Objects migrációt:
   - tag: `v1`
   - new_sqlite_classes: `MatchRoom, RateLimiter`
6. Deployold a Workert. A publikus API címe:
   `https://beako-mapveto-api.lambertbarath383.workers.dev`

A Wrangler konfiguráció ugyanennek a beállításnak a kódbeli megfelelője. A Dashboardban a bindingokat és a migrációt külön is fel kell venni, ha a kódot közvetlenül a böngészős szerkesztőben deployolod.

## Hozzáférés és adatvédelem

- Nincs adminfiók, adminjogosultság, emailes vagy Steam-bejelentkezés.
- Bárki indíthat mérkőzést a rejtett útvonal ismeretében.
- A létrehozó két külön, 256 bites véletlen kapitányi tokent kap.
- A tokenekből csak SHA-256 hash kerül a Durable Object tárolójába.
- A kapitányok csak a saját tokenükkel tudják lekérni és módosítani az adott mérkőzést.
- A mérkőzés létrehozásakor külön, 256 bites nézői token is készül. A nézői link élőben mutatja a teljes mapvetót és az oldalválasztásokat, de kizárólag `viewer-state` lekérést enged; BAN, PICK és CT/T választás nem hajtható végre vele.
- A nézői tokenből is csak SHA-256 hash kerül a Durable Object tárolójába. A linket az indító a két kapitányi meghívó mellett kapja meg, és külön másolhatja.
- A mérkőzés létrehozása IP-hash alapján legfeljebb 8 kérés / 10 perc korlátozást kap.
- A nyers IP-cím nem kerül tárolásra.
- A keresőrobotok tiltást kapnak (`noindex,nofollow,noarchive`), és az oldal nincs belinkelve a publikus navigációból.
- A rejtett útvonal nem helyettesíti a tokenes jogosultság-ellenőrzést.

## Frontend

A frontend a következő API címet használja alapértelmezésként:

`https://beako-mapveto-api.lambertbarath383.workers.dev`

A kapitányi meghívó URL a mérkőzésazonosítót és a véletlen tokent tartalmazza. A Worker a mérkőzésazonosító alapján választja ki a Durable Objectet, majd a token hash alapján ellenőrzi a jogosultságot.

## Mapveto szabályok

- BO1: a csapatok felváltva bannolnak, amíg egy pálya marad.
- BO3: a map pool méretétől függően a csapatok pickelnek és bannolnak, amíg egy decider marad.
- BO5: a csapatok felváltva pickelnek, amíg egy decider marad.
- Minimum pályaszám: BO1 1, BO3 5, BO5 7.
- Maximum pályaszám: 7.
- Map pool: Ancient, Anubis, Cache, Cobblestone, Dust II, Inferno, Mirage, Nuke, Overpass, Train, Vertigo.

A kapitányok állapota 900 ms-onként frissül. A Durable Object egyetlen mérkőzés minden lépését sorosan kezeli, így a párhuzamos lépések nem írhatják felül egymást.

## Tudatosan nem része

- Nincs szerverválasztás, szerver IP vagy CS2 csatlakozás.
- Nincs bot, Discord vagy játékszerver integráció.
- Nincs adminfelület vagy adminjogosultság.
- Nincs Supabase vagy emailes bejelentkezés.
- Nincs publikus mérkőzéslista.

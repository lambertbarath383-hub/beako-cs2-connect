# Beako Match Veto

A felület külön, nem linkelt útvonalon fut:

`https://connect.szamarszervers.eu/bkt-matchroom-6f92c1/`

A főoldalhoz, a MIX rendszerhez, a Discord bothoz és a CS2 szerverekhez nincs kapcsolata. Kizárólag a mapveto folyamatot jeleníti meg.

## Hozzáférés és adatvédelem

- Nincs adminfiók, adminjogosultság, emailes vagy Steam-bejelentkezés.
- Bárki indíthat mérkőzést a rejtett útvonal ismeretében.
- A létrehozó két külön, 256 bites véletlen kapitányi tokent kap.
- A tokenekből csak SHA-256 hash kerül az adatbázisba.
- A kapitányok csak a saját tokenükkel tudják lekérni és módosítani az adott mérkőzést.
- A nyers tokenek nem kerülnek adatbázisba vagy naplóba.
- A keresőrobotok tiltást kapnak (`noindex,nofollow,noarchive`), és az oldal nincs belinkelve a publikus navigációból.
- A háttér API nyilvános címe önmagában nem ad hozzáférést egy mérkőzéshez. A mérkőzésállapot és a lépések kapitányi tokenhez kötöttek.
- A mérkőzésindítás IP-hash alapján korlátozott: legfeljebb 8 létrehozási kérés / 10 perc / IP-hash. A nyers IP-cím nem kerül tárolásra.

A rejtett útvonal nem helyettesíti a tokenes jogosultság-ellenőrzést. A biztonságot a szerveroldali tokenhash-ellenőrzés és a korlátozott adatbázis-hozzáférés adja.

## Supabase telepítés

1. Hozz létre vagy válassz egy Supabase projektet.
2. Futtasd le a `supabase/tournament-schema.sql` teljes tartalmát a Supabase SQL Editorban. A script a korábbi prototípus `admin_key_hash` oszlopát is eltávolítja.
3. A statikus oldal konfigurációjában állítsd be:
   - `window.BEAKO_TOURNAMENT_API = "https://PROJECT_REF.supabase.co/functions/v1/tournament"`
   - Opcionálisan `window.BEAKO_TOURNAMENT_ANON_KEY` a Supabase publikus anon kulcsával, ha a projekt gateway beállítása megköveteli.
   
   Ezek publikus kliensbeállítások, nem titkok. A service role kulcsot soha ne tedd a HTML-be.
4. Állítsd be az Edge Function titkait:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `TOURNAMENT_PUBLIC_URL=https://connect.szamarszervers.eu`
5. Deployold az Edge Functiont:
   `supabase functions deploy tournament`
6. A statikus oldalt a GitHub Pages publikálja a külön útvonalon.

A Supabase Edge Function JWT-ellenőrzése ki van kapcsolva, mert a funkció saját, véletlen kapitányi tokeneket ellenőriz. Az adatbázis elérése kizárólag a szerveroldali service role kulccsal történik.

## Mapveto szabályok

- BO1: a csapatok felváltva bannolnak, amíg egy pálya marad.
- BO3: 2 pick és a végső decider marad; nagyobb poolnál a szükséges további banokkal.
- BO5: 4 pick és a végső decider marad.
- Minimum pályaszám: BO1 1, BO3 5, BO5 7.
- Maximum pályaszám: 7.
- Map pool: Ancient, Anubis, Cache, Cobblestone, Dust II, Inferno, Mirage, Nuke, Overpass, Train, Vertigo.

A kapitányok állapota 900 ms-onként frissül. Az adatbázis-módosítás atomi, így két párhuzamos kattintás nem írhatja felül egymást.

## Tudatosan nem része

- Nincs szerverválasztás, szerver IP vagy CS2 csatlakozás.
- Nincs bot, Discord vagy játékszerver integráció.
- Nincs adminfelület vagy adminjogosultság.
- Nincs mérkőzéslista vagy publikus böngészhető gyűjtemény.

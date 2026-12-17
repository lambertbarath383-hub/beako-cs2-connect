# Beako Tournament setup

The static portal is intentionally published at the unlisted path:
`https://connect.szamarszervers.eu/bkt-matchroom-6f92c1/`

It is not linked from the public homepage and sends `noindex,nofollow,noarchive` to crawlers. Captain URLs contain independent 256-bit random tokens. Only SHA-256 token hashes are stored in the database. To invalidate both links for a match, delete its row from `tournament_matches`.

## Supabase deployment (required for live synchronization)

1. Create/use a Supabase project.
2. Run `supabase/tournament-schema.sql` in the SQL Editor.
3. In `bkt-matchroom-6f92c1/index.html`, replace `YOUR_SUPABASE_PROJECT` in `BEAKO_TOURNAMENT_API` with the project ref, e.g. `https://PROJECT_REF.supabase.co/functions/v1/tournament`, and set `window.BEAKO_TOURNAMENT_ANON_KEY` to the project's public anon key in the same page.
4. Set Edge Function secrets:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `TOURNAMENT_ADMIN_KEY` (long random secret shared only with tournament admins)
   - `TOURNAMENT_PUBLIC_URL=https://connect.szamarszervers.eu`
   - `SERVER_1_NAME`, `SERVER_1_CONNECT`
   - `SERVER_2_NAME`, `SERVER_2_CONNECT`
5. Deploy `supabase/functions/tournament` with `supabase functions deploy tournament`. The included config disables Supabase JWT verification because this endpoint validates its own admin/captain tokens.
6. Merge this branch into `main` to publish the static portal through GitHub Pages.

The portal polls the shared match state every 650 ms, so both captains see each completed action without refreshing. The Edge Function validates each turn and performs a compare-and-swap update to prevent two simultaneous actions from overwriting one another.

## Veto rules

- BO1: alternating bans until one map remains.
- BO3: two alternating bans, two alternating picks, then alternating bans until one map remains.
- BO5: two alternating bans, then four alternating picks, leaving the decider.
- Minimum pool: BO1 1 map, BO3 5 maps, BO5 7 maps. Maximum: 7 maps.
- Current map selector: Ancient, Anubis, Cache, Cobblestone, Dust II, Inferno, Mirage, Nuke, Overpass, Train, Vertigo.

## Important

The GitHub Pages portal alone is not a backend. Until the Supabase project, secrets, and the two server connect addresses are configured and the Edge Function is deployed, creating matches and live captain sessions will not work. The existing homepage and MIX files are not changed by this feature.

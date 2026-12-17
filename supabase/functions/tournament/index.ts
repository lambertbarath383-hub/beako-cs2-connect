import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigin = "https://connect.szamarszervers.eu";
const cors = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const enc = new TextEncoder();
const hash = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(value))))
    .map((x) => x.toString(16).padStart(2, "0")).join("");
const token = () => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

const MAPS = ["Ancient", "Anubis", "Cache", "Cobblestone", "Dust II", "Inferno", "Mirage", "Nuke", "Overpass", "Train", "Vertigo"];
const MIN_MAPS = { BO1: 1, BO3: 5, BO5: 7 } as const;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    const origin = req.headers.get("origin");
    if (origin && origin !== allowedOrigin) return new Response("Forbidden", { status: 403 });
    return new Response("ok", { headers: cors });
  }
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  const origin = req.headers.get("origin");
  if (origin && origin !== allowedOrigin) return reply({ error: "Origin not allowed." }, 403);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return reply({ error: "A háttérrendszer még nincs konfigurálva." }, 503);
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const body = await req.json();
    const action = body?.action;

    if (action === "create") {
      const teamA = typeof body.teamA === "string" ? body.teamA.trim().slice(0, 40) : "";
      const teamB = typeof body.teamB === "string" ? body.teamB.trim().slice(0, 40) : "";
      const format = body.format as keyof typeof MIN_MAPS;
      const maps = body.maps;
      const first = body.first;
      if (!teamA || !teamB || teamA.toLocaleLowerCase("hu") === teamB.toLocaleLowerCase("hu")) {
        return reply({ error: "Adj meg két különböző csapatnevet." }, 400);
      }
      if (!Object.prototype.hasOwnProperty.call(MIN_MAPS, format) || !Array.isArray(maps) ||
          maps.length < MIN_MAPS[format] || maps.length > 7 ||
          new Set(maps).size !== maps.length || maps.some((m: unknown) => typeof m !== "string" || !MAPS.includes(m)) ||
          !["A", "B"].includes(first)) {
        return reply({ error: "Érvénytelen formátum, kezdő csapat vagy pályakészlet." }, 400);
      }

      const forwarded = req.headers.get("cf-connecting-ip") ||
        req.headers.get("x-real-ip") ||
        req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
      const { data: allowed, error: limitError } = await db.rpc("allow_tournament_create", {
        p_ip_hash: await hash(forwarded),
      });
      if (limitError) throw limitError;
      if (allowed !== true) return reply({ error: "Túl sok mérkőzést indítottál rövid idő alatt. Próbáld újra később." }, 429);

      const captainA = token();
      const captainB = token();
      const actions: Array<{ team: "A" | "B"; type: "ban" | "pick"; map: string; at: string }> = [];
      const complete = format === "BO1" && maps.length === 1;
      const state = {
        teamA, teamB, format, maps, first, actions, complete,
        resultMaps: complete ? [{ map: maps[0], type: "decider", team: null }] : [],
      };
      const { data, error } = await db.from("tournament_matches").insert({
        state,
        captain_a_hash: await hash(captainA),
        captain_b_hash: await hash(captainB),
      }).select("id").single();
      if (error) throw error;

      const publicUrl = Deno.env.get("TOURNAMENT_PUBLIC_URL") || allowedOrigin;
      const base = publicUrl.replace(/\/$/, "") + "/bkt-matchroom-6f92c1/?invite=";
      return reply({
        id: data.id,
        inviteA: base + captainA,
        inviteB: base + captainB,
      });
    }

    const bearer = req.headers.get("authorization") || "";
    const captainToken = bearer.replace(/^Bearer\s+/i, "").trim();
    if (!/^[a-f0-9]{64}$/i.test(captainToken)) {
      return reply({ error: "Érvénytelen vagy hiányzó meghívólink." }, 401);
    }
    const digest = await hash(captainToken);
    const { data, error } = await db.from("tournament_matches")
      .select("id,state,captain_a_hash,captain_b_hash")
      .or("captain_a_hash.eq." + digest + ",captain_b_hash.eq." + digest)
      .limit(1).maybeSingle();
    if (error || !data) return reply({ error: "Érvénytelen vagy visszavont meghívólink." }, 401);

    const team: "A" | "B" = digest === data.captain_a_hash ? "A" : "B";
    const state = data.state;
    if (action === "state") return reply({ match: publicState(state, team) });
    if (action !== "move") return reply({ error: "Ismeretlen művelet." }, 400);
    if (state.complete) return reply({ error: "A mapveto már lezárult." }, 409);

    const next = nextMove(state);
    if (!next || next.team !== team) return reply({ error: "Most nem a te csapatod következik." }, 409);
    if (typeof body.map !== "string" || !state.maps.includes(body.map) ||
        state.actions.some((move: { map: string }) => move.map === body.map)) {
      return reply({ error: "Ez a pálya már nem választható." }, 409);
    }

    const expectedActionCount = state.actions.length;
    state.actions.push({ team, type: next.type, map: body.map, at: new Date().toISOString() });
    const remaining = state.maps.filter((map: string) =>
      !state.actions.some((move: { map: string }) => move.map === map)
    );
    if (remaining.length === 1) {
      state.complete = true;
      state.resultMaps = makeResult(state, remaining[0]);
    }

    const { data: saved, error: saveError } = await db.rpc("apply_tournament_move", {
      p_match_id: data.id,
      p_expected_action_count: expectedActionCount,
      p_state: state,
    });
    if (saveError) throw saveError;
    if (saved !== true) return reply({ error: "A mérkőzés közben frissült. Az állapot újratöltődik." }, 409);
    return reply({ match: publicState(state, team) });
  } catch (error) {
    console.error("Tournament function error:", error);
    return reply({ error: "Váratlan háttérrendszer-hiba történt." }, 500);
  }
});

function nextMove(state: any) {
  const index = state.actions.length;
  const total = state.maps.length - 1;
  if (index >= total) return null;
  let sequence: string[];
  if (state.format === "BO1") sequence = Array(total).fill("ban");
  else if (state.format === "BO3") sequence = ["ban", "ban", "pick", "pick", "ban", "ban"];
  else sequence = ["ban", "ban", "pick", "pick", "pick", "pick"];
  const type = sequence[index] || "ban";
  const other = state.first === "A" ? "B" : "A";
  return { team: index % 2 === 0 ? state.first : other, type };
}

function makeResult(state: any, decider: string) {
  const picks = state.actions
    .filter((move: any) => move.type === "pick")
    .map((move: any) => ({ map: move.map, type: "pick", team: move.team }));
  return [...picks, { map: decider, type: "decider", team: null }];
}

function publicState(state: any, team: "A" | "B") {
  const next = state.complete ? null : nextMove(state);
  return {
    teamA: state.teamA,
    teamB: state.teamB,
    format: state.format,
    maps: state.maps,
    first: state.first,
    actions: state.actions,
    complete: state.complete,
    resultMaps: state.resultMaps,
    next: next ? { ...next, canAct: next.team === team } : null,
  };
}

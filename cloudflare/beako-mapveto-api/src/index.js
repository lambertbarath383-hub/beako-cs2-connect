const ALLOWED_ORIGIN = "https://connect.szamarszervers.eu";
const PUBLIC_URL = "https://connect.szamarszervers.eu/bkt-matchroom-6f92c1/";
const MAPS = ["Ancient","Anubis","Cache","Cobblestone","Dust II","Inferno","Mirage","Nuke","Overpass","Train","Vertigo"];
const MIN_MAPS = { BO1: 1, BO3: 5, BO5: 7 };
const SERVERS = {
  main: { id: "main", name: "Fő szerver", label: "CS2 · FŐ", address: "212.73.137.7:27914", password: "kurvaanyatokrandomok" },
  secondary: { id: "secondary", name: "Másodlagos szerver", label: "CS2 · SECONDARY", address: "212.73.137.40:27381", password: "asdfddsahgf" }
};
const encoder = new TextEncoder();
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store, no-cache, must-revalidate", "Pragma": "no-cache", ...extra }
});
const hex = bytes => [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, "0")).join("");
const sha256 = async value => hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
const randomToken = () => { const b = new Uint8Array(32); crypto.getRandomValues(b); return hex(b); };
const isUuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || "");

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const cors = origin === ALLOWED_ORIGIN ? { "Access-Control-Allow-Origin": ALLOWED_ORIGIN, "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" } : {};
    if (request.method === "OPTIONS") return origin === ALLOWED_ORIGIN ? new Response(null, { status: 204, headers: cors }) : new Response("Forbidden", { status: 403 });
    if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed." }, 403);
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, cors);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400, cors); }
    try {
      if (body?.action === "create") {
        const teamA = typeof body.teamA === "string" ? body.teamA.trim().slice(0, 40) : "";
        const teamB = typeof body.teamB === "string" ? body.teamB.trim().slice(0, 40) : "";
        const format = body.format;
        const maps = body.maps;
        const first = body.first;
        const server = SERVERS[body.serverId];
        if (!teamA || !teamB || teamA.toLocaleLowerCase("hu") === teamB.toLocaleLowerCase("hu")) return json({ error: "Adj meg két különböző csapatnevet." }, 400, cors);
        if (!Object.hasOwn(MIN_MAPS, format) || !Array.isArray(maps) || maps.length < MIN_MAPS[format] || maps.length > 7 || new Set(maps).size !== maps.length || maps.some(m => typeof m !== "string" || !MAPS.includes(m)) || !["A","B"].includes(first) || !server) return json({ error: "Érvénytelen formátum, kezdő csapat, szerver vagy pályakészlet." }, 400, cors);
        const ip = request.headers.get("CF-Connecting-IP") || "unknown";
        const ipHash = await sha256(ip);
        const limiter = env.RATE_LIMITER.get(env.RATE_LIMITER.idFromName(ipHash));
        const limited = await limiter.fetch("https://rate.internal/check", { method: "POST" });
        if (!limited.ok) return json({ error: "Túl sok mérkőzést indítottál rövid idő alatt. Próbáld újra később." }, 429, cors);
        const id = crypto.randomUUID();
        const captainA = randomToken(), captainB = randomToken(), viewer = randomToken();
        const room = env.MATCHES.get(env.MATCHES.idFromName(id));
        const initialized = await room.fetch("https://match.internal/init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ teamA, teamB, format, maps, first, server, captainAHash: await sha256(captainA), captainBHash: await sha256(captainB), viewerHash: await sha256(viewer) })
        });
        if (!initialized.ok) throw new Error("Could not initialize match.");
        const base = PUBLIC_URL + "?match=" + encodeURIComponent(id) + "&invite=";
        return json({ id, inviteA: base + captainA, inviteB: base + captainB, viewer: PUBLIC_URL + "?match=" + encodeURIComponent(id) + "&watch=" + viewer }, 200, cors);
      }
      const matchId = body?.matchId;
      if (!isUuid(matchId)) return json({ error: "Hiányzó vagy érvénytelen mérkőzésazonosító." }, 400, cors);
      const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
      if (!/^[a-f0-9]{64}$/i.test(token)) return json({ error: "Érvénytelen vagy hiányzó meghívólink." }, 401, cors);
      const room = env.MATCHES.get(env.MATCHES.idFromName(matchId));
      const response = await room.fetch("https://match.internal/action", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Captain-Token": token },
        body: JSON.stringify(body)
      });
      return new Response(response.body, { status: response.status, headers: { ...Object.fromEntries(response.headers), ...cors } });
    } catch (error) {
      console.error("Tournament Worker error:", error);
      return json({ error: "Váratlan háttérrendszer-hiba történt." }, 500, cors);
    }
  }
};

export class MatchRoom {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  async alarm() { await this.ctx.storage.deleteAll(); }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/init" && request.method === "POST") {
      const body = await request.json();
      const existing = await this.ctx.storage.get("match");
      if (existing) return json({ error: "Match already initialized." }, 409);
      const state = {
        teamA: body.teamA, teamB: body.teamB, format: body.format, maps: body.maps, first: body.first, server: body.server,
        actions: [], sideSelections: [], complete: body.format === "BO1" && body.maps.length === 1,
        resultMaps: body.format === "BO1" && body.maps.length === 1 ? [{ map: body.maps[0], type: "decider", team: null }] : []
      };
      const createdAt = Date.now();
      const expiresAt = state.complete ? createdAt + 24 * 60 * 60 * 1000 : null;
      await this.ctx.storage.put("match", { state, captainAHash: body.captainAHash, captainBHash: body.captainBHash, viewerHash: body.viewerHash, createdAt, expiresAt });
      if (expiresAt) await this.ctx.storage.setAlarm(expiresAt);
      return json({ ok: true });
    }
    if (url.pathname !== "/action" || request.method !== "POST") return json({ error: "Not found." }, 404);
    return this.ctx.blockConcurrencyWhile(async () => {
    const body = await request.json();
    const token = request.headers.get("X-Captain-Token") || "";
    const digest = await sha256(token);
    const stored = await this.ctx.storage.get("match");
    if (!stored) return json({ error: "Ez a mérkőzéslink lejárt vagy már nem érvényes.", expired: true }, 410);
    // Enforce expiry on access as well as through the Durable Object alarm.
    // This makes the link invalid even if the alarm runs late.
    if (stored.expiresAt && Date.now() >= stored.expiresAt) {
      await this.ctx.storage.deleteAll();
      return json({ error: "Ez a mérkőzéslink lejárt vagy már nem érvényes.", expired: true }, 410);
    }
    if (digest !== stored.captainAHash && digest !== stored.captainBHash && digest !== stored.viewerHash) return json({ error: "Érvénytelen vagy visszavont meghívólink." }, 401);
    const isViewer = digest === stored.viewerHash;
    const team = digest === stored.captainAHash ? "A" : digest === stored.captainBHash ? "B" : null;
    if (isViewer) {
      if (body.action !== "viewer-state") return json({ error: "A nézői hozzáférés csak megtekintésre jogosít." }, 403);
      return json({ match: publicState(stored.state, null, true) });
    }
    if (body.action === "state") return json({ match: publicState(stored.state, team) });
    const state = stored.state;
    if (body.action === "side") {
      if (!state.complete) return json({ error: "A kezdő oldal csak a mapveto lezárása után választható." }, 409);
      const picked = (state.resultMaps || []).find(item => item.map === body.map && item.type === "pick");
      if (!picked) return json({ error: "Kezdő oldalt csak pickelt pályán lehet választani." }, 400);
      const choice = getSideChoice(state);
      if (!choice || choice.map !== body.map || !choice.chooserTeam || choice.chooserTeam !== team) return json({ error: "Most a másik csapat kapitánya választhat kezdő oldalt." }, 403);
      state.sideSelections ||= [];
      const nextSidePick = (state.resultMaps || []).find(item => item.type === "pick" && !state.sideSelections.some(selection => selection.map === item.map));
      if (!nextSidePick || nextSidePick.map !== body.map) return json({ error: "Most a másik pickelt pálya kezdő oldalát kell előbb kiválasztani." }, 409);
      if (!["CT", "T"].includes(body.side)) return json({ error: "Válassz CT vagy T oldalt." }, 400);
      state.sideSelections.push({ map: body.map, team, side: body.side, at: new Date().toISOString() });
      await this.ctx.storage.put("match", stored);
      return json({ match: publicState(state, team) });
    }
    if (body.action !== "move") return json({ error: "Ismeretlen művelet." }, 400);
    if (state.complete) return json({ error: "A mapveto már lezárult." }, 409);
    const next = nextMove(state);
    if (!next || next.team !== team) return json({ error: "Most nem a te csapatod következik." }, 409);
    if (typeof body.map !== "string" || !state.maps.includes(body.map) || state.actions.some(move => move.map === body.map)) return json({ error: "Ez a pálya már nem választható." }, 409);
    state.actions.push({ team, type: next.type, map: body.map, at: new Date().toISOString() });
    const remaining = state.maps.filter(map => !state.actions.some(move => move.map === map));
    if (remaining.length === 1) {
      state.complete = true;
      state.resultMaps = makeResult(state, remaining[0]);
      stored.expiresAt = Date.now() + 24 * 60 * 60 * 1000;
      await this.ctx.storage.setAlarm(stored.expiresAt);
    }
    await this.ctx.storage.put("match", stored);
    return json({ match: publicState(state, team) });
    });
  }
}

export class RateLimiter {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  async fetch(request) {
    return this.ctx.blockConcurrencyWhile(async () => {
    const now = Date.now(), windowMs = 10 * 60 * 1000, limit = 8;
    const timestamps = (await this.ctx.storage.get("timestamps")) || [];
    const recent = timestamps.filter(t => now - t < windowMs);
    if (recent.length >= limit) return json({ limited: true }, 429);
    recent.push(now);
    await this.ctx.storage.put("timestamps", recent);
    return json({ ok: true });
    });
  }
}

function nextMove(state) {
  const index = state.actions.length, total = state.maps.length - 1;
  if (index >= total) return null;
  let sequence;
  if (state.format === "BO1") sequence = Array(total).fill("ban");
  else if (state.format === "BO3") sequence = ["ban","ban","pick","pick","ban","ban"];
  else sequence = ["ban","ban","pick","pick","pick","pick"];
  const other = state.first === "A" ? "B" : "A";
  return { team: index % 2 === 0 ? state.first : other, type: sequence[index] || "ban" };
}
function makeResult(state, decider) {
  const picks = state.actions.filter(move => move.type === "pick").map(move => ({ map: move.map, type: "pick", team: move.team }));
  return [...picks, { map: decider, type: "decider", team: null }];
}
function getSideChoice(state) {
  const sideSelections = state.sideSelections || [];
  const pickedMap = (state.resultMaps || []).find(item => item.type === "pick" && !sideSelections.some(selection => selection.map === item.map));
  if (!pickedMap) return null;
  const pickAction = (state.actions || []).find(action => action.type === "pick" && action.map === pickedMap.map);
  const pickerTeam = pickAction?.team || pickedMap.team || null;
  const chooserTeam = pickerTeam === "A" ? "B" : pickerTeam === "B" ? "A" : null;
  return { map: pickedMap.map, pickerTeam, chooserTeam };
}
function publicState(state, team, viewer = false) {
  const next = state.complete ? null : nextMove(state);
  const choice = state.complete ? getSideChoice(state) : null;
  const sideChoice = choice ? { ...choice, canAct: !viewer && choice.chooserTeam === team } : null;
  return { viewer, teamA: state.teamA, teamB: state.teamB, format: state.format, maps: state.maps, first: state.first, server: state.complete ? state.server : null, actions: state.actions, complete: state.complete, resultMaps: state.resultMaps, sideSelections: state.sideSelections || [], sideChoice, captainTeam: team, next: next ? { ...next, canAct: next.team === team } : null };
}

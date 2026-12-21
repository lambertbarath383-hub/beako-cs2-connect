# HMTV Worker update required for the public Beako Banned Players page

The Beako homepage reads the public endpoint:

`https://api.tournament.szamarszervers.eu/api/banned-players`

The current v31 Worker only returns Steam64 IDs. The new page needs the public name, reason, and ban date as well. Apply these two small changes to the existing production HMTV Worker, preserving its D1 binding and all secrets.

## 1. Allow the Beako website origin

In `FRONTEND_ORIGINS`, add:

```js
"https://connect.szamarszervers.eu"
```

This is required because the API enforces an origin allowlist.

## 2. Return sanitized public ban entries

Replace the existing `/api/banned-players` GET route with:

```js
if (url.pathname === "/api/banned-players" && request.method === "GET") {
  const row = await env.DB.prepare("SELECT data_value, updated_at FROM site_data WHERE data_key = ?")
    .bind("beakoBannedPlayersV1").first();
  let entries = [];
  try {
    entries = JSON.parse(row?.data_value || "[]");
    if (!Array.isArray(entries)) entries = [];
  } catch {
    entries = [];
  }

  const publicEntries = entries
    .filter(item => item && item.active !== false && /^\\d{17}$/.test(String(item.steam64 || "").trim()))
    .map(item => ({
      steam64: String(item.steam64).trim(),
      name: String(item.name || "Ismeretlen játékos").slice(0, 64),
      reason: String(item.reason || "").slice(0, 240),
      createdAt: String(item.createdAt || ""),
      active: true
    }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const steam64Ids = [...new Set(publicEntries.map(item => item.steam64))];
  return json({
    ok: true,
    entries: publicEntries,
    steam64Ids,
    updatedAt: row?.updated_at || null
  }, 200, origin);
}
```

The existing `steam64Ids` response field remains for backward compatibility. Only the fields needed by the public ban directory are exposed. No admin authentication is added to the read-only endpoint; all write routes remain admin-protected.

## Deployment

Deploy the updated Worker source to the existing Production Worker serving `api.tournament.szamarszervers.eu`. Keep its current D1 binding `DB`, bot token, and other environment settings unchanged. After deployment, open the Beako homepage and click **Banned players**.

# Beako Map Veto Worker

This directory contains the isolated Cloudflare Worker for the Beako map-veto portal.

- Entry point: `src/index.js`
- Wrangler configuration: `wrangler.toml`
- Durable Objects: `MatchRoom` and `RateLimiter`

Deploy this directory as the Worker root. The existing MIX Worker and website files are separate.

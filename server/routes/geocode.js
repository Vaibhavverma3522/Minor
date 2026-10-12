const express = require("express");

const router = express.Router();
const cache = new Map();
let lastLookupAt = 0;

router.get("/", async (req, res) => {
  const query = String(req.query.q || "")
    .trim()
    .slice(0, 180);
  if (query.length < 3)
    return res
      .status(400)
      .json({
        ok: false,
        error: "Enter at least 3 characters for a location.",
      });
  const key = query.toLocaleLowerCase();
  if (cache.has(key)) return res.json({ ok: true, data: cache.get(key) });
  if (Date.now() - lastLookupAt < 1100)
    return res
      .status(429)
      .json({
        ok: false,
        error: "Please wait a moment before searching another address.",
      });
  lastLookupAt = Date.now();
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("q", query);
    const response = await fetch(url, {
      headers: {
        "User-Agent": "SPOTT/1.0 (self-hosted parking marketplace demo)",
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error("Geocoding service unavailable.");
    const matches = await response.json();
    if (!matches.length)
      return res
        .status(404)
        .json({
          ok: false,
          error: "No map location found. Enter coordinates manually.",
        });
    const result = {
      lat: Number(matches[0].lat),
      lng: Number(matches[0].lon),
      label: matches[0].display_name,
    };
    cache.set(key, result);
    if (cache.size > 300) cache.delete(cache.keys().next().value);
    res.json({
      ok: true,
      data: result,
      attribution: "© OpenStreetMap contributors",
    });
  } catch {
    res
      .status(503)
      .json({
        ok: false,
        error:
          "Could not find that address right now. Enter coordinates manually.",
      });
  }
});

module.exports = router;

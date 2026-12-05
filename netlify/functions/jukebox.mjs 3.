import { getStore } from "@netlify/blobs";

const STORE_NAME = "dicks-darts-jukebox";
const LIST_KEY = "requests";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Content-Type"
  }
});

async function getSpotifyToken() {
  const id = process.env.SPOTIFY_CLIENT_ID;
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!id || !secret) throw new Error("Spotify-nøgler mangler i Netlify.");
  const auth = Buffer.from(`${id}:${secret}`).toString("base64");
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: "grant_type=client_credentials"
  });
  if (!response.ok) throw new Error(`Spotify login fejlede (${response.status}).`);
  const data = await response.json();
  return data.access_token;
}

export default async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  const url = new URL(request.url);
  const action = url.searchParams.get("action") || "list";

  try {
    const store = getStore(STORE_NAME);

    if (request.method === "GET" && action === "search") {
      const query = (url.searchParams.get("q") || "").trim();
      if (query.length < 2) return json({ tracks: [] });
      if (query.length > 100) return json({ error: "Søgningen er for lang." }, 400);
      const token = await getSpotifyToken();
      const spotifyUrl = new URL("https://api.spotify.com/v1/search");
      spotifyUrl.searchParams.set("q", query);
      spotifyUrl.searchParams.set("type", "track");
      spotifyUrl.searchParams.set("limit", "8");
      const response = await fetch(spotifyUrl, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) return json({ error: `Spotify-søgning fejlede (${response.status}).` }, response.status);
      const data = await response.json();
      const tracks = (data.tracks?.items || []).map(track => ({
        id: track.id,
        uri: track.uri,
        name: track.name,
        artists: (track.artists || []).map(a => a.name).join(", "),
        album: track.album?.name || "",
        image: track.album?.images?.[1]?.url || track.album?.images?.[0]?.url || "",
        url: track.external_urls?.spotify || ""
      }));
      return json({ tracks });
    }

    if (request.method === "GET" && action === "list") {
      const requests = await store.get(LIST_KEY, { type: "json" }) || [];
      return json({ requests });
    }

    if (request.method === "POST" && action === "add") {
      const body = await request.json().catch(() => ({}));
      const track = body.track || {};
      if (!track.uri || !track.name || !track.artists) return json({ error: "Sangen mangler oplysninger." }, 400);
      const requests = await store.get(LIST_KEY, { type: "json" }) || [];
      if (requests.some(item => item.uri === track.uri)) return json({ ok: true, duplicate: true, requests });
      const item = {
        id: track.id || track.uri,
        uri: String(track.uri).slice(0, 200),
        name: String(track.name).slice(0, 200),
        artists: String(track.artists).slice(0, 200),
        image: String(track.image || "").slice(0, 1000),
        url: String(track.url || "").slice(0, 1000),
        addedAt: new Date().toISOString()
      };
      requests.push(item);
      await store.setJSON(LIST_KEY, requests.slice(-150));
      return json({ ok: true, requests: requests.slice(-150) }, 201);
    }

    return json({ error: "Ukendt handling." }, 404);
  } catch (error) {
    return json({ error: error.message || "Der opstod en fejl." }, 500);
  }
};

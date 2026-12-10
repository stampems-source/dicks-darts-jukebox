import { getStore } from "@netlify/blobs";
import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";

const STORE_NAME = "dicks-darts-jukebox";
const LIST_KEY = "requests";
const SPOTIFY_AUTH_KEY = "spotify-owner";
const SESSION_COOKIE = "jukebox_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12;
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  }
});

function cookieValue(request, name) {
  const cookies = request.headers.get("cookie") || "";
  const match = cookies.split(";").map(part => part.trim()).find(part => part.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : "";
}

function sign(value, secret) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function isAuthenticated(request) {
  const secret = process.env.JUKEBOX_SESSION_SECRET;
  if (!secret) return false;
  const token = cookieValue(request, SESSION_COOKIE);
  const [expiresAt, signature, extra] = token.split(".");
  if (!expiresAt || !signature || extra || !/^\d+$/.test(expiresAt) || Number(expiresAt) < Date.now()) return false;
  const expected = sign(expiresAt, secret);
  const providedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return providedBuffer.length === expectedBuffer.length && timingSafeEqual(providedBuffer, expectedBuffer);
}

function sessionCookie(value, maxAge, secure = true) {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly;${secure ? " Secure;" : ""} SameSite=Lax; Max-Age=${maxAge}`;
}

function spotifyRedirectUri(url) { return `${url.origin}/.netlify/functions/jukebox`; }

function makeOAuthState(secret) {
  const payload = Buffer.from(JSON.stringify({ at: Date.now(), nonce: randomBytes(18).toString("hex") })).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

function validOAuthState(value, secret) {
  const [payload, signature, extra] = String(value || "").split(".");
  if (!payload || !signature || extra) return false;
  const expected = Buffer.from(sign(payload, secret)), supplied = Buffer.from(signature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return Date.now() >= data.at && Date.now() - data.at < 10 * 60 * 1000 && typeof data.nonce === "string";
  } catch { return false; }
}

async function spotifyOwnerToken(store) {
  const id = process.env.SPOTIFY_CLIENT_ID, secret = process.env.SPOTIFY_CLIENT_SECRET;
  const saved = await store.get(SPOTIFY_AUTH_KEY, { type: "json" });
  if (!saved?.refreshToken) throw new Error("Spotify er ikke forbundet endnu. Arrangøren skal forbinde sin Spotify-konto.");
  if (!id || !secret) throw new Error("Spotify-nøgler mangler i Netlify.");
  const auth = Buffer.from(`${id}:${secret}`).toString("base64");
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST", headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: saved.refreshToken })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error("Spotify-forbindelsen skal fornyes. Arrangøren skal forbinde Spotify igen.");
  if (data.refresh_token) await store.setJSON(SPOTIFY_AUTH_KEY, { refreshToken: data.refresh_token, connectedAt: saved.connectedAt });
  return data.access_token;
}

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
  const url = new URL(request.url);
  const action = url.searchParams.get("action") || "list";

  if (request.method === "POST" && action === "login") {
    const password = process.env.JUKEBOX_PASSWORD;
    const secret = process.env.JUKEBOX_SESSION_SECRET;
    if (!password || !secret) return json({ error: "Login er ikke sat op endnu. Kontakt arrangøren." }, 503);
    const origin = request.headers.get("origin");
    if (origin && new URL(origin).host !== url.host) return json({ error: "Ugyldig anmodning." }, 403);
    const body = await request.json().catch(() => ({}));
    const supplied = typeof body.password === "string" ? body.password : "";
    const suppliedBuffer = Buffer.from(supplied);
    const expectedBuffer = Buffer.from(password);
    const matches = suppliedBuffer.length === expectedBuffer.length && timingSafeEqual(suppliedBuffer, expectedBuffer);
    if (!matches) return json({ error: "Forkert adgangskode. Prøv igen." }, 401);
    const expiresAt = String(Date.now() + SESSION_TTL_SECONDS * 1000);
    return new Response(JSON.stringify({ ok: true }), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "set-cookie": sessionCookie(`${expiresAt}.${sign(expiresAt, secret)}`, SESSION_TTL_SECONDS, url.protocol === "https:")
      }
    });
  }

  if (request.method === "POST" && action === "logout") {
    return new Response(JSON.stringify({ ok: true }), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "set-cookie": sessionCookie("", 0, url.protocol === "https:")
      }
    });
  }

  if (request.method === "GET" && url.searchParams.has("code") && url.searchParams.has("state")) {
    const clientId = process.env.SPOTIFY_CLIENT_ID, clientSecret = process.env.SPOTIFY_CLIENT_SECRET, sessionSecret = process.env.JUKEBOX_SESSION_SECRET;
    if (!clientId || ! clientSecret || !sessionSecret || !validOAuthState(url.searchParams.get("state"), sessionSecret)) {
      return new Response("Spotify-forbindelsen kunne ikke verificeres. Start forbindelsen igen fra jukeboxen.", { status: 400, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    }
    if (url.searchParams.has("error")) return Response.redirect(`${url.origin}/#jukebox`, 303);
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const tokenResponse = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST", headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: url.searchParams.get("code"), redirect_uri: `${url.origin}/.netlify/functions/jukebox` })
    });
    const data = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !data.refresh_token) return new Response("Spotify-forbindelsen fejlede. Tjek nøgler og Redirect URI i Spotify Developer Dashboard.", { status: 502, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    const store = getStore(STORE_NAME);
    await store.setJSON(SPOTIFY_AUTH_KEY, { refreshToken: data.refresh_token, connectedAt: new Date().toISOString() });
    return new Response('<!doctype html><meta charset="utf-8"><title>Spotify forbundet</title><p>Spotify er forbundet. Gå tilbage til jukeboxen og prøv igen.</p><a href="/#jukebox">Tilbage til jukeboxen</a>', { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }

  if (request.method === "GET" && action === "session") {
    return json({ authenticated: isAuthenticated(request) });
  }

  if (request.method === "POST" && action === "spotify-auth") {
    const adminPassword = process.env.JAM_ADMIN_PASSWORD || process.env.JUKEBOX_ADMIN_PASSWORD, secret = process.env.JUKEBOX_SESSION_SECRET;
    if (!adminPassword || !secret) return json({ error: "Arrangør-login er ikke konfigureret i Netlify." }, 503);
    const body = await request.json().catch(() => ({})), supplied = typeof body.password === "string" ? body.password : "";
    const a = Buffer.from(supplied), b = Buffer.from(adminPassword);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return json({ error: "Forkert arrangøradgangskode." }, 401);
    const authorize = new URL("https://accounts.spotify.com/authorize");
    authorize.search = new URLSearchParams({ client_id: process.env.SPOTIFY_CLIENT_ID || "", response_type: "code", redirect_uri: `${url.origin}/.netlify/functions/jukebox`, scope: "user-modify-playback-state", state: makeOAuthState(secret) }).toString();
    return json({ url: authorize.toString() });
  }

  if (!isAuthenticated(request)) return json({ error: "Log ind for at bruge jukeboxen." }, 401);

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

    if (request.method === "GET" && action === "spotify-status") {
      return json({ connected: Boolean(await store.get(SPOTIFY_AUTH_KEY, { type: "json" })) });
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
      const token = await spotifyOwnerToken(store);
      const queueUrl = new URL("https://api.spotify.com/v1/me/player/queue");
      queueUrl.searchParams.set("uri", String(track.uri).slice(0, 200));
      const queued = await fetch(queueUrl, {
        method: "POST", headers: { Authorization: `Bearer ${token}` }
      });
      if (!queued.ok) {
        const err = await queued.json().catch(() => ({})), reason = err.error?.reason;
        const spotifyMessage = typeof err.error?.message === "string" ? err.error.message : "";
        if (queued.status === 404 || reason === "NO_ACTIVE_DEVICE") return json({ error: "Spotify kan ikke finde en aktiv afspiller. Start Spotify på din enhed, og prøv igen.", spotifyMessage, reason }, 409);
        if (queued.status === 403) return json({ error: "Spotify afviste køen. Tjek at kontoen har Premium, og forbind Spotify igen.", spotifyMessage, reason }, 403);
        if (queued.status === 401) return json({ error: "Spotify-forbindelsen er udløbet. Arrangøren skal forbinde Spotify igen.", spotifyMessage, reason }, 401);
        return json({ error: `Spotify kunne ikke sætte sangen i kø (${queued.status}). ${spotifyMessage || "Prøv igen."}`, spotifyMessage, reason }, queued.status >= 400 && queued.status < 600 ? queued.status : 502);
      }
      if (requests.some(item => item.uri === track.uri)) return json({ ok: true, duplicate: true, queued: true, requests });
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
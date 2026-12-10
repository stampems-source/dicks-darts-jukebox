# Dicks & Darts Jukebox

## Login på jukeboxen

Jukeboxens søgning, ønskeliste og tilføjelse af sange kræver én fælles adgangskode. Resten af hjemmesidens festmenu er fortsat offentligt tilgængelig. Efter login huskes gæsten i 12 timer på den pågældende enhed.

Sæt disse miljøvariabler under **Netlify → Manage → Keys and secrets** for det site, der bygger dette GitHub-repository:

- `JUKEBOX_PASSWORD`: adgangskoden, arrangøren deler med gæsterne.
- `JUKEBOX_SESSION_SECRET`: en tilfældig hemmelig værdi på mindst 32 tegn, som kun bruges til at underskrive login-sessioner. Del den ikke med gæsterne.

Udrul sitet igen efter at have tilføjet variablerne. Hvis de mangler, viser loginformularen, at login ikke er sat op. Spotify-søgningen kræver fortsat `SPOTIFY_CLIENT_ID` og `SPOTIFY_CLIENT_SECRET`, som beskrevet i Netlify-funktionen.

Login er et delt gæstelogin, ikke personlige konti. Skift `JUKEBOX_PASSWORD` i Netlify for at ændre adgangskoden. Gamle sessioner udløber senest efter 12 timer.


## Spotify-afspilningskø

Sange, gæsterne tilføjer, sendes til Spotifys faktiske afspilningskø og gemmes derefter også på jukeboxens fælles ønskeliste. Spotify lægger sangene på den aktive afspiller; den starter ikke automatisk afspilning, hvis der ikke allerede er en aktiv enhed.

Før første brug:

1. I Spotify Developer Dashboard skal appens Redirect URI være præcis `https://tiny-druid-97bc12.netlify.app/.netlify/functions/jukebox`.
2. Netlify skal have `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `JAM_ADMIN_PASSWORD` (arrangørens admin-adgangskode) og de eksisterende jukebox-loginværdier.
3. Udrul sitet igen efter ændringer af Netlify-variabler.
4. Log ind på jukeboxen som gæst, udfyld arrangørens adgangskode under “Forbind Spotify”, og godkend den Spotify-konto, der skal modtage sangønskerne.

Spotify-kontoen skal have Premium og være aktiv på en afspiller, når en gæst sender et ønske. Forbindelsen gemmes server-side i Netlify Blobs og fornyes automatisk. Hvis godkendelsen fjernes eller udløber, skal arrangøren forbinde kontoen igen.

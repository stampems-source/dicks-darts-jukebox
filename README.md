# Dicks & Darts Jukebox

## Login på jukeboxen

Jukeboxens søgning, ønskeliste og tilføjelse af sange kræver én fælles adgangskode. Resten af hjemmesidens festmenu er fortsat offentligt tilgængelig. Efter login huskes gæsten i 12 timer på den pågældende enhed.

Sæt disse miljøvariabler under **Netlify → Manage → Keys and secrets** for det site, der bygger dette GitHub-repository:

- `JUKEBOX_PASSWORD`: adgangskoden, arrangøren deler med gæsterne.
- `JUKEBOX_SESSION_SECRET`: en tilfældig hemmelig værdi på mindst 32 tegn, som kun bruges til at underskrive login-sessioner. Del den ikke med gæsterne.

Udrul sitet igen efter at have tilføjet variablerne. Hvis de mangler, viser loginformularen, at login ikke er sat op. Spotify-søgningen kræver fortsat `SPOTIFY_CLIENT_ID` og `SPOTIFY_CLIENT_SECRET`, som beskrevet i Netlify-funktionen.

Login er et delt gæstelogin, ikke personlige konti. Skift `JUKEBOX_PASSWORD` i Netlify for at ændre adgangskoden. Gamle sessioner udløber senest efter 12 timer.

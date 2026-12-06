# Mia San Wo? (Bayern ÖPNV Live – 0 € Web-App / PWA + Scriptable Widget)

Live-Abfahrten für ganz Bayern – nach Kategorien (**U-Bahn, S-Bahn, Tram, Bus, Regio, Fernverkehr**), mit GPS-Standort, Haltestellensuche, Favoriten und Live-Wetter – komplett ohne Apple Developer Account (\$0).

## Kostenlos online stellen (0 €)

### Option A – Cloudflare Pages (empfohlen, inkl. direkter DEFAS-Bayern-Echtzeit)
1. Diesen Ordner (`bayern-oepnv-app`) in ein kostenloses GitHub-Repository hochladen.
2. Bei [Cloudflare Pages](https://pages.cloudflare.com/) kostenlos anmelden → **Create a project → Connect to Git** → dein Repo auswählen (Build-Befehl leer lassen, Output-Ordner: `bayern-oepnv-app` bzw. `.`).
3. Fertig! Durch `functions/api/defas.js` nutzt die App automatisch die offizielle **DEFAS-Bayern-API** (100 % Live-Echtzeit in ganz Bayern) mit Transitous als Fallback.

### Option B – GitHub Pages (100 % statisch, 0 €)
1. Den Inhalt von `bayern-oepnv-app` in ein GitHub-Repo pushen.
2. Im Repo unter **Settings → Pages → Source: Deploy from a branch** aktivieren.
3. Fertig! Die App nutzt automatisch **Transitous** (GTFS-RT mit vollem Browser-CORS).

## Als „echte App“ auf dem iPhone installieren
1. Deine URL in **Safari** auf dem iPhone öffnen.
2. Unten auf **Teilen** (Quadrat mit Pfeil) tippen → **„Zum Home-Bildschirm“**.
3. Die App startet danach im Vollbild mit eigenem Icon – genau wie eine App-Store-App.

## Mit dem Scriptable-Widget verbinden (optional)
In `Bayern_Standort_Widget.scriptable` einfach deine URL bei `CONFIG.webAppUrl` eintragen – dann öffnet ein Tipp auf dein Home-Screen-Widget direkt die volle App!

### Widget-Parameter im iOS-Widget-Editor
Du kannst für jedes Widget einzeln im Feld **Parameter** festlegen, was es anzeigen soll:
- `U-Bahn` / `S-Bahn` / `Tram` / `Bus` / `Regio` / `Fern`
- Kombinationen wie `U-Bahn,S-Bahn` oder `Tram,Bus`
- `Kategorien` (Standard im Large-Widget) oder `Haltestellen`

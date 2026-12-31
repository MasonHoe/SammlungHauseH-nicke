# Sammlung Hause Hönicke – Projekt-Handoff

PWA zum Katalogisieren von allem, was gesammelt wird (Schallplatten, Exit-Spiele, Brettspiele, Funko Pops, eigene Kategorien).
Hauptzweck: unterwegs nachsehen, ob etwas schon da ist.

## Stack & Hosting
- Node.js 20+ / Express, PostgreSQL, Vanilla-JS-Frontend ohne Build-Schritt (`public/`) – gleicher Aufbau wie `mmo-companion`
- Design: Mason Design System (Tokens in `public/styles.css`)
- Railway: Services `web` (dieses Repo, Auto-Deploy von `main`) und `Postgres`, Region EU West
- Schema in `src/schema.sql`, idempotent, läuft bei jedem Start

## Railway-Variablen (Service `web`)
| Variable | Zweck |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `APP_PASSWORD` | optional. Ohne diese Variable wird das Passwort beim ersten Öffnen in der App festgelegt (scrypt-Hash in `settings`) und ist im Setup änderbar |
| `SESSION_SECRET` | optional, sonst einmalig erzeugt und in `settings` gespeichert |
| `IMPORT_JSON` | optional: einmaliger Import einer Liste beim Start (Format in `src/import.js`); jede `id` läuft nur einmal, vorhandene Titel werden übersprungen |
| `BGG_TOKEN` | optional, schaltet BoardGameGeek statt Wikidata für Spiele-Vorschläge ein |

## Kernkonzepte
- **Kategorie** (`categories`): Name, Symbol, Bezeichnung des Titels und frei definierbare Felder
  (`fields` = `[{ key, label, type: text|number|select|check, options?, main? }]`). `main` = Untertitel und Gruppierung (z. B. Künstler).
- **Eintrag** (`items`): Titel, Feldwerte in `data` (jsonb), Status `owned`/`wish`, Anzahl, Notiz, optional Foto
- **Fotos** (`photos`): im Browser verkleinert (max. 1200 px + Vorschaubild 192 px), als bytea gespeichert, Auslieferung über `/img/:id/:version/:size.jpg`
- Die App lädt alles über `/api/data` und sucht/filtert lokal; der letzte Stand liegt im localStorage, damit Nachsehen auch ohne Netz geht. Ändern geht nur online.

## Dateien
- `src/lib.js` – reine Logik (Felder prüfen, Werte säubern, Sammeleingabe, CSV), getestet in `test/lib.test.js`
- `src/api.js` – REST-API, Standard-Kategorien (`src/presets.json`) beim ersten Start
- `src/server.js` – Express, Login, statische Dateien
- `public/` – PWA (Manifest, Service Worker, `app.js`)

## Lokal starten
```
DATABASE_URL=postgres://… npm run dev
npm test
```

## Scannen & Online-Vorschläge (v0.2)
- **Scanner** (`public/scan.js`): `BarcodeDetector` des Browsers, sonst die mitgelieferte zxing-Variante aus `public/vendor/` (iPhone/Safari). EAN-13, EAN-8, UPC-A/E, mit Prüfziffer. Ohne Kamera lässt sich die Nummer eintippen.
- **Ablauf beim Scannen aus der Suche:** erst in der Sammlung nach dem Code suchen → „Haben wir schon“. Sonst `/api/lookup?barcode=…`; passt der Vorschlag zu einem Eintrag ohne Code, wird der Eintrag geöffnet und der Code zum Speichern vorgeschlagen, ansonsten ein neuer Eintrag vorbereitet.
- **Vorschläge** (`src/lookup.js`, Route `/api/lookup`): je Kategorie einstellbar (`categories.lookup`: `''`, `music`, `boardgame`).
  - Alben beim Tippen: iTunes Search API (ohne Schlüssel)
  - Platten per Barcode: zuerst MusicBrainz (Label, Format) – diese Abfrage macht der Browser direkt (Drosselung pro IP, der Server teilt sich seine); der Server liefert die Adresse und ordnet die Antwort zu (`/api/lookup/map`). Kennt MusicBrainz den Code nicht, fragt der Server iTunes und Deezer nach dem Album zu diesem Code.
  - Brett- und Kartenspiele: Wikidata (ohne Schlüssel) – oder BoardGameGeek, sobald die Variable `BGG_TOKEN` gesetzt ist (Token über boardgamegeek.com/applications)
  - Barcode allgemein: UPCitemdb, kostenloser Zugang ohne Schlüssel (100 Abfragen pro Tag und IP). Unzuverlässig, weil das Limit an der geteilten Server-IP hängt und UPCitemdb keine Abfragen aus dem Browser erlaubt (kein CORS).
  - Nicht gefundene Codes stehen im Log („Lookup Barcode … nichts gefunden“).
- Die Zuordnung auf die frei benannten Felder läuft über den Feldnamen (`lib.applyAttrs`: Künstler, Jahr, Label, Format, Verlag, Spieler, Dauer, Nummer).
- Beim Start schreibt der Server einen kurzen Test von iTunes und Wikidata ins Log („Online-Quellen: …“); abschaltbar mit `LOOKUP_SELFTEST=0`.
- Tests ohne Netz: `test/fixtures.js`; lokal mit Fixtures starten: `node -r ./test/mock-fetch.js src/server.js`

## Ideen für später
- Discogs als Quelle für Vinyl-Barcodes (braucht ein kostenloses Token)
- Cover automatisch übernehmen (Cover Art Archive)
- Vorschläge für Funko Pops (bisher nur über den Barcode)
- Verliehen an … / Standort
- Automatisches Backup in einen Railway-Bucket (wie beim MMO Companion)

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

## Ideen für später
- Barcode scannen (EAN) zum Nachsehen und Eintragen
- Automatisch ausfüllen: Discogs (Platten), BoardGameGeek (Brettspiele)
- Verliehen an … / Standort
- Automatisches Backup in einen Railway-Bucket (wie beim MMO Companion)

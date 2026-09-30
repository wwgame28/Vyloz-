# НЕ СМОТРИ НАЗАД — Phaser mobile horror MVP

A portrait-first browser horror prototype designed for iPhone/mobile.

## Included
- Phaser 3.90 runtime via CDN
- procedural 2.5D corridor and interactive doors
- iOS DeviceOrientation permission flow
- sensor gameplay with touch fallbacks
- vibration cues when supported
- generated WebAudio ambience and impacts
- final delayed scare
- PWA manifest/service worker
- selected CC0 production asset map in `ASSETS.md`

## Run locally
Serve the folder over HTTP/HTTPS (opening `index.html` as a `file://` URL is not recommended):

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

On iPhone, sensor access normally requires HTTPS and a user gesture; the **ВОЙТИ** button is the permission gesture. If sensor permission is denied, the game remains completable with touch gestures.

## Production note
The MVP intentionally renders its own art and synthesizes sound so the game stays small and deterministic. `ASSETS.md` lists the selected free CC0 packs for the visual/audio production pass.

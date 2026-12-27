# Fantom – přehled hry a technického fungování (rešerže)

Tento dokument shrnuje herní principy, architekturu, datový formát mapy, fungování klienta i nasazení projektu **Fantom**. Je určen jako rychlý a kompletní kontext pro navazující práci v jiném chatu.

---

## 1. Princip hry

**Fantom** je tahová, asymetrická multiplayerová hra pro **2 až 5 hráčů** hraná přes web/mobilní prohlížeč (včetně instalace jako PWA na Android):

- **Role:** 1 hráč hraje za **Fantoma** (prchá nočním městem v utajení), 1–4 hráči hrají za **detektivy** (spolupracují na jeho dopadení).
- **Pořadí tahů:** Fantom, poté detektivové v pevném pořadí, pak opět Fantom.
- **Druhy dopravy:**
  - **Pěšky** (interní typ `foot`)
  - **Autobus** (interní typ v datech mapy `tram` – zachováno kvůli zpětné kompatibilitě s editorem mapy, v UI se zobrazuje jako *Autobus*)
  - **Loď** (interní typ `boat`)
- **Délka tahu a vícetahy:**
  - Základní tah vede přes 1 spoj (`1×`).
  - Každý hráč (Fantom i detektivové) má za partii **1 dvojtah (`2×`)**, kdy v jednom tahu projede 2 navazující spoje (lze kombinovat dopravu i se vrátit).
  - Trojtahy (`3×`) jsou zrušeny.
- **Skrytá poloha a odhalování Fantoma:**
  - Polohy detektivů jsou vždy veřejné.
  - Fantomova poloha je detektivům **skrytá**; po každém tahu vidí detektivové pouze použitý druh dopravy (u dvojtahu oba druhy v pořadí).
  - Fantom se veřejně **odhalí po každém 4. svém tahu** (4., 8., 12., 16., 20. tah) na cílovém poli tahu. Další Fantomův tah polohu opět skryje.
  - Přeskočený tah (vypršení času) se započítává do 4tahového intervalu odhalení, ale **nepočítá se** do 21 tahů potřebných k vítězství Fantoma.
- **Podmínky vítězství:**
  - **Detektivové vyhrají**, pokud:
    1. detektiv ukončí tah na Fantomově stanovišti (průjezd přes Fantoma v mezikroku dvojtahu ho nechytí),
    2. Fantom vstoupí na pole obsazené detektivem (včetně mezikroku dvojtahu),
    3. Fantom na začátku svého tahu nemá žádný legální volný tah (zablokování),
    4. Fantom opustí partii / vzdá se.
  - **Fantom vyhraje**, pokud:
    1. úspěšně odehraje **21 svých tahů** bez dopadení,
    2. odejdou všichni detektivové.
- **Časové režimy:**
  - **Rychlá partie:** 5 minut na tah.
  - **Pohodová partie:** 15 minut na tah.
  - Čas běží autoritativně na serveru i při zavřeném prohlížeči/aplikaci. Po vypršení se tah automaticky přeskočí.

---

## 2. Průběh partie z pohledu hráče

1. **Úvodní obrazovka (`#welcome`):**
   - Krátký třívětý úvod do pravidel hry.
   - Přepínač **Založit novou hru** / **Připojit se kódem**.
   - Zakladatel zadá jméno a tempo → dostane **4znakový čitelný kód** (bez zaměnitelných znaků `0/O/1/I/L`, např. `K7M4`).
   - Ostatní hráči se připojí kódem nebo jedním kliknutím přes **pozvánkový odkaz (`/?code=K7M4`)**, který předvyplní kód a přepne na připojení.
2. **Čekárna (`phase-lobby`):**
   - Zobrazuje se čistá čekárna (na mobilu bez zbytečné mapy): velký kód partie + tlačítka **Sdílet pozvánku** (`navigator.share` na mobilu / kopírování odkazu na PC) a **Kopírovat kód**.
   - Výběr role (Fantom / Detektiv) a potvrzení (uzamčení). Jakmile jeden hráč potvrdí Fantoma, karta Fantoma se pro ostatní zablokuje s informací, kdo ji obsadil (totéž při plných 4 detektivech).
   - Zakladatel má tlačítko **Zahájit hru**, které je neaktivní s jasným důvodem, dokud nejsou alespoň 2 hráči, přesně 1 Fantom a všichni nemají potvrzené role.
3. **Rozmístění (`phase === 'placement'`):**
   - Nejdříve si postupně zvolí libovolné startovní stanoviště detektivové (mohou stát i na stejném), jako poslední volí Fantom (nesmí na pole detektiva).
   - Nad mapou svítí výrazný upozorňovací pruh (`#turn-banner`), aby hráč přesně věděl, že má klepnout na číslo na mapě a potvrdit start.
   - Po rozmístění všech hráčů jsou startovní pozice veřejné a začíná 1. tah Fantoma (spustí se časovač).
4. **Hraní (`phase === 'playing'`):**
   - Hráč na tahu volí délku tahu (`1×` / `2×`), druh dopravy (`Pěšky` / `Autobus` / `Loď`) a klikáním na zvýrazněné sousední uzly skládá trasu.
   - Tah se odešle až po kliknutí na **Potvrdit tah**.
5. **Konec partie (`phase === 'finished'`):**
   - Zobrazí se vítěz, důvod ukončení a v záznamu se odhalí celá Fantomova trasa.
   - Zakladatel může spustit **Hrát znovu** (zachová kód, hráče, role i tempo a vrátí partii do rozmístění), každý hráč se může vrátit do menu.

---

## 3. Technická architektura a bezpečnost

Projekt je postavený na **Node.js (>= 24) + TypeScriptu** bez externích běhových knihoven (pouze `@types/node` a `typescript` jako devDependencies):

- **Autoritativní herní jádro ([src/game.ts](file:///d:/Fantom/src/game.ts)):**
  - Veškerý interní stav drží v privátních polích (`#map`, `#players`, `#history`, `#publicPosition`, …).
  - Ověřuje veškerá pravidla tahu (celou trasu před změnou stavu, zásoby dvojtahů, kontakt, blokování, vypršení času, výhry).
  - Jediný výstup pro klienty je metoda `game.view(viewerId)`, která vrací hlubokou kopii (`structuredClone`) a pro detektivy **nikdy neposílá** tajnou polohu Fantoma ani tajné úseky jeho historie.
- **HTTP server ([src/server.ts](file:///d:/Fantom/src/server.ts)):**
  - Spravuje místnosti (`rooms`), relace (`sessions` s náhodným 64znakovým Bearer tokenem) a serverový 500ms časovač pro vypršení tahů a úklid místností neaktivních déle než **6 hodin** (`ROOM_TTL_MS`).
  - Endpointy:
    - `GET /health` – kontrola běhu pro hosting.
    - `GET /api/map` – vrací JSON aktuální mapy.
    - `GET /api/state` – vrací aktuální stav místnosti a projekci hry pro přihlášeného hráče (podle `Authorization: Bearer <token>`).
    - `POST /api/action` – akce `create`, `join`, `role`, `lock`, `start`, `replay`, `place`, `move`, `leave`.
  - Ochrana proti souběhu a duplicitám: každá změna zvyšuje `revision`; POST akce v místnosti vyžadují shodu `revision`, jinak vrátí `STALE_STATE`.
  - Bezpečnostní hlavičky: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, kontrola `Origin` (povoluje `http://` i `https://` pro stejný `Host`) a striktní **CSP** (`default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'`) – klient proto nesmí používat inline skripty ani inline CSS `style`.
  - Naslouchání: lokálně `127.0.0.1:3000`; pokud je nastaveno `PORT` (cloud hosting) nebo `HOST`, naslouchá na `0.0.0.0:$PORT`.

---

## 4. Mapa a datové schéma

Mapa je datově oddělena od podkladové ilustrace:

- **Podkladová ilustrace:** [public/map-night.jpg](file:///d:/Fantom/public/map-night.jpg) — noční ilustrovaná mapa na výšku (`900×1600`, poměr 9:16 pro mobily).
- **Datový soubor:** [data/maps/river-city-v2.json](file:///d:/Fantom/data/maps/river-city-v2.json):
  - `id`: `"river-city-v2"`
  - `width`: `900`, `height`: `1600`
  - `nodes`: 41 stanovišť `{ id, x, y, name? }` (`name` je volitelné a ve hře se nezobrazuje, hráči vidí jen čísla stanovišť).
  - `edges`: 66 obousměrných spojů `{ from, to, type, points? }` — 54 pěších (`foot`), 9 autobusových (`tram`), 3 lodní (`boat`); 41 spojů obsahuje volitelné pole `points: [{ x, y }, ...]` pro body ohybu podél ulic a řeky.
- **Validátor mapy:** [scripts/validate-map.mjs](file:///d:/Fantom/scripts/validate-map.mjs) (`npm run map:check`) ověřuje unikátní ID, rozsah souřadnic, platné typy dopravy, volitelné `name` a `points`, absenci smyček/duplicit a souvislost celé sítě (BFS).

---

## 5. Frontend, mobilní ovládání a PWA

Klient je napsaný v čistém HTML/CSS/ES modulech bez bundleru ([public/index.html](file:///d:/Fantom/public/index.html), [public/app.js](file:///d:/Fantom/public/app.js), [public/style.css](file:///d:/Fantom/public/style.css)):

- **Stabilní SVG mapa:**
  - `initBoard()` vykreslí `<svg>` s podkladem `/map-night.jpg`, vrstvou hran a vrstvou uzlů **pouze jednou**.
  - Pravidelná synchronizace (`refresh()` každých 1,5 s) volá pouze `updateBoard()`, které přepíná CSS třídy uzlů a hran bez přepisování DOMu (neztrácí se zoom ani pozice pohledu).
- **Křivky tras:**
  - Spoje se vykreslují jako `<path>` pomocí plynulé křivky **Catmull-Rom → Cubic Bézier** přes `edge.points`.
  - Barevné rozlišení: pěšky (přerušovaná písková), autobus (oranžová), loď (přerušovaná tyrkysová); dostupné sousední spoje svítí zeleně, skládaná trasa zlatě.
- **Dotykové ovládání a zoom:**
  - Pan a pinch-to-zoom přes **Pointer Events** + kolečko myši; transformace se aplikuje přes SVG atribut `transform` na `<g id="viewport">` (100% kompatibilní s CSP).
  - `setPointerCapture` se zapíná až při skutečném tažení (`> 10 px`) nebo při dvou prstech, aby neblokovalo klikání na uzly.
  - Každý uzel má velký neviditelný dotykový hitbox (`r=36`) nad viditelným bodem (`r=18`).
  - Plovoucí tlačítka na mapě: `+`, `−`, `Reset`, `Já` (vycentrování na vlastní pozici).
- **Mobilní rozložení (`<= 850px`):**
  - V čekárně se skrývá mapa a zobrazuje čistý seznam karet (kód/sdílení, role, hráči).
  - Ve hře se přepíná pomocí záložek **Mapa / Hráči / Záznam** a dole je fixní panel pro ovládání tahu.
- **PWA (instalovatelná aplikace na Android):**
  - [public/manifest.json](file:///d:/Fantom/public/manifest.json), [public/icon.svg](file:///d:/Fantom/public/icon.svg), [public/sw.js](file:///d:/Fantom/public/sw.js) (kešuje `/map-night.jpg` a ikonu, `/api/*` nechává vždy online).
  - Relační token je uložený v `localStorage`, takže minimalizace nebo zavření aplikace hráče neodhlásí z rozehrané partie.

---

## 6. Struktura projektu, příkazy a nasazení

### Klíčové soubory
- `src/game.ts` – herní jádro a pravidla
- `src/server.ts` – HTTP server, místnosti, relace, statické soubory
- `data/maps/river-city-v2.json` – data aktuální noční mapy
- `public/` – klient (`index.html`, `app.js`, `style.css`, `identity.css`, `map-night.jpg`, `manifest.json`, `icon.svg`, `sw.js`)
- `scripts/validate-map.mjs` – kontrola dat mapy
- `tests/game.test.mjs`, `tests/server.test.mjs` – 22 automatických testů (jádro + HTTP průchod)
- `docs/GAME_RULES.md`, `STATUS.md` – pravidla a průběžný stav projektu
- `render.yaml` – konfigurace automatického nasazení na Render.com

### Příkazy (Windows PowerShell používá `npm.cmd`)
- `npm.cmd run check` – typová kontrola TypeScriptu (`tsc --noEmit`)
- `npm.cmd run build` – kompilace `src/` → `dist/`
- `npm.cmd run map:check` – validace `data/maps/river-city-v2.json`
- `npm.cmd test` – build + všech 22 testů (`node --test tests/*.test.mjs`)
- `npm.cmd start` – build + spuštění serveru (`http://127.0.0.1:3000`)

### Nasazení
- Repozitář: `https://github.com/Flastrik76/Fantom` (větev `main`).
- Hosting: **Render.com** (Blueprint přes `render.yaml`, Node 24, bezplatný tarif, healthcheck `/health`). Každý `git push` na `main` automaticky nasadí novou verzi.

---

## 7. Známá omezení a prostor pro další rozvoj

- **Stav pouze v paměti:** restart serveru (nebo uspání na bezplatném tarifu Renderu po 15 minutách nečinnosti) smaže rozehrané partie. Dlouhodobější řešení je perzistence (např. SQLite / JSON na disku / databáze – Etapa E ve `STATUS.md`).
- **Synchronizace pollingem (1,5 s):** jednoduché a spolehlivé přes HTTP, do budoucna lze případně nahradit WebSockety nebo SSE pro okamžitou odezvu a nižší datový provoz.
- **Notifikace / upozornění na tah:** zatím bez zvukových signálů nebo push notifikací, když na hráče přijde řada.
- **Další mapy / editor:** schéma mapy je oddělené a zpětně kompatibilní (`node.name` i `edge.points` jsou volitelné), takže přidání výběru z více map v čekárně je snadné.

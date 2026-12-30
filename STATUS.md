# Stav projektu Fantom

## Dokončeno

- Etapa A: dohody o pravidlech jsou v [GAME_RULES.md](./docs/GAME_RULES.md).
- Etapa B: první síť mapy je připravena pro herní testování (stav playtest-ready).
- Provedena obrazová kontrola zvětšených výřezů všech čtyř oblastí, středu a mostů.
  Výsledky a důvody jednotlivých změn: [MAP_AUDIT.md](./docs/MAP_AUDIT.md).
- Mapa má 70 skutečných kruhových stanovišť. ID 40, které leželo mimo kruh na nábřeží,
  bylo vyřazeno; ostatní stabilní ID zůstala zachována, nepřečíslovávala se.
- Pěší síť má 88 spojů: 87 odvozených z tmavých cest a potvrzené spojení 68–61.
  Oproti předchozímu návrhu bylo odstraněno 20 chybných a přidáno 28 chybějících spojů.
- Zachováno všech pět tramvajových linek (15 úseků) a lodní linka
  34–39–36–42–44–41–45–38 (7 úseků). Spoj 8–1 zůstává vyloučen.
- Originální ilustrace zůstala nezměněná. Čísla a trasy jsou oddělené vrstvy.
- [Interaktivní přehled](./assets/map-review.html) nabízí vrstvy dopravy, zvětšení,
  zesvětlení podkladu a zvýraznění sousedů. Funguje lokálně bez instalace a serveru.
- Generátor obnovuje přehled, číslovanou mapu a SVG z jediného datového zdroje.
- Etapa C: založen místní Git, TypeScript/Node.js projekt, zamčené závislosti,
  sestavení a úlohy pro VS Code. První commit ani publikování na vzdálený server
  nebyly provedeny.
- Implementováno [serverové herní jádro](./src/game.ts): rozmístění, pořadí,
  pohyb po celé trase, zásoby vícetahů, chycení, blokování, odhalování, timeouty,
  výhry a odchody. Pravidlová část etapy F je připravena před klientským UI.
- Klientské pohledy vznikají oddělenou projekcí; detektiv nedostává aktuální
  tajnou polohu ani tajné úseky historie. Mapová data se při založení partie kopírují.
- Připraven [technický plán](./docs/ARCHITECTURE.md) a [návod](./README.md).

## Ověření

- Sestavení TypeScriptu prošlo. Všech 21 automatických testů herního jádra prošlo,
  včetně vítězství po 21 skutečných tazích a porovnání celých detektivních pohledů
  při dvou různých skrytých polohách Fantoma.
- Spuštěna konzolová ukázka na skutečné mapě: dvojtah 35–44–37 je pro Fantoma
  viditelný, v detektivově pohledu je poloha skrytá a historie uvádí pouze dopravu.

- Příkaz node scripts/validate-map.mjs prošel: unikátní ID a hrany, platné typy,
  soulad souřadnic s číslovaným SVG, souvislost celé sítě, geometrie pěších cest
  nepřeskakuje jiné stanoviště, zachované zadané tramvajové a lodní trasy.
- V prohlížeči ověřeno zvýraznění spojů: 44 sousedí pěšky s 35, 37, 51;
  35 s 28 a 44; 8 pouze se 17. ID 40 v přehledu není.
- Kontrola geometrie nenahrazuje obrazové ověření: první síť byla sestavena
  z obojího, podle konvencí zapsaných v pravidlech a obrazovém auditu.

## Otevřené, neblokující

- Čtyři kreslené odbočky končící mimo stanoviště jsou pro první verzi vynechány;
  přesný seznam je v auditu. Nečekáme na hromadné potvrzování spojů uživatelem.
- Herní vyvážení mapy se doladí při hraní. Případné změny hran se provedou v datech,
  bez přepisování ilustrace nebo přečíslování stanovišť.

## Další krok

Etapa E: trvalé ukládání a bezpečné obnovení partie a identity po restartu.
Poté nastavení přístupu z telefonů a společné herní testování.

## Doplněno: místní hratelný prototyp

- [HTTP server](./src/server.ts) propojuje jádro, čekárnu, náhodné relační tokeny
  a kódy pozvánek. Identita pochází z tokenu, nikoli z ID dodaného v těle příkazu.
- [Klient](./public/index.html) nabízí vlastní volbu a uzamčení rolí, start
  zakladatelem, rozmístění na mapě, celé vícetahy s kombinací dopravy, odpočet,
  viditelné pozice hráčů, veřejnou historii a výslovný odchod.
- Serverový časovač běží i bez připojených klientů. Revize odmítá zastaralé
  příkazy a opakované odeslání stejného tahu. Klienti obnovují stav každých 1,5 s.
- Všech 22 testů prošlo včetně HTTP průchodu dvěma hráči, kontroly tajné polohy,
  podvržené identity, uzamčených rolí, timeoutu, revizí a nepřístupnosti zdrojů.
- Spuštění: npm.cmd start, adresa http://127.0.0.1:3000.
- V prohlížeči ověřeno založení, volba role, zobrazení mapy, potvrzení startu 35
  a dvojtah 35–44–37: odečet jednoho dvojtahu, předání tahu detektivovi,
  aktualizace počítadla na 1/21 a historie. Druhý hráč byl pro tento UI test
  připraven přes HTTP; kompletní hraní na telefonu dosud neověřeno.
- Pro snazší testování ve dvou oknech ukazuje karta prohlížeče ikonu, roli, jméno
  a kód partie. Stejná identita je barevně zvýrazněná nad mapou.
- Po konci partie může zakladatel tlačítkem „Hrát znovu“ spustit nové kolo se
  stejným kódem, hráči, rolemi a režimem. Partie se vrátí do rozmístění.
- Omezení: pouze místní počítač, stav v paměti, bez obnovy ztraceného tokenu,
  bez úklidu starých místností a bez produkčního omezení četnosti požadavků.
  Limit prototypu je 500 relací do restartu. Nezveřejňovat server v tomto stavu.

## Doplněno: mobilní redesign a noční mapa v2

- Nasazena nová mobilní noční mapa na výšku (`900×1600`): podklad
  [map-night.jpg](./public/map-night.jpg) a datový soubor
  [river-city-v2.json](./data/maps/river-city-v2.json) (41 stanovišť s českými
  názvy, 54 pěších, 9 tramvajových a 3 lodní spoje; 41 spojů s body ohybu `points`).
- [Server](./src/server.ts) načítá `data/maps/river-city-v2.json` a servíruje
  `/map-night.jpg` z `public/`; stará cesta `/map.jpg` je vypnuta.
- [Herní jádro](./src/game.ts) a [validátor mapy](./scripts/validate-map.mjs)
  rozšířeny o podporu volitelných polí `node.name` a `edge.points` a ověření
  souvislosti nové sítě.
- [Klient](./public/app.js) přepracován na stabilní SVG mapu (`initBoard` jednou,
  `updateBoard` při `refresh` mění jen třídy), plynulé Catmull-Rom → Cubic Bézier
  křivky tras barevně rozlišené podle dopravy (`foot`, `tram`, `boat`), zvětšené
  neviditelné hitboxy uzlů (`r=36`), pan & pinch-to-zoom (Pointer Events + kolečko
  přes SVG `transform` v souladu s CSP) a tlačítka `+`, `−`, `Reset`, `Já`.
- [Rozložení](./public/index.html) a [styly](./public/style.css) sladěny do
  tmavého nočního tématu; na úzkých displejích (`<= 850px`) přepíná UI na záložky
  `Mapa / Hráči / Záznam` a zobrazuje fixní spodní panel pro tah. Kolidující
  přepis `.identity` v [identity.css](./public/identity.css) byl odstraněn.
- Ověřeno: `node --check public/app.js`, `npm run check`, `npm run map:check`,
  `npm run build` i všech 22 automatických testů (`npm test`) prošlo.
- Zjednodušen vstup do hry a čekárna: kód partie zkrácen na 4 čitelné znaky
  (bez `0/O/1/I/L`), přidány pozvánkové odkazy (`?code=XXXX`) s tlačítkem pro
  sdílení/kopírování, přepínač Založit / Připojit se, blokování obsazené role
  Fantoma (i plných detektivů) v UI, přehledná mobilní čekárna bez zbytečné mapy
  před startem a opraven výběr uzlů (pointer capture až při skutečném tažení).
- Připravena PWA a online nasazení přes GitHub: přidány `public/manifest.json`,
  `public/icon.svg`, `public/sw.js` a `render.yaml`; server doplněn o `/health`,
  podporu `HOST`/`PORT`, HTTPS `Origin` a úklid neaktivních místností (TTL 6 h);
  klient ukládá relaci do `localStorage`.
- Úpravy po prvním testu na PC a mobilu: přidán krátký úvod hry na vstupní
  obrazovku, výrazný banner pro volbu startovního pole, skrytí názvů uzlů
  (zobrazují se jen čísla), přejmenování tramvaje na autobus a zrušení trojtahů
  (`3×`) v jádru, UI, pravidlech i testech.
- Rozšíření hratelnosti a atmosféry (v souladu s CSP): zásoba dvojtahů snížena
  na `1×` za partii; přidán banner a stálý horní pruh Fantomovy dopravy s odpočtem
  do odhalení; zvukové a vibrační upozornění na tah + 2s overlay „Jsi na tahu!“
  + pulzující panel + titulek stránky; atmosférické noční pozadí úvodní obrazovky;
  plynulá animace přesunu figurek po křivce, zvýraznění posledního tahu detektiva,
  radarový efekt s vycentrováním při odhalení a animované přehrání partie (Replay).
- Odstraněny staré a nepoužívané soubory z verze v1 (`assets/`,
  `data/maps/river-city-v1.json`, `docs/MAP_AUDIT.md`, `scripts/render-map-audit.mjs`,
  `scripts/validate-map.ps1`, `public/identity.css`, `.audit/`, `src.zip` a staré
  logy); `scripts/demo-game.mjs` přepnuto na `river-city-v2.json`.
- Přepracováno mobilní rozvržení (`<= 850px`): celoobrazovkový režim (`100dvh`)
  bez zbytečného scrollování, skrytá hlavička během hry, kompaktní horní pruh,
  menší ikony zoomu (`+`, `−`, `↻`, `◎`), přesun tlačítka „Vzdát / opustit“ do
  záložky Hráči a vysouvací spodní lišta pro tah (v zasunutém stavu jeden úzký
  řádek s ikonami dopravy a tlačítkem Potvrdit). Přepočet zoomu/panu převeden na
  přesnou SVG matici `getScreenCTM()`.
- Na mobilu skryta zbytečná tlačítka `+`, `−` a `Reset` (zoom 2 prsty), na mapě
  ponechána jen malá kulatá ikona soustředných kruhů pro vycentrování na hráče;
  přidán výrazný informační overlay přes mapu při chycení Fantoma a konci partie.
- Mapa přepnuta na dynamický SVG `viewBox` přes `ResizeObserver`: automaticky
  se přizpůsobuje přesnému rozlišení a poměru stran každého displeje (např.
  20:9 Motorola G72 i 19.5:9 Huawei P30) bez černých okrajů, od kraje ke kraji,
  s plynulým oddálením až na celou mapu i přiblížením.

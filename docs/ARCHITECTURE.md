# Technický základ a implementační plán

## Zvolený základ

- Node.js 24, TypeScript, ES moduly; konkrétní závislosti zamyká package-lock.json.
- Přísná kontrola typů; zdroje v src, přeložené soubory v dist.
- Serverové herní jádro bez běhových závislostí.
- Testy ve vestavěném testovacím nástroji Node.js proti přeloženému kódu.
- Pro klientský prototyp HTML/CSS a SVG nad stávající ilustrací; žádná instalace
  aplikace na telefonu. Herní serverové třídy se do klienta nesmí přibalit.
- Lokální Git; node_modules, dist, dočasné výřezy a budoucí runtime data se neverzují.
- Pro trvalé ukládání v etapě E se počítá se SQLite. Databáze zatím není implementována.
- Poskytovatel veřejného hostingu zatím není vybraný; nyní není potřeba nic platit.

## Implementované jádro

[Game](../src/game.ts) přijímá již uzamčený seznam rolí a pořadí detektivů.
Samo čekárnu ani autentizaci zatím nenahrazuje.

- place: postupné rozmístění detektivů, následně Fantoma.
- move: ověření celé trasy a zásob před změnou stavu, následně provedení tahu.
- expireTurn: přeskočení vypršelého tahu na pokyn serverového časovače.
- leave: výslovné vzdání/odchod; odpojení prohlížeče tuto operaci nevyvolává.
- view: nový, od interního stavu oddělený pohled pro konkrétního účastníka.
- getMap: oddělená kopie mapy připnuté k partii.

Jádro odlišuje Fantomovy skutečné tahy pro výhru od všech jeho tahů pro odhalení.
Kontroluje chycení v koncovém bodě detektiva, kontakt Fantoma v každém mezikroku
a blokování při začátku Fantomova tahu.

Čas nyní dodává volající serverový kód jako parametr kvůli deterministickým
testům. Budoucí HTTP vrstva ho vždy získá ze serverových hodin, nikoli z klienta.
Vypršení se kontroluje také při příjmu tahu; pozdní příkaz se neprovede.

Za běžného provozu má server volat expireTurn v okamžiku deadline. Při opožděném
zpracování nynější jádro přeskočí právě jeden tah a dalšímu hráči nastaví celý
limit od zpracování. Nejde o pauzu při odpojení klienta. Obnovení časovačů po
restartu serveru se implementuje společně s persistencí v etapě E.

## Ochrana tajných dat

Interní stav používá soukromá pole JavaScriptu. Klientský pohled se skládá
výslovným výběrem povolených polí; surový stav ani historii nelze odeslat
prostým rozbalením objektu.

Detektiv dostane aktuální Fantomovu polohu jen při veřejném odhalení nebo po
skončení hry. Poslední známé stanoviště má vlastní číslo Fantomova tahu.
Veřejná historie tajného tahu obsahuje druhy dopravy, ne počátek ani cíle.
Detektivovy legální cíle se nikdy nefiltrují podle Fantomovy skryté polohy.
Po skončení je kompletní odehraná trasa dostupná všem účastníkům.

Bezpečnostní test porovnává celé detektivovy pohledy dvou her s rozdílnými
skrytými polohami, ale stejnými veřejnými událostmi. Pohledy musí být totožné.

Samotná metoda view není autentizační rozhraní: budoucí server musí viewerId
odvodit z ověřené relace. Nesmí dovolit klientovi libovolně zadat ID Fantoma.

## Další implementační pořadí

1. Etapa D: herní obrazovka s figurkami, plánováním celé trasy a potvrzením,
   odpočtem, veřejnou historií a výsledkem. Rozhraní spotřebovává jen projekci view.
2. Etapa E: vytvoření místnosti, pozvánky, hosté, vlastní volba a zamknutí rolí,
   bezpečné náhodné relační tokeny, autoritativní HTTP rozhraní a synchronizace.
3. Etapa E: SQLite persistence, uložení mapového snapshotu a verze pravidel,
   obnovení partie po restartu, idempotence příkazů a kontrola verze stavu.
4. Etapa F: propojení hotového jádra se serverovým časovačem a transportem;
   integrační testy autentizace, souběhu požadavků a úniku tajných dat.
5. Etapy G–H: skutečné partie na telefonech, provozní nastavení, zálohy a hosting.

Pravidlová část etapy F byla připravena před UI, aby klient nerozhodoval o tajné poloze.

## Realizovaná místní HTTP vrstva

[Server](../src/server.ts) nyní implementuje čekárnu, pozvánky, zamykání rolí,
autentizované příkazy a synchronizaci. Výše uvedené kroky D a síťová část E/F
jsou v místním prototypu propojené. Databázová a produkční část zbývají.

- Náhodný 256bitový bearer token mapuje server na konkrétního účastníka a místnost.
  Klient jej drží v sessionStorage odděleně pro každou kartu. Token je přihlašovací
  tajemství; neposílá se v URL ani ostatním účastníkům.
- Identita pro view/place/move/leave vychází pouze z tokenu. Klientský čas ani
  playerId se k autorizaci nepoužívají. Příkazy musí nést aktuální revizi místnosti.
- Pouze zakladatel zahajuje hru. Zamčeného Fantoma může mít místnost jen jednoho.
- Server kontroluje čas každých 500 ms i při požadavcích. Polling klienta je 1,5 s.
- Statické soubory mají explicitní povolený seznam. Zdrojové kódy, runtime data
  ani surový herní stav nemají veřejnou URL. Klient používá textContent pro jména.
- Server naslouchá pouze na 127.0.0.1. Před vzdáleným provozem je nutné HTTPS,
  úprava povoleného originu, rate limiting, úklid relací a trvalé ukládání.
- Revize brání druhému provedení stejného příkazu, ale zatím nevrací uloženou
  původní odpověď podle idempotency key. Při ztrátě odpovědi klient načte stav.

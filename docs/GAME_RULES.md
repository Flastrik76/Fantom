# Herní pravidla – první verze

Tento dokument zachycuje dosavadní dohody a označená pracovní rozhodnutí. Stav implementace je vedený v [STATUS.md](../STATUS.md).

## Hráči a pořadí

- Partie má jednoho skutečného hráče v roli Fantoma a 1–4 detektivy.
- Hráči se na Fantomovi domluví a každý si v čekárně sám zvolí roli. Po potvrzení se volba uzamkne; Fantom může být pouze jeden.
- Pořadí tahů: Fantom, detektivové v pevném pořadí 1–4 (podle počtu přítomných), potom znovu Fantom.
- Detektivové spolupracují a sdílejí cíl.

## Začátek partie

- Po zahájení rozmístění si detektivové postupně zvolí libovolné stanoviště ve svém pořadí. Mohou zvolit stejné stanoviště.
- Fantom volí jako poslední, zná rozmístění detektivů a musí zvolit jiné, neobsazené stanoviště.
- Počáteční pozice jsou všem viditelné.
- Časový limit začne běžet až po výběru všech počátečních míst, při prvním tahu Fantoma.

## Pohyb

### Interpretace mapy první verze

- Mapa obsahuje 70 kruhových stanovišť se stabilními ID; chybně umístěné ID 40 je vyřazené a ostatní čísla se nemění.
- Pěší herní síť je odvozena ze silných tmavých cest, nikoli ze světlých dekorativních pěšinek. Spojení 8–1 neexistuje, pěší spoj 68–61 je doplněn podle výslovného zadání.
- Hrany jsou obousměrné. Na souvislé tmavé křižovatce bez stanoviště lze odbočit; na jeden krok se dojede k následujícímu stanovišti. Mezilehlé body geometrie trasy nejsou dalšími stanovišti ani kroky.
- Křížení s tramvají mimo kruh nevytváří přestup. Číslované stanoviště na mostě se nepřeskakuje.
- Výklad tmavých cest a nečíslovaných křižovatek je pracovní rozhodnutí pro první hratelnou verzi, nikoli dodatečné potvrzení uživatelem. Podrobnosti a vynechané nejasné odbočky jsou v [MAP_AUDIT.md](./MAP_AUDIT.md).

### Pravidla tahu

- Základní tah vede přesně po jednom spoji.
- Každý hráč, včetně Fantoma, smí za celou partii použít nejvýše dva dvojtahy (přesně dva spoje každý) a dva trojtahy (přesně tři spoje každý).
- Dvoj- a trojtahy se počítají jako jeden tah. Hráč může během nich kombinovat pěší, tramvajové a lodní spoje, vracet se a navštěvovat stejná stanoviště opakovaně.
- Fantom po každém tahu veřejně oznámí druh dopravy pro každý projetý úsek v pořadí; cílová stanoviště zůstávají skrytá.
- Fantom nesmí vstoupit na stanoviště obsazené detektivem ani přes něj projet; takový kontakt znamená, že ho detektivové chytili.
- Detektivové mohou sdílet stanoviště. Detektiv při vícetahu může projet Fantomovým stanovištěm; chytí ho pouze tehdy, pokud na něm svůj tah ukončí.
- Detektiv musí provést pohyb; může například použít dvojtah a vrátit se po stejném spoji na původní stanoviště.
- Server před potvrzením ověří celou zadanou trasu a přesný počet jejích úseků. Neplatný požadavek nespotřebuje vícetah ani nezmění polohu; čas běží dál.
- U platně zadané trasy Fantoma končí pohyb i partie při prvním kontaktu s detektivem. Zbytek plánované trasy se už neprovede.

## Odhalování Fantoma

- Veřejné odhalení nastává po každém čtvrtém Fantomově tahu, po dokončení celého tahu. Zveřejní se konečné stanoviště, včetně tahu provedeného dvojtahem nebo trojtahem.
- Přeskočený Fantomův tah se započítává do čtyřtahového intervalu odhalení.
- Soukromá poloha Fantoma se posílá pouze jeho klientu. Po skončení partie se odhalí celá jeho trasa.

## Vítězství

- Detektivové vyhrají, když detektiv ukončí tah na Fantomově stanovišti, když Fantom na tahu nemá žádný legální tah, nebo když Fantom opustí partii či se vzdá.
- Fantom vyhraje po 21 svých skutečně odehraných tazích, pokud nebyl chycen. Přeskočený tah se do těchto 21 tahů nepočítá. Dvojtah i trojtah jsou každý jeden odehraný tah.
- Pokud odejdou všichni detektivové, vyhrává Fantom. Pokud odejde Fantom, vyhrávají detektivové.

## Časové limity a odpojení

### Ovládání místního prototypu

- Zakladatel spustí rozmístění až po uzamčení všech rolí. Server nedovolí
  uzamknout druhého Fantoma ani pátého detektiva; odmítnutý hráč může roli změnit.
- Klikání na mapu pouze plánuje trasu. Tah se provede až potvrzením celé trasy;
  čas během plánování běží dál. Dopravu lze zvolit zvlášť před každým úsekem.
- Zavření či obnovení stránky není vzdání. Výslovný odchod má vlastní tlačítko
  a potvrzovací dialog. V místním prototypu restart serveru partie smaže.
- Po skončení může zakladatel zvolit „Hrát znovu“. Zachová se kód místnosti,
  hráči, role a časový režim; vynulují se pozice, historie, tahy a zásoby vícetahů.
  Nové kolo začíná znovu rozmístěním detektivů a poté Fantoma.

### Herní limity

- Při zakládání partie lze zvolit režim Rychlá (5 minut na tah) nebo Pohodová (15 minut na tah).
- Čas běží i při odpojení hráče nebo zavřeném prohlížeči.
- Po vypršení limitu se tah přeskočí, a to u detektiva i Fantoma. Přeskočený Fantomův tah nezapočítá postup k jeho vítězství po 21 tazích, ale posune počítadlo pro odhalení.
- Pokud odejde detektiv, ostatní pokračují.

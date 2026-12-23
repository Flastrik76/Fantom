# Fantom

Mobilní webová hra s tajným pohybem. Místní hratelný prototyp obsahuje čekárnu,
zamykání rolí, rozmístění, plánování tahů na mapě a autoritativní server.

## Spuštění hry

    npm.cmd start

Otevřete http://127.0.0.1:3000. Zadejte jméno a založte partii. Druhý hráč
otevře tutéž adresu v nové samostatné kartě (nikoli duplikací přihlášené karty)
nebo jiném prohlížeči a připojí se kódem. Každý zvolí a uzamkne roli;
zakladatel zahájí rozmístění. Vyberte stanoviště a potvrďte start. Při tahu
vyberte délku, dopravu pro každý úsek, postupně cíle na mapě a potvrďte celou trasu.
Modrá pole označují detektivy, fialové viditelného Fantoma, zelený obrys možné cíle.

Server poslouchá pouze na tomto počítači. Přístup z telefonů a veřejný hosting
zatím nejsou nastavené. Partie jsou pouze v paměti: restart serveru je smaže.
Obnovení stejné karty zachová přihlášení, zavření karty může přístup ztratit.
Nejde zatím o produkční provoz s obnovou účtů a trvalou databází.

## Mapa

Otevřete [interaktivní přehled](./assets/map-review.html) v prohlížeči.
Lze zapínat dopravu a kliknutím na stanoviště zobrazit sousedy.

## Vývoj a ověření

Požadavky: Node.js 24 nebo novější a npm.
Ve Windows PowerShellu používejte npm.cmd; není nutné měnit ExecutionPolicy.

    npm.cmd ci
    npm.cmd run build
    npm.cmd test
    npm.cmd run demo

Ukázka provede Fantomův dvojtah na skutečné mapě a vypíše rozdíl mezi jeho
soukromým a detektivovým pohledem. Testy se před spuštěním automaticky sestaví.
Ve VS Code jsou stejné příkazy dostupné jako úlohy Fantom: build/test/demo.

    npm.cmd run map:render
    npm.cmd run map:check

První příkaz obnoví číslování a přehledy z JSON mapy, druhý mapu zkontroluje.

## Dokumentace

- [Stav a další krok](./STATUS.md)
- [Pravidla](./docs/GAME_RULES.md)
- [Technický základ a implementační plán](./docs/ARCHITECTURE.md)
- [Obrazová kontrola mapy](./docs/MAP_AUDIT.md)

Lokální Git je založený. Nic se automaticky nepublikuje na GitHub ani hosting.

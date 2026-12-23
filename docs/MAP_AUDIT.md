# Výsledek obrazové kontroly mapy

## První síť pro herní testování

Kontrola proběhla 14. 11. 2026 nad zvětšenými číslovanými výřezy severozápadu,
severovýchodu, jihozápadu, jihovýchodu, středu a mostů. Nejde jen o kontrolu JSON.

- 70 skutečných kruhových stanovišť; stabilní ID 1–71 bez vyřazeného ID 40.
- 88 pěších spojů: 87 odvozených z kresby, jeden určený uživatelem (68–61).
- Zachováno všech 15 tramvajových a 7 lodních úseků určených uživatelem.
- Z předchozího pěšího návrhu odstraněno 20 spojů a přidáno 28.
- Zdrojová ilustrace zůstává beze změny. Souřadnice ostatních stanovišť se neměnily.
- Stav „playtest-ready“ znamená uzavřený první návrh pro hraní a ladění,
  nikoli tvrzení, že uživatel jednotlivě schválil všechny odvozené hrany.

## Jak jsou cesty interpretovány

Herní pěší cesty jsou silné tmavé komunikace. Světlé dekorativní pěšinky v parku
a na hradním svahu nejsou dalšími herními hranami. To odpovídá výslovnému
zadání, že spojení 8–1 neexistuje.

Cesta končí u dalšího číslovaného kruhu. Na souvislé tmavé křižovatce bez kruhu
lze odbočit; tato interpretace je použita u trojic 2/4/9, 16/18/24 a 10/20/25.
Křížení nebo dotyk pěší cesty s tramvají samo nevytváří přestup ani nové stanoviště.
Přechod přes číslovaný most se rozděluje v jeho stanovišti; například 35–44–37,
nikoli přímý pěší spoj 35–37.

Jde o explicitní pracovní interpretaci ilustrace pro první verzi, nikoli o
nové uživatelem odsouhlasené pravidlo. Případné pozdější úpravy se dělají v datech.

## Opravené chyby

| Odstraněné pěší spoje | Důvod |
| --- | --- |
| 33–40, 38–40, 40–45 | ID 40 leželo na nábřeží mimo kruh. Stanoviště zde neexistuje. |
| 36–47, 27–34 | Zkratka do řeky / přes řeku bez nakreslené pěší komunikace. |
| 8–11, 7–11, 11–16, 15–23 | Dekorativní pěšinky, ne souvislé silné herní cesty. |
| 14–15 | Tmavá cesta vede přes 6; přímý spoj zde není. |
| 29–33 | Pouze uživatelem určený tramvajový úsek. |
| 32–33 | Domy mezi stanicemi; cesta vede přes další stanoviště. |
| 18–19 | Východní tmavá odbočka od 18 končí u domů a nedosahuje 19. |
| 35–36 | Nábřežní zkratka bez souvislé tmavé komunikace. |
| 35–37 | Obě větve vedou na most do 44, nikoli přímo mezi sebou. |
| 59–60, 64–67, 67–68 | Přímé spojnice vedly přes domy nebo přístav, ne po nakreslené cestě. |
| 57–69 | Západní odbočka od 69 končí u tramvajové trati, ne ve stanovišti 57. |
| 30–31 | Cesta vede přes 24; přímý spoj by toto stanoviště přeskočil. |

Přidané pěší spoje:

4–9, 2–13, 5–14, 6–15, 9–19, 10–25, 11–22, 16–24, 18–24,
22–31, 26–45, 29–38, 30–36, 31–39, 32–37, 33–45, 35–44, 37–44,
43–47, 44–51, 48–52, 49–51, 49–53, 52–61, 59–67, 60–64, 62–64, 62–69.

## Nejednoznačné kreslené odbočky – rozhodnutí pro první verzi

Tyto konce cest nejsou zařazeny jako další hrany. Nevyžadují hromadnou kontrolu
uživatelem a neblokují implementaci:

- Odbočka od 4 jihozápadně končí u tramvaje mezi 16 a 12.
- Odbočka od 13 na jih končí u střech; nepropojuji ji uměle s 19.
- Odbočka od 54 na východ končí u tramvaje mezi 50 a 63.
- Odbočka od 69 na severozápad končí u tramvaje mezi 57 a 63.

Stanoviště 34, 41 a 42 jsou pouze na lodní trase, 57 pouze na tramvajové.
Nedoplňují se k nim umělé pěší cesty jen kvůli požadavku na pěší dostupnost.
Celá mapa je souvislá při započtení všech typů dopravy.

## Výstupy a opakovatelná kontrola

- [Interaktivní mapa](../assets/map-review.html): zapínání vrstev, zvětšení,
  zvýraznění sousedů po kliknutí na stanoviště; funguje lokálně bez serveru.
- [Přehled SVG](../assets/map-routes-audit.svg): pěší geometrie sleduje tmavé cesty
  přibližnými lomenými čarami. Tramvaje a lodě zůstávají schematické.
- [Čísla bez tras](../assets/map-numbered.svg): opravené číslování bez 40,
  čitelné popisky na mostech.
- [Datová mapa](../data/maps/river-city-v1.json): obousměrné hrany, původ ověření
  a mezilehlé body „via“. Ty neznamenají další herní kroky.

Obnovení výstupů:

    node scripts/render-map-audit.mjs

Kontrola dat a regresí:

    node scripts/validate-map.mjs

Kontrola zahrnuje zachování zadaných tramvajových a lodních linek, zákaz 8–1,
přítomnost 68–61, shodu SVG/JSON, souvislost a nepřeskočení jiného stanoviště
geometrií jedné pěší hrany.

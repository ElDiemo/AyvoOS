# Návrh metodiky: odhad nahrazených jednorázových obalů (ESG, k review)

**Stav:** návrh, nic se nepočítá ani nezobrazuje. Žádná migrace, žádný provizorní koeficient, žádný PROD.

**Navazuje na:**

- měřenou metriku „Dodání v opakovaně použitých lahvích“ (ESG read model, #241);
- návrh CO₂e modelu v0.1 (funkční jednotka, srovnání se skutečným původním systémem hotelu, pokrytí).

Tento návrh je jeho první, bezemisní krok: **kolik jednorázových obalů hotel díky AYVO nepoužil**. Hmotnost, plasty a CO₂e přijdou až ze schválené metodiky a doložených vstupů.

## 1. Co se srovnává

- **Funkce:** stejný produkt pro hosta (např. tekuté mýdlo na ruce), stejný objem v litrech. Srovnává se litr proti litru, ne lahev proti obalu.
- **AYVO strana:** jen doložený objem z ESG read modelu (FILL ledger dodaných výskytů v okně oprávnění, po produktu). Do odhadu vstupuje jen objem, který má doložené plnění.
- **Referenční strana:** **skutečný původní obal hotelu** pro tentýž produkt, nikdy „průměrný hotel“.

## 2. Referenční profil hotelu (co musí hotel doložit)

Jeden profil na hotel × produkt AYVO. Profil obsahuje:

1. **Typ a objem původního balení** v ml, např. jednorázová lahvička 30 ml nebo dávkovač 300 ml s jednorázovou náplní. Doložené fotografií, specifikací nebo fakturou.
2. **Srovnatelnost:** jde o stejnou funkci (stejný typ produktu). Jiná receptura nebo jiná funkce znamená `NOT_COMPARABLE`.
3. **Platnost:** od–do. Profil se nemění zpětně; změna je nová verze.
4. **Potvrzení hotelu, že AYVO tento obal nahrazuje** (kdo a kdy potvrdil), tedy že se původní obal souběžně nepoužívá.
5. **Kdo profil zadal a ověřil v AYVO.** Append-only verze, stejně jako ostatní historie.

Bez platného a potvrzeného profilu je výsledek pro daný hotel × produkt × období `UNAVAILABLE`, nikdy 0.

## 3. Výpočet (až po schválení)

- **Nahrazené jednotky** = doložené litry AYVO daného produktu v období ÷ objem původního balení (l). Zaokrouhluje se dolů na celé kusy a uvádí jako odhad („přibližně“).
- Počítá se jen objem doručený **v době platnosti profilu** a v okně oprávnění plátce. Doručení před profilem nebo mimo okno se nepočítá a vykazuje se jako nepokryté.
- **Pokrytí se uvádí vždy samostatně:**
  - litry s profilem / doložené litry celkem;
  - doložené litry / dodané lahve (už dnes).
- **Opakované použití se nezapočítává dvakrát.** Odhad stojí na litrech, ne na počtu oběhů. Metrika „Dodání v opakovaně použitých lahvích“ zůstává samostatný měřený údaj.

## 4. Co se v tomto kroku neuvádí

- **Hmotnost, plasty, CO₂e.** Navazují na CO₂e model v0.1: faktory, hranice, konec života a nejistota, se schválenou verzí a doloženými skutečnými vstupy. Do té doby `UNAVAILABLE`.
- **Spotřeba hostů.** Měří se dodávky, ne spotřeba.
- **Trendy, srovnání s jinými hotely a export.**

## 5. Rozhodnutí pro majitele

1. Kdo v AYVO profil hotelu ověřuje a jakým oprávněním (návrh: ADMIN, nové oprávnění až s modelem).
2. Forma potvrzení hotelem: podpis v rámci smlouvy, nebo samostatné potvrzení v portálu.
3. Jedno původní balení na hotel × produkt, nebo více (např. pokoje vs. wellness)? Návrh: jedno.
4. Pořadí: schválení tohoto modelu dat, potom implementace (nová tabulka profilů s review), potom zobrazení v záložce ESG.

## 6. Testy budoucí implementace (návrh)

- Bez profilu: `UNAVAILABLE`, nikdy 0.
- Profil začne uprostřed období: počítá se jen objem doručený od jeho začátku; zbytek je nepokrytý.
- Jiná funkce nebo receptura: `NOT_COMPARABLE`.
- Změna plátce nebo fence: stejné okno jako ostatní ESG údaje, nic z historie předchozího plátce.
- Objem bez dokladu plnění se nikdy neodhaduje.

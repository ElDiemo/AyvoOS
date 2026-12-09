# Texts of the two homepage sections of 2026-12-09 (owner; final direction
# AYVO-2-MARKETING-SECTIONS-EDITORIAL-FINAL-20261209.png), in the 13 languages of the site:
# - "Collections": a typographic overview in three columns — Essential (liquid soap, Hair & Body
#   Wash), Premium (liquid soap, shower gel, shampoo, conditioner), Signature (Premium plus body
#   lotion, subject to availability). "Hair & Body Wash" is the catalogue name in every language.
#   No prices, labels, certificates or pictures.
# - "European deliveries": the AYVO headquarters in the Czech Republic, the enquiry link of the
#   existing contact, a compact map. The number of countries, their highlight and their list come
#   only from delivery_countries.json; until the owner confirms it the section names only the
#   headquarters (no number, no empty list, never a placeholder).
# `deliver_*`: the heading once the list is confirmed; "{n}" starts the gold part.

T = {}

T["en"] = dict(
    col_k="Collections", col_h="One system. Three collections.",
    soap="Liquid soap", gel="Shower gel", shampoo="Shampoo", cond="Conditioner", lotion="Body lotion",
    avail="subject to availability",
    del_k="European deliveries", hq_sentence="AYVO headquarters are in the Czech Republic.",
    deliver_one="We deliver to {n} country.", deliver_many="We deliver to {n} countries.", deliver_few="We deliver to {n} countries.",
    cta="Enquire about deliveries", subj="AYVO – European deliveries",
    hq_label="AYVO headquarters", cz="Czech Republic", countries_label="Countries we deliver to",
    map_alt="Map of Europe with the AYVO headquarters in the Czech Republic",
)
T["cs"] = dict(
    col_k="Kolekce", col_h="Jeden systém. Tři kolekce.",
    soap="Tekuté mýdlo", gel="Sprchový gel", shampoo="Šampon", cond="Kondicionér", lotion="Tělové mléko",
    avail="podle dostupnosti",
    del_k="Evropské dodávky", hq_sentence="Centrála AYVO je v České republice.",
    deliver_one="Dodáváme do {n} země.", deliver_many="Dodáváme do {n} zemí.", deliver_few="Dodáváme do {n} zemí.",
    cta="Poptat dodávky", subj="AYVO – Evropské dodávky",
    hq_label="Centrála AYVO", cz="Česká republika", countries_label="Země, kam dodáváme",
    map_alt="Mapa Evropy s centrálou AYVO v České republice",
)
T["de"] = dict(
    col_k="Kollektionen", col_h="Ein System. Drei Kollektionen.",
    soap="Flüssigseife", gel="Duschgel", shampoo="Shampoo", cond="Spülung", lotion="Körperlotion",
    avail="je nach Verfügbarkeit",
    del_k="Lieferungen in Europa", hq_sentence="Die AYVO-Zentrale ist in Tschechien.",
    deliver_one="Wir liefern in {n} Land.", deliver_many="Wir liefern in {n} Länder.", deliver_few="Wir liefern in {n} Länder.",
    cta="Lieferungen anfragen", subj="AYVO – Lieferungen in Europa",
    hq_label="AYVO-Zentrale", cz="Tschechien", countries_label="Länder, in die wir liefern",
    map_alt="Europakarte mit der AYVO-Zentrale in Tschechien",
)
T["fr"] = dict(
    col_k="Collections", col_h="Un système. Trois collections.",
    soap="Savon liquide", gel="Gel douche", shampoo="Shampooing", cond="Après-shampooing", lotion="Lait corporel",
    avail="selon disponibilité",
    del_k="Livraisons en Europe", hq_sentence="Le siège d’AYVO est en République tchèque.",
    deliver_one="Nous livrons dans {n} pays.", deliver_many="Nous livrons dans {n} pays.", deliver_few="Nous livrons dans {n} pays.",
    cta="Demander des livraisons", subj="AYVO – Livraisons en Europe",
    hq_label="Siège d’AYVO", cz="République tchèque", countries_label="Pays où nous livrons",
    map_alt="Carte de l’Europe avec le siège d’AYVO en République tchèque",
)
T["es"] = dict(
    col_k="Colecciones", col_h="Un sistema. Tres colecciones.",
    soap="Jabón líquido", gel="Gel de ducha", shampoo="Champú", cond="Acondicionador", lotion="Loción corporal",
    avail="según disponibilidad",
    del_k="Entregas en Europa", hq_sentence="La sede de AYVO está en la República Checa.",
    deliver_one="Entregamos en {n} país.", deliver_many="Entregamos en {n} países.", deliver_few="Entregamos en {n} países.",
    cta="Consultar entregas", subj="AYVO – Entregas en Europa",
    hq_label="Sede de AYVO", cz="República Checa", countries_label="Países a los que entregamos",
    map_alt="Mapa de Europa con la sede de AYVO en la República Checa",
)
T["it"] = dict(
    col_k="Collezioni", col_h="Un sistema. Tre collezioni.",
    soap="Sapone liquido", gel="Gel doccia", shampoo="Shampoo", cond="Balsamo", lotion="Lozione corpo",
    avail="secondo disponibilità",
    del_k="Consegne in Europa", hq_sentence="La sede di AYVO è in Repubblica Ceca.",
    deliver_one="Consegniamo in {n} paese.", deliver_many="Consegniamo in {n} paesi.", deliver_few="Consegniamo in {n} paesi.",
    cta="Richiedere consegne", subj="AYVO – Consegne in Europa",
    hq_label="Sede di AYVO", cz="Repubblica Ceca", countries_label="Paesi in cui consegniamo",
    map_alt="Mappa dell’Europa con la sede di AYVO in Repubblica Ceca",
)
T["pl"] = dict(
    col_k="Kolekcje", col_h="Jeden system. Trzy kolekcje.",
    soap="Mydło w płynie", gel="Żel pod prysznic", shampoo="Szampon", cond="Odżywka", lotion="Balsam do ciała",
    avail="zależnie od dostępności",
    del_k="Dostawy w Europie", hq_sentence="Centrala AYVO znajduje się w Czechach.",
    deliver_one="Dostarczamy do {n} kraju.", deliver_many="Dostarczamy do {n} krajów.", deliver_few="Dostarczamy do {n} krajów.",
    cta="Zapytaj o dostawy", subj="AYVO – Dostawy w Europie",
    hq_label="Centrala AYVO", cz="Czechy", countries_label="Kraje, do których dostarczamy",
    map_alt="Mapa Europy z centralą AYVO w Czechach",
)
T["nl"] = dict(
    col_k="Collecties", col_h="Eén systeem. Drie collecties.",
    soap="Vloeibare zeep", gel="Douchegel", shampoo="Shampoo", cond="Conditioner", lotion="Bodylotion",
    avail="afhankelijk van beschikbaarheid",
    del_k="Leveringen in Europa", hq_sentence="Het hoofdkantoor van AYVO staat in Tsjechië.",
    deliver_one="Wij leveren in {n} land.", deliver_many="Wij leveren in {n} landen.", deliver_few="Wij leveren in {n} landen.",
    cta="Leveringen aanvragen", subj="AYVO – Leveringen in Europa",
    hq_label="Hoofdkantoor AYVO", cz="Tsjechië", countries_label="Landen waar wij leveren",
    map_alt="Kaart van Europa met het hoofdkantoor van AYVO in Tsjechië",
)
T["sv"] = dict(
    col_k="Kollektioner", col_h="Ett system. Tre kollektioner.",
    soap="Flytande tvål", gel="Duschgel", shampoo="Schampo", cond="Balsam", lotion="Kroppslotion",
    avail="beroende på tillgänglighet",
    del_k="Leveranser i Europa", hq_sentence="AYVO:s huvudkontor ligger i Tjeckien.",
    deliver_one="Vi levererar till {n} land.", deliver_many="Vi levererar till {n} länder.", deliver_few="Vi levererar till {n} länder.",
    cta="Fråga om leveranser", subj="AYVO – Leveranser i Europa",
    hq_label="AYVO:s huvudkontor", cz="Tjeckien", countries_label="Länder vi levererar till",
    map_alt="Karta över Europa med AYVO:s huvudkontor i Tjeckien",
)
T["da"] = dict(
    col_k="Kollektioner", col_h="Ét system. Tre kollektioner.",
    soap="Flydende sæbe", gel="Shower gel", shampoo="Shampoo", cond="Balsam", lotion="Bodylotion",
    avail="afhængigt af tilgængelighed",
    del_k="Leveringer i Europa", hq_sentence="AYVO’s hovedkontor ligger i Tjekkiet.",
    deliver_one="Vi leverer til {n} land.", deliver_many="Vi leverer til {n} lande.", deliver_few="Vi leverer til {n} lande.",
    cta="Forespørg om leveringer", subj="AYVO – Leveringer i Europa",
    hq_label="AYVO’s hovedkontor", cz="Tjekkiet", countries_label="Lande, vi leverer til",
    map_alt="Kort over Europa med AYVO’s hovedkontor i Tjekkiet",
)
T["nb"] = dict(
    col_k="Kolleksjoner", col_h="Ett system. Tre kolleksjoner.",
    soap="Flytende såpe", gel="Dusjsåpe", shampoo="Sjampo", cond="Balsam", lotion="Bodylotion",
    avail="avhengig av tilgjengelighet",
    del_k="Leveranser i Europa", hq_sentence="AYVOs hovedkontor ligger i Tsjekkia.",
    deliver_one="Vi leverer til {n} land.", deliver_many="Vi leverer til {n} land.", deliver_few="Vi leverer til {n} land.",
    cta="Spør om leveranser", subj="AYVO – Leveranser i Europa",
    hq_label="AYVOs hovedkontor", cz="Tsjekkia", countries_label="Land vi leverer til",
    map_alt="Kart over Europa med AYVOs hovedkontor i Tsjekkia",
)
T["pt"] = dict(
    col_k="Coleções", col_h="Um sistema. Três coleções.",
    soap="Sabonete líquido", gel="Gel de banho", shampoo="Champô", cond="Amaciador", lotion="Loção corporal",
    avail="conforme disponibilidade",
    del_k="Entregas na Europa", hq_sentence="A sede da AYVO fica na República Checa.",
    deliver_one="Entregamos em {n} país.", deliver_many="Entregamos em {n} países.", deliver_few="Entregamos em {n} países.",
    cta="Pedir entregas", subj="AYVO – Entregas na Europa",
    hq_label="Sede da AYVO", cz="República Checa", countries_label="Países para onde entregamos",
    map_alt="Mapa da Europa com a sede da AYVO na República Checa",
)
T["fi"] = dict(
    col_k="Kokoelmat", col_h="Yksi järjestelmä. Kolme kokoelmaa.",
    soap="Nestesaippua", gel="Suihkugeeli", shampoo="Shampoo", cond="Hoitoaine", lotion="Vartalovoide",
    avail="saatavuuden mukaan",
    del_k="Toimitukset Euroopassa", hq_sentence="AYVOn pääkonttori on Tšekissä.",
    deliver_one="Toimitamme {n} maahan.", deliver_many="Toimitamme {n} maahan.", deliver_few="Toimitamme {n} maahan.",
    cta="Kysy toimituksista", subj="AYVO – Toimitukset Euroopassa",
    hq_label="AYVOn pääkonttori", cz="Tšekki", countries_label="Maat, joihin toimitamme",
    map_alt="Euroopan kartta, jossa AYVOn pääkonttori Tšekissä",
)

KEYS = set(T["en"])
for lang, d in T.items():
    assert set(d) == KEYS, (lang, KEYS ^ set(d))
    for k in ("deliver_one", "deliver_many", "deliver_few"):
        assert "{n}" in d[k], (lang, k)

# Texts of the two homepage sections of 2026-12-09 (owner; final direction
# AYVO-2-SECTIONS-HOTEL-REVIEW-20261209.png), in the 13 languages of the site:
# - "Collections" (final hotel proposal AYVO-2-SECTIONS-HOTEL-REVIEW-20261209.png): one illustrative
#   hotel photo (towels — no product shown or claimed) beside the collections in rows — Essential
#   (liquid soap, Hair & Body Wash), Premium (liquid soap, shower gel, shampoo, conditioner),
#   Signature (Premium plus body lotion, subject to availability). "Hair & Body Wash" is the
#   catalogue name in every language. No prices, labels, certificates or product pictures.
# - "European deliveries": the AYVO headquarters in the Czech Republic, the enquiry link of the
#   existing contact, a compact map. The number of countries, their highlight and their list come
#   only from delivery_countries.json; until the owner confirms it the section names only the
#   headquarters (no number, no empty list, never a placeholder).
# `deliver_*`: the heading once the list is confirmed; "{n}" starts the gold part.

T = {}

T["en"] = dict(
    col_k="Hotel amenities", col_h="Collections for your hotel",
    col_lead="Three hotel amenity offers with the same circular service.", photo_alt="Illustrative photo: folded towels in a hotel bathroom",
    soap="Liquid soap", gel="Shower gel", shampoo="Shampoo", cond="Conditioner", lotion="Body lotion",
    avail="on request",
    del_k="European deliveries", hq_sentence="AYVO headquarters are in the Czech Republic.", route="Delivery to each location is verified individually – route, frequency and returns.",
    deliver_one="We deliver to {n} country.", deliver_many="We deliver to {n} countries.", deliver_few="We deliver to {n} countries.",
    cta="Enquire about deliveries", subj="AYVO – European deliveries",
    hq_label="AYVO headquarters", cz="Czech Republic", countries_label="Countries we deliver to",
    map_alt="Map of Europe with the AYVO headquarters in the Czech Republic",
)
T["cs"] = dict(
    col_k="Hotelová kosmetika", col_h="Kolekce pro váš hotel",
    col_lead="Tři nabídky hotelové kosmetiky se stejným cirkulárním servisem.", photo_alt="Ilustrační fotografie: složené ručníky v hotelové koupelně",
    soap="Tekuté mýdlo", gel="Sprchový gel", shampoo="Šampon", cond="Kondicionér", lotion="Tělové mléko",
    avail="na dotaz",
    del_k="Evropské dodávky", hq_sentence="Centrála AYVO je v České republice.", route="Dodávky do každé lokality ověřujeme individuálně – trasu, četnost i svoz vratek.",
    deliver_one="Dodáváme do {n} země.", deliver_many="Dodáváme do {n} zemí.", deliver_few="Dodáváme do {n} zemí.",
    cta="Poptat dodávky", subj="AYVO – Evropské dodávky",
    hq_label="Centrála AYVO", cz="Česká republika", countries_label="Země, kam dodáváme",
    map_alt="Mapa Evropy s centrálou AYVO v České republice",
)
T["de"] = dict(
    col_k="Hotelkosmetik", col_h="Kollektionen für Ihr Hotel",
    col_lead="Drei Angebote für Hotelkosmetik mit demselben zirkulären Service.", photo_alt="Illustratives Foto: gefaltete Handtücher in einem Hotelbad",
    soap="Flüssigseife", gel="Duschgel", shampoo="Shampoo", cond="Spülung", lotion="Körperlotion",
    avail="auf Anfrage",
    del_k="Lieferungen in Europa", hq_sentence="Die AYVO-Zentrale ist in Tschechien.", route="Die Belieferung jedes Standorts prüfen wir individuell – Route, Rhythmus und Rücknahme.",
    deliver_one="Wir liefern in {n} Land.", deliver_many="Wir liefern in {n} Länder.", deliver_few="Wir liefern in {n} Länder.",
    cta="Lieferungen anfragen", subj="AYVO – Lieferungen in Europa",
    hq_label="AYVO-Zentrale", cz="Tschechien", countries_label="Länder, in die wir liefern",
    map_alt="Europakarte mit der AYVO-Zentrale in Tschechien",
)
T["fr"] = dict(
    col_k="Produits d’accueil", col_h="Des collections pour votre hôtel",
    col_lead="Trois offres de produits d’accueil avec le même service circulaire.", photo_alt="Photo d’illustration : serviettes pliées dans une salle de bain d’hôtel",
    soap="Savon liquide", gel="Gel douche", shampoo="Shampooing", cond="Après-shampooing", lotion="Lait corporel",
    avail="sur demande",
    del_k="Livraisons en Europe", hq_sentence="Le siège d’AYVO est en République tchèque.", route="La livraison de chaque site est vérifiée individuellement – itinéraire, fréquence et retours.",
    deliver_one="Nous livrons dans {n} pays.", deliver_many="Nous livrons dans {n} pays.", deliver_few="Nous livrons dans {n} pays.",
    cta="Demander des livraisons", subj="AYVO – Livraisons en Europe",
    hq_label="Siège d’AYVO", cz="République tchèque", countries_label="Pays où nous livrons",
    map_alt="Carte de l’Europe avec le siège d’AYVO en République tchèque",
)
T["es"] = dict(
    col_k="Amenities de hotel", col_h="Colecciones para su hotel",
    col_lead="Tres ofertas de amenities con el mismo servicio circular.", photo_alt="Foto ilustrativa: toallas dobladas en un baño de hotel",
    soap="Jabón líquido", gel="Gel de ducha", shampoo="Champú", cond="Acondicionador", lotion="Loción corporal",
    avail="bajo pedido",
    del_k="Entregas en Europa", hq_sentence="La sede de AYVO está en la República Checa.", route="La entrega a cada ubicación se verifica individualmente: ruta, frecuencia y devoluciones.",
    deliver_one="Entregamos en {n} país.", deliver_many="Entregamos en {n} países.", deliver_few="Entregamos en {n} países.",
    cta="Consultar entregas", subj="AYVO – Entregas en Europa",
    hq_label="Sede de AYVO", cz="República Checa", countries_label="Países a los que entregamos",
    map_alt="Mapa de Europa con la sede de AYVO en la República Checa",
)
T["it"] = dict(
    col_k="Cortesie per hotel", col_h="Collezioni per il vostro hotel",
    col_lead="Tre offerte di cortesie per hotel con lo stesso servizio circolare.", photo_alt="Foto illustrativa: asciugamani piegati in un bagno d’hotel",
    soap="Sapone liquido", gel="Gel doccia", shampoo="Shampoo", cond="Balsamo", lotion="Lozione corpo",
    avail="su richiesta",
    del_k="Consegne in Europa", hq_sentence="La sede di AYVO è in Repubblica Ceca.", route="La consegna a ogni sede viene verificata individualmente: percorso, frequenza e resi.",
    deliver_one="Consegniamo in {n} paese.", deliver_many="Consegniamo in {n} paesi.", deliver_few="Consegniamo in {n} paesi.",
    cta="Richiedere consegne", subj="AYVO – Consegne in Europa",
    hq_label="Sede di AYVO", cz="Repubblica Ceca", countries_label="Paesi in cui consegniamo",
    map_alt="Mappa dell’Europa con la sede di AYVO in Repubblica Ceca",
)
T["pl"] = dict(
    col_k="Kosmetyki hotelowe", col_h="Kolekcje dla Twojego hotelu",
    col_lead="Trzy oferty kosmetyków hotelowych z tą samą usługą obiegu zamkniętego.", photo_alt="Zdjęcie poglądowe: złożone ręczniki w hotelowej łazience",
    soap="Mydło w płynie", gel="Żel pod prysznic", shampoo="Szampon", cond="Odżywka", lotion="Balsam do ciała",
    avail="na zapytanie",
    del_k="Dostawy w Europie", hq_sentence="Centrala AYVO znajduje się w Czechach.", route="Dostawy do każdej lokalizacji weryfikujemy indywidualnie – trasę, częstotliwość i odbiór zwrotów.",
    deliver_one="Dostarczamy do {n} kraju.", deliver_many="Dostarczamy do {n} krajów.", deliver_few="Dostarczamy do {n} krajów.",
    cta="Zapytaj o dostawy", subj="AYVO – Dostawy w Europie",
    hq_label="Centrala AYVO", cz="Czechy", countries_label="Kraje, do których dostarczamy",
    map_alt="Mapa Europy z centralą AYVO w Czechach",
)
T["nl"] = dict(
    col_k="Hotelamenities", col_h="Collecties voor uw hotel",
    col_lead="Drie aanbiedingen voor hotelamenities met dezelfde circulaire service.", photo_alt="Illustratieve foto: opgevouwen handdoeken in een hotelbadkamer",
    soap="Vloeibare zeep", gel="Douchegel", shampoo="Shampoo", cond="Conditioner", lotion="Bodylotion",
    avail="op aanvraag",
    del_k="Leveringen in Europa", hq_sentence="Het hoofdkantoor van AYVO staat in Tsjechië.", route="Levering op elke locatie controleren we individueel – route, frequentie en retouren.",
    deliver_one="Wij leveren in {n} land.", deliver_many="Wij leveren in {n} landen.", deliver_few="Wij leveren in {n} landen.",
    cta="Leveringen aanvragen", subj="AYVO – Leveringen in Europa",
    hq_label="Hoofdkantoor AYVO", cz="Tsjechië", countries_label="Landen waar wij leveren",
    map_alt="Kaart van Europa met het hoofdkantoor van AYVO in Tsjechië",
)
T["sv"] = dict(
    col_k="Hotellamenities", col_h="Kollektioner för ert hotell",
    col_lead="Tre erbjudanden för hotellamenities med samma cirkulära tjänst.", photo_alt="Illustrativt foto: vikta handdukar i ett hotellbadrum",
    soap="Flytande tvål", gel="Duschgel", shampoo="Schampo", cond="Balsam", lotion="Kroppslotion",
    avail="på begäran",
    del_k="Leveranser i Europa", hq_sentence="AYVO:s huvudkontor ligger i Tjeckien.", route="Leveranser till varje plats verifieras individuellt – rutt, frekvens och returer.",
    deliver_one="Vi levererar till {n} land.", deliver_many="Vi levererar till {n} länder.", deliver_few="Vi levererar till {n} länder.",
    cta="Fråga om leveranser", subj="AYVO – Leveranser i Europa",
    hq_label="AYVO:s huvudkontor", cz="Tjeckien", countries_label="Länder vi levererar till",
    map_alt="Karta över Europa med AYVO:s huvudkontor i Tjeckien",
)
T["da"] = dict(
    col_k="Hotelamenities", col_h="Kollektioner til jeres hotel",
    col_lead="Tre tilbud på hotelamenities med den samme cirkulære service.", photo_alt="Illustrativt foto: foldede håndklæder i et hotelbadeværelse",
    soap="Flydende sæbe", gel="Shower gel", shampoo="Shampoo", cond="Balsam", lotion="Bodylotion",
    avail="på forespørgsel",
    del_k="Leveringer i Europa", hq_sentence="AYVO’s hovedkontor ligger i Tjekkiet.", route="Levering til hver lokation verificeres individuelt – rute, hyppighed og returnering.",
    deliver_one="Vi leverer til {n} land.", deliver_many="Vi leverer til {n} lande.", deliver_few="Vi leverer til {n} lande.",
    cta="Forespørg om leveringer", subj="AYVO – Leveringer i Europa",
    hq_label="AYVO’s hovedkontor", cz="Tjekkiet", countries_label="Lande, vi leverer til",
    map_alt="Kort over Europa med AYVO’s hovedkontor i Tjekkiet",
)
T["nb"] = dict(
    col_k="Hotellamenities", col_h="Kolleksjoner for hotellet deres",
    col_lead="Tre tilbud på hotellamenities med den samme sirkulære tjenesten.", photo_alt="Illustrasjonsfoto: brettede håndklær på et hotellbad",
    soap="Flytende såpe", gel="Dusjsåpe", shampoo="Sjampo", cond="Balsam", lotion="Bodylotion",
    avail="på forespørsel",
    del_k="Leveranser i Europa", hq_sentence="AYVOs hovedkontor ligger i Tsjekkia.", route="Leveranser til hvert sted verifiseres individuelt – rute, hyppighet og returer.",
    deliver_one="Vi leverer til {n} land.", deliver_many="Vi leverer til {n} land.", deliver_few="Vi leverer til {n} land.",
    cta="Spør om leveranser", subj="AYVO – Leveranser i Europa",
    hq_label="AYVOs hovedkontor", cz="Tsjekkia", countries_label="Land vi leverer til",
    map_alt="Kart over Europa med AYVOs hovedkontor i Tsjekkia",
)
T["pt"] = dict(
    col_k="Amenities de hotel", col_h="Coleções para o seu hotel",
    col_lead="Três ofertas de amenities com o mesmo serviço circular.", photo_alt="Fotografia ilustrativa: toalhas dobradas numa casa de banho de hotel",
    soap="Sabonete líquido", gel="Gel de banho", shampoo="Champô", cond="Amaciador", lotion="Loção corporal",
    avail="mediante pedido",
    del_k="Entregas na Europa", hq_sentence="A sede da AYVO fica na República Checa.", route="A entrega em cada local é verificada individualmente – rota, frequência e devoluções.",
    deliver_one="Entregamos em {n} país.", deliver_many="Entregamos em {n} países.", deliver_few="Entregamos em {n} países.",
    cta="Pedir entregas", subj="AYVO – Entregas na Europa",
    hq_label="Sede da AYVO", cz="República Checa", countries_label="Países para onde entregamos",
    map_alt="Mapa da Europa com a sede da AYVO na República Checa",
)
T["fi"] = dict(
    col_k="Hotellikosmetiikka", col_h="Kokoelmat hotellillenne",
    col_lead="Kolme hotellikosmetiikan tarjousta samalla kiertotalouspalvelulla.", photo_alt="Havainnekuva: taiteltuja pyyhkeitä hotellin kylpyhuoneessa",
    soap="Nestesaippua", gel="Suihkugeeli", shampoo="Shampoo", cond="Hoitoaine", lotion="Vartalovoide",
    avail="pyynnöstä",
    del_k="Toimitukset Euroopassa", hq_sentence="AYVOn pääkonttori on Tšekissä.", route="Toimitukset kuhunkin kohteeseen varmistetaan yksilöllisesti – reitti, tiheys ja palautukset.",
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

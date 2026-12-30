"""The 13 languages of ayvo.co: their URL path, menu code, name and og:locale (ADR 0040).

The page texts are in pages_<lang>.py; the paths /cz/ and /no/ are kept for compatibility.
"""

OG_LOCALE = {
    "en": "en_GB", "cs": "cs_CZ", "de": "de_DE",
    "fr": "fr_FR", "es": "es_ES", "it": "it_IT", "pl": "pl_PL", "nl": "nl_NL",
    "sv": "sv_SE", "da": "da_DK", "nb": "nb_NO", "pt": "pt_PT", "fi": "fi_FI",
}
# The URL path of each language (the existing ones keep theirs: / , /cz/, /de/).
PATHS = {
    "en": "/", "cs": "/cz/", "de": "/de/", "fr": "/fr/", "es": "/es/", "it": "/it/",
    "pl": "/pl/", "nl": "/nl/", "sv": "/sv/", "da": "/da/", "nb": "/no/", "pt": "/pt/", "fi": "/fi/",
}
CODES = {
    "en": "EN", "cs": "CZ", "de": "DE", "fr": "FR", "es": "ES", "it": "IT", "pl": "PL",
    "nl": "NL", "sv": "SV", "da": "DA", "nb": "NO", "pt": "PT", "fi": "FI",
}
NAMES = {
    "en": "English", "cs": "Čeština", "de": "Deutsch", "fr": "Français", "es": "Español",
    "it": "Italiano", "pl": "Polski", "nl": "Nederlands", "sv": "Svenska", "da": "Dansk",
    "nb": "Norsk", "pt": "Português", "fi": "Suomi",
}

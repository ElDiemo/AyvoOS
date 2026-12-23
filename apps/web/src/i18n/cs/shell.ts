/**
 * Czech strings of the AYVO OS application shell and the overview pages (doc 019). Module and
 * page names live here so the navigation, breadcrumbs and page headers always use the same words.
 */
export const shellCs = {
  brand: 'AYVO',
  brandSuffix: 'OS',
  mainNav: 'Hlavní navigace',
  breadcrumb: 'Umístění',
  openMenu: 'Otevřít navigaci',
  closeMenu: 'Zavřít navigaci',
  overview: 'Přehled',
  operations: 'Provoz',
  /** Leaving a form with unsaved changes (issue #11, UI-01). */
  unsaved: {
    badge: 'Neuložené změny',
    title: 'Neuložené změny',
    text: 'Změny v tomto formuláři nejsou uložené. Pokud odejdete, ztratí se.',
    stay: 'Pokračovat v úpravách',
    discard: 'Zahodit změny',
  },
  environment: {
    development: { badge: 'DEV', label: 'Vývojové prostředí – neslouží pro skutečný provoz' },
    test: { badge: 'TEST', label: 'Testovací prostředí – neslouží pro skutečný provoz' },
  },
  modules: {
    finance: {
      label: 'Finance',
      description: 'Faktury hotelům, přijaté doklady, banka a platby a podklady pro účetní.',
      pages: {
        overview: 'Přehled',
        invoices: 'Faktury hotelům',
        documents: 'Přijaté doklady',
        bank: 'Banka a platby',
        exports: 'Pro účetní',
        result: 'Výsledek AYVO',
        offerQuote: 'Kalkulace nabídky',
        settings: 'Nastavení Financí',
      },
      scope: 'Finance platí pro celou firmu, nezávisle na zvolené provozovně.',
      views: {
        invoices: 'Faktury',
        billing: 'Fakturační podmínky',
        customers: 'Plátci',
        company: 'Naše firma a účty',
        prices: 'Výchozí ceník',
        costRates: 'Nákladové sazby',
        transportRates: 'Dopravní sazby',
        transportRoutes: 'Dopravní trasy',
        bank: 'Pohyby z banky',
        payments: 'Platby a přiřazení',
      },
      viewsLabel: 'Zobrazení',
    },
    sales: {
      label: 'Obchod',
      description: 'Akvizice hotelů: zájemci, kontakty, co proběhlo a co je potřeba udělat dál.',
      pages: {
        overview: 'Přehled obchodu',
        prospects: 'Akvizice',
        tasks: 'Úkoly',
        calendar: 'Kalendář',
        results: 'Výsledky',
        commissions: 'Provize',
      },
    },
    warehouse: {
      label: 'Sklad',
      description: 'Fyzické zásoby: příjem zboží, šarže, stav skladu, pohyby a dodavatelé.',
      pages: {
        overview: 'Zásoby',
        newReceipt: 'Příjem zboží',
        receipts: 'Příjmy',
        movements: 'Pohyby',
        suppliers: 'Dodavatelé',
      },
    },
    production: {
      label: 'Výroba',
      description:
        'Práce na pracovištích (lepení a plnění), oběh lahví (vratky a mytí), evidence beden a lahví a nastavení výroby.',
      pages: {
        overview: 'Přehled výroby',
        bottles: 'Lahve',
        templates: 'Šablony etiket',
        labelActivation: 'Nalepení etiket',
        station: 'Pracovat na pracovišti',
        cycle: 'Oběh lahví',
        crates: 'Bedny',
        workstations: 'Pracoviště a QR',
        catalog: 'Produkty a receptury',
        setup: 'Připravit výrobu',
      },
      groups: { records: 'Evidence', setup: 'Nastavení výroby' },
      /** The section switch of Výroba (doc 027, issue #11 UI-20). */
      sections: {
        label: 'Části výroby',
        overview: 'Přehled',
        work: 'Práce',
        records: 'Evidence',
        setup: 'Nastavení výroby',
      },
      sectionHelp: {
        work: 'Pracoviště, vratky a mytí',
        records: 'Záznamy a jejich historie',
        setup: 'Příprava, pracoviště, produkty',
      },
      readOnly: 'jen pro čtení',
    },
    // Zákazníci (owner 2026-12-19, revize-3): today's Hotely moved under one group; the group
    // opens the hotel list directly, every hotel page, URL and permission stays as it was.
    hotels: {
      label: 'Zákazníci',
      description:
        'Zákazníci AYVO – hotely a další zařízení, jejich doručovací adresa, obsluhující provozovna a účty portálu hotelů.',
      pages: {
        list: 'Obsluhovaná místa',
        new: 'Nový hotel',
        newFacility: 'Přidat zařízení',
        types: 'Typy zařízení',
        users: 'Účty portálu',
      },
    },
    dispatch: {
      label: 'Expedice',
      description: 'Ruční objednávky hotelů a kompletace hotových beden k expedici.',
      pages: { orders: 'Objednávky', new: 'Nová objednávka', pickups: 'Svoz' },
    },
  },
  home: {
    title: 'Přehled',
    subtitle: 'Provozní přehled AYVO OS. Zobrazuje pouze skutečná data z jednotlivých modulů.',
    openWarehouse: 'Otevřít sklad',
    openSales: 'Otevřít obchod',
    salesOverdue: 'Úkoly po termínu',
    salesToday: 'Úkoly na dnes',
    salesInProgress: 'Rozpracovaní zájemci',
    openAvailability: 'Otevřít zásoby',
    availabilityDescription: 'Dostupnost zásob pro plánování (pouze pro čtení).',
    allAvailable: 'Všechny položky jsou nad minimální zásobou.',
    openProduction: 'Otevřít výrobu',
    openCatalog: 'Otevřít katalog',
    catalogDescription:
      'Celofiremní katalog produktů, komponent, typů beden a kusovníků s výpočtem materiálu.',
    newBottlesOnHand: 'Nové lahve na skladě',
    receiptsPendingInvoice: 'Příjmy čekající na fakturu',
    suppliers: 'Aktivní dodavatelé',
    bottles: 'Identity lahví',
    awaitingLabel: 'Čeká na nalepení etikety',
    labeled: 'S nalepenou etiketou',
    noStock: 'Na skladě nejsou žádné nové lahve – nalepení etiket nelze zahájit.',
    noSuppliers: 'Zatím není založen žádný dodavatel.',
    noBottles: 'Zatím nejsou vytvořeny žádné identity lahví.',
    lowStockWarning: (items: string) => `Pod minimální zásobou: ${items}.`,
    noneAvailableWarning: (items: string) => `Nic k dispozici: ${items}.`,
    pendingInvoiceWarning: (n: number) =>
      n === 1 ? '1 příjem čeká na fakturu.' : `${n} příjmů čeká na fakturu.`,
    system: 'Stav systému',
    apiUnreachable: 'Server AYVO OS neodpovídá.',
    services: { api: 'Aplikační server', database: 'Databáze', redis: 'Mezipaměť' },
    noModules:
      'Váš účet zatím nemá přístup k žádnému provoznímu modulu. Přístup přiděluje administrátor AYVO OS.',
    up: 'v provozu',
    down: 'nedostupná',
  },
  actions: {
    newReceipt: 'Příjem zboží',
    labelActivation: 'Nalepit etikety',
    createBottles: 'Připravit QR etikety lahví',
  },
  common: {
    notFoundTitle: 'Stránka nenalezena',
    notFoundText: 'Tato stránka, lahev nebo záznam neexistuje.',
    backHome: 'Zpět na přehled',
    errorTitle: 'Stránku se nepodařilo načíst',
    errorText:
      'Server AYVO OS neodpověděl podle očekávání. Nic nebylo změněno. Zkuste to znovu; pokud chyba trvá, zkontrolujte stav systému na přehledu.',
    retry: 'Zkusit znovu',
    previous: '← Předchozí',
    next: 'Další →',
    page: (page: number, pages: number) => `Strana ${page} z ${pages}`,
    pagination: 'Stránkování',
  },
};

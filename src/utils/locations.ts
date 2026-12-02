export interface CountryLocationOption {
  code: string;
  name: string;
  cities: string[];
}

export const VERIFIED_LOCATIONS: CountryLocationOption[] = [
  {
    code: 'CI',
    name: "Côte d'Ivoire",
    cities: [
      'Abidjan — Cocody',
      'Abidjan — Plateau',
      'Abidjan — Marcory',
      'Abidjan — Treichville',
      'Abidjan — Koumassi',
      'Abidjan — Port-Bouët',
      'Abidjan — Yopougon',
      'Abidjan — Abobo',
      'Abidjan — Adjamé',
      'Abidjan — Attécoubé',
      'Abidjan — Bingerville',
      'Abidjan — Songon',
      'Abidjan — Anyama',
      'Grand-Bassam',
      'Assinie',
      'Yamoussoukro',
      'Bouaké',
      'San-Pédro',
      'Korhogo',
      'Daloa',
      'Man',
      'Gagnoa',
      'Abengourou',
      'Divo',
      'Soubré',
      'Dabou',
      'Jacqueville',
      'Agboville',
      'Adzopé',
      'Bondoukou',
      'Odienné',
      'Séguéla',
      'Ferkessédougou',
      'Tiassalé',
      'Toumodi',
    ],
  },
  {
    code: 'FR',
    name: 'France',
    cities: [
      'Paris',
      'Lyon',
      'Marseille',
      'Toulouse',
      'Bordeaux',
      'Lille',
      'Nantes',
      'Nice',
      'Strasbourg',
      'Montpellier',
      'Rennes',
      'Saint-Denis',
      'Boulogne-Billancourt',
      'Créteil',
    ],
  },
  {
    code: 'SN',
    name: 'Sénégal',
    cities: ['Dakar', 'Thiès', 'Saint-Louis', 'Saly', 'Mbour', 'Ziguinchor'],
  },
  {
    code: 'BJ',
    name: 'Bénin',
    cities: ['Cotonou', 'Porto-Novo', 'Abomey-Calavi', 'Parakou', 'Ouidah'],
  },
  {
    code: 'TG',
    name: 'Togo',
    cities: ['Lomé', 'Kara', 'Sokodé', 'Kpalimé', 'Atakpamé'],
  },
  {
    code: 'GH',
    name: 'Ghana',
    cities: ['Accra', 'Kumasi', 'Takoradi', 'Tema', 'Cape Coast'],
  },
  {
    code: 'BF',
    name: 'Burkina Faso',
    cities: ['Ouagadougou', 'Bobo-Dioulasso', 'Koudougou', 'Banfora'],
  },
  {
    code: 'ML',
    name: 'Mali',
    cities: ['Bamako', 'Sikasso', 'Ségou', 'Kayes'],
  },
  {
    code: 'CM',
    name: 'Cameroun',
    cities: ['Douala', 'Yaoundé', 'Bafoussam', 'Garoua', 'Kribi'],
  },
  {
    code: 'MA',
    name: 'Maroc',
    cities: ['Casablanca', 'Rabat', 'Marrakech', 'Tanger', 'Agadir', 'Fès'],
  },
  {
    code: 'BE',
    name: 'Belgique',
    cities: ['Bruxelles', 'Anvers', 'Liège', 'Charleroi', 'Gand', 'Namur'],
  },
  {
    code: 'CH',
    name: 'Suisse',
    cities: ['Genève', 'Lausanne', 'Zurich', 'Berne', 'Bâle'],
  },
  {
    code: 'GB',
    name: 'Royaume-Uni',
    cities: ['Londres', 'Manchester', 'Birmingham', 'Bristol', 'Édimbourg'],
  },
  {
    code: 'CA',
    name: 'Canada',
    cities: ['Montréal', 'Québec', 'Ottawa', 'Toronto', 'Vancouver'],
  },
  {
    code: 'US',
    name: 'États-Unis',
    cities: ['New York', 'Washington', 'Atlanta', 'Miami', 'Houston', 'Los Angeles', 'Chicago'],
  },
  {
    code: 'AE',
    name: 'Émirats arabes unis',
    cities: ['Dubaï', 'Abou Dabi', 'Sharjah'],
  },
];

function normalizeGeoToken(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[’'`]/g, "'")
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[—–-]/g, ' ')
    .replace(/\s+/g, ' ');
}

export function findVerifiedCountry(countryName: string): CountryLocationOption | null {
  const target = normalizeGeoToken(countryName);
  if (!target) return null;
  return (
    VERIFIED_LOCATIONS.find(
      (c) => normalizeGeoToken(c.name) === target || c.code.toLowerCase() === target
    ) || null
  );
}

export function isVerifiedCityForCountry(countryName: string, cityName: string): boolean {
  const country = findVerifiedCountry(countryName);
  if (!country) return false;
  const target = normalizeGeoToken(cityName);
  if (!target) return false;
  return country.cities.some((c) => normalizeGeoToken(c) === target);
}

const INVALID_STREET_TOKENS = new Set([
  'test',
  'testing',
  'asdf',
  'azerty',
  'qwerty',
  'xxxx',
  'aaaa',
  'none',
  'null',
  'n/a',
  'na',
  'inconnu',
  'adresse',
  'quartier',
  'ville',
  'rue',
]);

export function validateDeliveryLocation(input: {
  country?: string;
  city?: string;
  street?: string;
}): { valid: boolean; error?: string; normalized?: { country: string; city: string; street: string } } {
  const countryMatch = findVerifiedCountry(String(input.country || ''));
  if (!countryMatch) {
    return {
      valid: false,
      error: 'Sélectionnez un pays valide dans la liste officielle de livraison.',
    };
  }

  const rawCity = String(input.city || '').trim();
  const matchedCity = countryMatch.cities.find(
    (c) => normalizeGeoToken(c) === normalizeGeoToken(rawCity)
  );
  if (!matchedCity) {
    return {
      valid: false,
      error: `Sélectionnez une ville ou commune officielle valide pour ${countryMatch.name}.`,
    };
  }

  const cleanStreet = String(input.street || '').trim().replace(/\s+/g, ' ');
  const alphaOnly = cleanStreet.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  const loweredStreet = normalizeGeoToken(cleanStreet);

  if (
    cleanStreet.length < 4 ||
    cleanStreet.length > 180 ||
    alphaOnly.length < 3 ||
    /(.)\1{4,}/i.test(cleanStreet) ||
    INVALID_STREET_TOKENS.has(loweredStreet)
  ) {
    return {
      valid: false,
      error: 'Indiquez un quartier, une rue ou un repère réel et précis (minimum 4 caractères).',
    };
  }

  return {
    valid: true,
    normalized: {
      country: countryMatch.name,
      city: matchedCity,
      street: cleanStreet,
    },
  };
}

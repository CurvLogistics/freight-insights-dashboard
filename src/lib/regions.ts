import type { Load } from '@/types/loads';
import { cityKey } from '@/lib/cityNames';

/**
 * Produce / freight regions: nearby pickup and delivery places that count as one (Marina = Salinas,
 * Rio Rico = Nogales, Pharr = McAllen). Used by the Pickup / Delivery region filters and the
 * Region → Region lane level.
 *
 * Matching order for a place:
 *   1. city + state (so Salinas, TX is not Salinas Valley and San Juan, TX is not San Juan Bautista, CA)
 *   2. zip, longest prefix first (used once the Turvo sync sends zips)
 *   3. otherwise no region: the city stands on its own
 */
export interface Region {
  name: string;
  /** "City, ST". Matched loosely (case, "The", punctuation), within the state. */
  cities: string[];
  /** 3-digit or 5-digit zip prefixes. */
  zips: string[];
}

const range3 = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => String(from + i).padStart(3, '0'));

export const REGIONS: Region[] = [
  {
    name: 'Salinas Valley, CA',
    cities: ['Salinas, CA', 'Castroville, CA', 'Watsonville, CA', 'Aromas, CA', 'San Juan Bautista, CA', 'Gonzales, CA',
      'Marina, CA', 'Hollister, CA', 'Soledad, CA', 'Greenfield, CA', 'King City, CA', 'Chualar, CA', 'Spreckels, CA', 'Moss Landing, CA'],
    zips: ['939', '95004', '95012', '95023', '95039', '95045', '95075', '95076', '95077'],
  },
  {
    name: 'Santa Maria, CA',
    cities: ['Santa Maria, CA', 'Guadalupe, CA', 'Nipomo, CA', 'Oceano, CA', 'Arroyo Grande, CA', 'Grover Beach, CA',
      'Lompoc, CA', 'Orcutt, CA', 'Betteravia, CA', 'Los Alamos, CA'],
    zips: ['93420', '93433', '93434', '93436', '93437', '93438', '93444', '93445', '93454', '93455', '93456', '93458'],
  },
  {
    name: 'Oxnard / Ventura, CA',
    cities: ['Oxnard, CA', 'Ventura, CA', 'Camarillo, CA', 'Port Hueneme, CA', 'Santa Paula, CA', 'Fillmore, CA',
      'Somis, CA', 'Moorpark, CA', 'Saticoy, CA'],
    zips: ['930'],
  },
  {
    name: 'Los Angeles / Inland Empire, CA',
    cities: ['Los Angeles, CA', 'Vernon, CA', 'Commerce, CA', 'City of Industry, CA', 'Industry, CA', 'Montebello, CA',
      'El Monte, CA', 'Santa Fe Springs, CA', 'Pico Rivera, CA', 'Compton, CA', 'Carson, CA', 'Long Beach, CA', 'Gardena, CA',
      'Torrance, CA', 'Paramount, CA', 'Pomona, CA', 'Ontario, CA', 'Rancho Cucamonga, CA', 'Fontana, CA', 'Chino, CA',
      'Riverside, CA', 'San Bernardino, CA', 'Colton, CA', 'Redlands, CA', 'Bloomington, CA', 'Rialto, CA', 'Mira Loma, CA',
      'Jurupa Valley, CA', 'Eastvale, CA', 'Corona, CA', 'Perris, CA', 'Moreno Valley, CA'],
    zips: [...range3(900, 918), '923', '924', '925'],
  },
  {
    name: 'San Diego, CA',
    cities: ['San Diego, CA', 'Otay Mesa, CA', 'San Ysidro, CA', 'Chula Vista, CA', 'National City, CA', 'El Cajon, CA',
      'Escondido, CA', 'Oceanside, CA', 'Vista, CA', 'Carlsbad, CA', 'Fallbrook, CA', 'Bonsall, CA', 'Valley Center, CA'],
    zips: ['919', '920', '921'],
  },
  {
    name: 'Imperial & Coachella Valleys, CA',
    cities: ['El Centro, CA', 'Calexico, CA', 'Brawley, CA', 'Imperial, CA', 'Holtville, CA', 'Heber, CA', 'Westmorland, CA',
      'Calipatria, CA', 'Niland, CA', 'Coachella, CA', 'Indio, CA', 'Thermal, CA', 'Mecca, CA', 'La Quinta, CA', 'Palm Desert, CA'],
    zips: ['922'],
  },
  {
    name: 'San Joaquin Valley, CA',
    cities: ['Fresno, CA', 'Bakersfield, CA', 'Delano, CA', 'Visalia, CA', 'Tulare, CA', 'Porterville, CA', 'Lindsay, CA',
      'Exeter, CA', 'Dinuba, CA', 'Reedley, CA', 'Sanger, CA', 'Selma, CA', 'Kingsburg, CA', 'Fowler, CA', 'Parlier, CA',
      'Orange Cove, CA', 'Ivanhoe, CA', 'Madera, CA', 'Merced, CA', 'Livingston, CA', 'Modesto, CA', 'Turlock, CA',
      'Patterson, CA', 'Stockton, CA', 'Lodi, CA', 'Manteca, CA', 'Tracy, CA', 'Arvin, CA', 'Lamont, CA', 'Shafter, CA',
      'Wasco, CA', 'McFarland, CA', 'Kerman, CA', 'Firebaugh, CA', 'Mendota, CA', 'Huron, CA', 'Five Points, CA',
      'Hanford, CA', 'Lemoore, CA'],
    zips: ['932', '933', '936', '937', '952', '953'],
  },
  {
    name: 'Nogales / Rio Rico, AZ',
    cities: ['Nogales, AZ', 'Rio Rico, AZ', 'Tubac, AZ'],
    zips: ['85621', '85628', '85646', '85648'],
  },
  {
    // 5-digit zips only: 853xx is also west Phoenix
    name: 'Yuma / San Luis, AZ',
    cities: ['Yuma, AZ', 'San Luis, AZ', 'Somerton, AZ', 'Gadsden, AZ', 'Wellton, AZ', 'Roll, AZ', 'Tacna, AZ'],
    zips: ['85336', '85347', '85349', '85350', '85356', '85364', '85365', '85366', '85367', '85369'],
  },
  {
    name: 'Rio Grande Valley (McAllen), TX',
    cities: ['Pharr, TX', 'McAllen, TX', 'San Juan, TX', 'Hidalgo, TX', 'Mission, TX', 'Edinburg, TX', 'Donna, TX',
      'Weslaco, TX', 'Alamo, TX', 'Mercedes, TX', 'Progreso, TX'],
    zips: ['785'],
  },
  {
    name: 'Laredo, TX',
    cities: ['Laredo, TX', 'El Cenizo, TX', 'Rio Bravo, TX'],
    zips: ['78040', '78041', '78042', '78043', '78044', '78045', '78046', '78049'],
  },
  {
    name: 'Dallas / East Texas',
    cities: ['Dallas, TX', 'Fort Worth, TX', 'Arlington, TX', 'Grand Prairie, TX', 'Irving, TX', 'Garland, TX', 'Mesquite, TX',
      'Plano, TX', 'Carrollton, TX', 'Lewisville, TX', 'Grapevine, TX', 'Coppell, TX', 'Wilmer, TX', 'Lancaster, TX',
      'Hutchins, TX', 'DeSoto, TX', 'Duncanville, TX', 'Cedar Hill, TX', 'Mansfield, TX', 'Haltom City, TX', 'Denton, TX',
      'Tyler, TX', 'Jacksonville, TX', 'Longview, TX', 'Lufkin, TX', 'Nacogdoches, TX'],
    zips: ['750', '751', '752', '753', '754', '756', '757', '759', '760', '761'],
  },
  {
    name: 'New York City (Hunts Point)',
    cities: ['Bronx, NY', 'New York, NY', 'Manhattan, NY', 'Brooklyn, NY', 'Queens, NY', 'Jamaica, NY', 'Long Island City, NY',
      'Maspeth, NY', 'Flushing, NY', 'Ridgewood, NY', 'Staten Island, NY', 'Mount Vernon, NY', 'Yonkers, NY'],
    zips: ['100', '101', '102', '103', '104', '107', '111', '112', '113', '114', '116'],
  },
  {
    name: 'New Jersey / Philadelphia',
    cities: ['Newark, NJ', 'Elizabeth, NJ', 'Jersey City, NJ', 'Secaucus, NJ', 'Kearny, NJ', 'Carteret, NJ', 'Edison, NJ',
      'Linden, NJ', 'Avenel, NJ', 'Perth Amboy, NJ', 'Paterson, NJ', 'Passaic, NJ', 'Clifton, NJ', 'Swedesboro, NJ',
      'Logan Township, NJ', 'Vineland, NJ', 'Bridgeton, NJ', 'Hammonton, NJ', 'Cherry Hill, NJ', 'Camden, NJ',
      'Pennsauken, NJ', 'Philadelphia, PA', 'Bristol, PA', 'Bensalem, PA', 'Chester, PA'],
    zips: [...range3(70, 89), '190', '191'],
  },
  {
    name: 'New England',
    cities: ['Boston, MA', 'Chelsea, MA', 'Everett, MA', 'Revere, MA', 'Woburn, MA', 'Worcester, MA', 'Springfield, MA',
      'Lawrence, MA', 'Lowell, MA', 'Brockton, MA', 'Taunton, MA', 'Fall River, MA', 'New Bedford, MA', 'Hartford, CT',
      'New Haven, CT', 'Providence, RI', 'Warwick, RI', 'Cranston, RI', 'Portland, ME'],
    zips: range3(10, 69),
  },
  {
    name: 'South Florida',
    cities: ['Miami, FL', 'Hialeah, FL', 'Medley, FL', 'Doral, FL', 'Opa-locka, FL', 'Homestead, FL', 'Florida City, FL',
      'Fort Lauderdale, FL', 'Pompano Beach, FL', 'Hollywood, FL', 'Miramar, FL', 'Pembroke Pines, FL', 'Davie, FL',
      'West Palm Beach, FL', 'Riviera Beach, FL', 'Boca Raton, FL', 'Delray Beach, FL'],
    zips: ['330', '331', '332', '333', '334'],
  },
  {
    name: 'Central Florida',
    cities: ['Orlando, FL', 'Kissimmee, FL', 'Sanford, FL', 'Apopka, FL', 'Zellwood, FL', 'Ocoee, FL', 'Clermont, FL',
      'Plant City, FL', 'Dover, FL', 'Lakeland, FL', 'Tampa, FL', 'Brandon, FL', 'Seffner, FL', 'Ruskin, FL', 'Wimauma, FL',
      'Winter Haven, FL', 'Auburndale, FL', 'Bartow, FL', 'Haines City, FL', 'Wauchula, FL'],
    zips: ['327', '328', '329', '335', '336', '337', '338', '347'],
  },
  {
    // 5-digit Glades zips win over South Florida's 334 (Belle Glade 33430 is not Palm Beach)
    name: 'Florida Glades & SW Florida',
    cities: ['Belle Glade, FL', 'Pahokee, FL', 'South Bay, FL', 'Canal Point, FL', 'Clewiston, FL', 'Moore Haven, FL',
      'Immokalee, FL', 'LaBelle, FL', 'Felda, FL', 'Fort Myers, FL', 'Naples, FL', 'Punta Gorda, FL', 'Arcadia, FL'],
    zips: ['33430', '33438', '33440', '33471', '33476', '33493', '33930', '33935', '339', '341', '34265', '34266'],
  },
  {
    name: 'South Georgia',
    cities: ['Valdosta, GA', 'Lake Park, GA', 'Hahira, GA', 'Quitman, GA', 'Moultrie, GA', 'Tifton, GA', 'Adel, GA',
      'Albany, GA', 'Cairo, GA', 'Thomasville, GA', 'Bainbridge, GA', 'Douglas, GA', 'Fitzgerald, GA', 'Vidalia, GA',
      'Lyons, GA', 'Glennville, GA', 'Reidsville, GA', 'Baxley, GA'],
    zips: ['316', '317', '398', '30427', '30436', '30453', '30474', '30475', '31513', '31533', '31535'],
  },
  {
    name: 'Pacific NW & Idaho',
    cities: ['Seattle, WA', 'Tacoma, WA', 'Kent, WA', 'Auburn, WA', 'Fife, WA', 'Sumner, WA', 'Wenatchee, WA', 'Yakima, WA',
      'Wapato, WA', 'Pasco, WA', 'Kennewick, WA', 'Richland, WA', 'Moses Lake, WA', 'Quincy, WA', 'Othello, WA', 'Spokane, WA',
      'Portland, OR', 'Salem, OR', 'Hood River, OR', 'Hermiston, OR', 'Boardman, OR', 'Ontario, OR', 'Boise, ID', 'Nampa, ID',
      'Caldwell, ID', 'Payette, ID', 'Twin Falls, ID', 'Burley, ID', 'Rupert, ID', 'American Falls, ID', 'Pocatello, ID',
      'Blackfoot, ID', 'Shelley, ID', 'Idaho Falls, ID', 'Rigby, ID'],
    zips: [...range3(970, 979), ...range3(980, 994), ...range3(832, 838)],
  },
];

export const REGION_NAMES = REGIONS.map(r => r.name);

const STATE_ABBR: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT',
  delaware: 'DE', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
  kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI',
  minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH',
  'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH',
  oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD',
  tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV',
  wisconsin: 'WI', wyoming: 'WY', 'district of columbia': 'DC',
};

/** "FLORIDA", "Florida" or "fl" → "FL". Anything else is upper-cased as is. */
export function fixState(state?: string): string {
  const s = (state ?? '').trim().replace(/\s+/g, ' ');
  return STATE_ABBR[s.toLowerCase()] ?? s.toUpperCase();
}

const placeKey = (city?: string, state?: string) => `${fixState(state)}|${cityKey(city)}`;

const BY_CITY = new Map<string, string>();
const BY_ZIP = new Map<string, string>();
for (const r of REGIONS) {
  for (const c of r.cities) {
    const i = c.lastIndexOf(',');
    BY_CITY.set(placeKey(c.slice(0, i), c.slice(i + 1)), r.name);
  }
  for (const z of r.zips) BY_ZIP.set(z, r.name);
}

/** Region for a place, or null when it isn't in any region (then the city stands on its own). */
export function regionOf(city?: string, state?: string, zip?: string): string | null {
  const byCity = BY_CITY.get(placeKey(city, state));
  if (byCity) return byCity;
  const digits = (zip ?? '').replace(/\D/g, '');
  if (digits.length >= 5) {
    const five = digits.slice(0, 5);
    return BY_ZIP.get(five) ?? BY_ZIP.get(five.slice(0, 3)) ?? null;
  }
  return null;
}

type PlaceFields = Partial<Pick<Load, 'originCity' | 'originState' | 'originZip' | 'destinationCity' | 'destinationState' | 'destinationZip'>>;

export const pickupRegionOf = (l: PlaceFields) => regionOf(l.originCity, l.originState, l.originZip);
export const deliveryRegionOf = (l: PlaceFields) => regionOf(l.destinationCity, l.destinationState, l.destinationZip);

const titleCase = (s?: string) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

/** The region, or "City, ST" (spelled like laneOf) when the place is in no region. */
function regionOrCity(city?: string, state?: string, zip?: string): string {
  return regionOf(city, state, zip) ?? ([titleCase(city), fixState(state)].filter(Boolean).join(', ') || '?');
}

/** "Salinas Valley, CA → New York City (Hunts Point)". */
export const regionLaneOf = (l: PlaceFields) =>
  `${regionOrCity(l.originCity, l.originState, l.originZip)} → ${regionOrCity(l.destinationCity, l.destinationState, l.destinationZip)}`;

/**
 * Places that are the same shipping point under two names, merged even at the City lane level
 * (regions only merge at the Region level). Farmers Best is "Nogales" in Turvo while other
 * Nogales-area shippers say "Rio Rico", which split one lane in two.
 */
const SAME_PLACE: { name: string; cities: string[] }[] = [
  { name: 'Nogales / Rio Rico, AZ', cities: ['Nogales, AZ', 'Rio Rico, AZ'] },
];
const SAME_PLACE_BY_CITY = new Map<string, string>();
for (const p of SAME_PLACE) {
  for (const c of p.cities) {
    const i = c.lastIndexOf(',');
    SAME_PLACE_BY_CITY.set(placeKey(c.slice(0, i), c.slice(i + 1)), p.name);
  }
}

/** "Nogales / Rio Rico, AZ" for either name, or null when the place has no other name. */
export const samePlaceOf = (city?: string, state?: string): string | null =>
  SAME_PLACE_BY_CITY.get(placeKey(city, state)) ?? null;

/** City lane name (laneOf) with merged places swapped in: "Nogales / Rio Rico, AZ → Bronx, NY". */
export function cityLaneOf(l: PlaceFields, lane: string): string {
  const o = samePlaceOf(l.originCity, l.originState);
  const d = samePlaceOf(l.destinationCity, l.destinationState);
  if (!o && !d) return lane;
  const [laneO, laneD] = lane.split(' → ');
  return `${o ?? laneO} → ${d ?? laneD}`;
}

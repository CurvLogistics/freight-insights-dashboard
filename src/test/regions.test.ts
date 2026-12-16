import { describe, it, expect } from 'vitest';
import { REGIONS, regionOf, regionLaneOf, fixState, cityLaneOf } from '@/lib/regions';
import { laneOf } from '@/lib/computeLoads';
import { matchesFilters, type Filters } from '@/lib/filters';
import type { Load } from '@/types/loads';

const SALINAS = 'Salinas Valley, CA';
const NOGALES = 'Nogales / Rio Rico, AZ';
const RGV = 'Rio Grande Valley (McAllen), TX';
const NYC = 'New York City (Hunts Point)';

describe('regions: city + state', () => {
  it('groups nearby places', () => {
    expect(regionOf('Marina', 'CA')).toBe(SALINAS);
    expect(regionOf('Salinas', 'CA')).toBe(SALINAS);
    expect(regionOf('Rio Rico', 'AZ')).toBe(NOGALES);
    for (const c of ['McAllen', 'Pharr', 'San Juan', 'Hidalgo', 'Mission', 'Edinburg']) expect(regionOf(c, 'TX')).toBe(RGV);
  });

  it('ignores spelling and case', () => {
    expect(regionOf('SALINAS', 'ca')).toBe(SALINAS);
    expect(regionOf('THE BRONX', 'NY')).toBe(NYC);
    expect(regionOf('Dover', 'FLORIDA')).toBe('Central Florida');
    expect(fixState('Florida')).toBe('FL');
  });

  it('the state matters', () => {
    expect(regionOf('San Juan', 'TX')).toBe(RGV);
    expect(regionOf('San Juan Bautista', 'CA')).toBe(SALINAS);
    expect(regionOf('Salinas', 'TX')).toBeNull();
  });
});

describe('regions: zip', () => {
  it('longest prefix wins', () => {
    expect(regionOf('Somewhere', 'FL', '33430')).toBe('Florida Glades & SW Florida');
    expect(regionOf('Somewhere', 'FL', '33401')).toBe('South Florida');
    expect(regionOf('Salinas', 'CA', '93901-1234')).toBe(SALINAS);
  });

  it('west Phoenix is not Yuma', () => {
    expect(regionOf('Goodyear', 'AZ', '85338')).toBeNull();
    expect(regionOf('Unknown', 'AZ', '85364')).toBe('Yuma / San Luis, AZ');
  });

  it('nothing matches without a city or a full zip', () => {
    expect(regionOf('Streetsboro', 'OH')).toBeNull();
    expect(regionOf('', '', '939')).toBeNull();
  });
});

describe('region list', () => {
  it('no city or zip is in two regions, and 10–20 regions', () => {
    expect(REGIONS.length).toBeGreaterThanOrEqual(10);
    expect(REGIONS.length).toBeLessThanOrEqual(20);
    const cities = REGIONS.flatMap(r => r.cities.map(c => c.toLowerCase()));
    expect(new Set(cities).size).toBe(cities.length);
    const zips = REGIONS.flatMap(r => r.zips);
    expect(new Set(zips).size).toBe(zips.length);
  });
});

describe('region lanes and filters', () => {
  const load = (o: [string, string], d: [string, string], id = 'L'): Load => ({
    loadId: id, originCity: o[0], originState: o[1], destinationCity: d[0], destinationState: d[1],
  });

  it('nearby places become one region lane; others keep their city', () => {
    const a = regionLaneOf(load(['Salinas', 'CA'], ['Bronx', 'NY']));
    expect(a).toBe(`${SALINAS} → ${NYC}`);
    expect(regionLaneOf(load(['Marina', 'CA'], ['THE BRONX', 'NY']))).toBe(a);
    expect(regionLaneOf(load(['Salinas', 'CA'], ['STREETSBORO', 'oh']))).toBe(`${SALINAS} → Streetsboro, OH`);
  });

  it('pickup and delivery dropdowns work alone and together', () => {
    const f: Filters = { dateRange: { start: '', end: '' }, excludedTeams: [], owners: [], equipmentType: 'all', search: '' };
    const sal = load(['Salinas', 'CA'], ['Bronx', 'NY'], 'A');
    const nog = load(['Nogales', 'AZ'], ['Streetsboro', 'OH'], 'B');
    const pick = [sal, nog].filter(l => matchesFilters(l, { ...f, pickupRegion: SALINAS }));
    expect(pick.map(l => l.loadId)).toEqual(['A']);
    const drop = [sal, nog].filter(l => matchesFilters(l, { ...f, deliveryRegion: NYC }));
    expect(drop.map(l => l.loadId)).toEqual(['A']);
    const both = [sal, nog].filter(l => matchesFilters(l, { ...f, pickupRegion: NOGALES, deliveryRegion: NYC }));
    expect(both).toEqual([]);
    // 'all' (or nothing picked) keeps every place, including loads outside every region
    expect([sal, nog].filter(l => matchesFilters(l, { ...f, pickupRegion: 'all', deliveryRegion: 'all' }))).toHaveLength(2);
    expect([sal, nog].filter(l => matchesFilters(l, f))).toHaveLength(2);
  });
});

describe('same place under two names (city lanes)', () => {
  const lane = (oc: string, os: string, dc: string, ds: string) => {
    const l = { originCity: oc, originState: os, destinationCity: dc, destinationState: ds };
    return cityLaneOf(l, laneOf(l));
  };
  it('Nogales (Farmers Best) and Rio Rico are one lane', () => {
    expect(lane('Nogales', 'AZ', 'Bronx', 'NY')).toBe('Nogales / Rio Rico, AZ → Bronx, NY');
    expect(lane('RIO RICO', 'az', 'Bronx', 'NY')).toBe('Nogales / Rio Rico, AZ → Bronx, NY');
    expect(lane('Bronx', 'NY', 'Rio Rico', 'Arizona')).toBe('Bronx, NY → Nogales / Rio Rico, AZ');
  });
  it('leaves other places alone', () => {
    expect(lane('Tubac', 'AZ', 'Bronx', 'NY')).toBe('Tubac, AZ → Bronx, NY');
    expect(lane('Nogales', 'TX', 'Bronx', 'NY')).toBe('Nogales, TX → Bronx, NY');
  });
});

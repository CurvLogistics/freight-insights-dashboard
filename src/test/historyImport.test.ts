import { describe, it, expect } from 'vitest';
import { checkHistoryCsv } from '@/lib/historyImport';
import { parseCSV } from '@/lib/computeLoads';

describe('Historical Turvo CSV import checks', () => {
  it('reads Turvo report column names (Custom ID, Lane Start/End, Net Revenue)', () => {
    const [l] = parseCSV('\uFEFFExternalId,TurvoId,CustomId,LaneStart,LaneEnd,Status,NetRevenue,NetCarrierCosts\nCL-1,99,CL-1,"PHARR, TX, US","BRONX, NY, US",Completed,1000.5,800\n');
    expect(l).toMatchObject({ loadId: 'CL-1', originCity: 'PHARR', originState: 'TX', destinationCity: 'BRONX', destinationState: 'NY', revenue: 1000.5, carrierCost: 800 });
  });

  it('rejects an export with no dates, saying what is missing', () => {
    const c = checkHistoryCsv('ExternalId,Status,NetRevenue\nCL-1,Completed,100\n');
    expect(c.loads).toEqual([]);
    expect(c.error).toMatch(/has a pickup or delivery date/);
    expect(c.error).toMatch(/This file has: ExternalId, Status, NetRevenue/);
  });

  it('rejects an export where revenue and cost are $0 everywhere', () => {
    const c = checkHistoryCsv('Load ID,Pickup Date,Revenue,Carrier Cost\nCL-1,11/03/2025,0,0\nCL-2,11/04/2025,0.0,0.0\n');
    expect(c.error).toMatch(/\$0 on every load/);
  });

  it('accepts a good export, skips undated rows and warns about missing columns', () => {
    const c = checkHistoryCsv('"Load ID","Pickup Date",Customer,Revenue,Carrier Cost\nCL-1,11/03/2025,Acme,1000,800\nCL-2,,Acme,500,400\n');
    expect(c.error).toBeNull();
    expect(c.loads.map(l => l.loadId)).toEqual(['CL-1']);
    expect(c.skippedNoDate).toBe(1);
    expect(c.warnings.join(' ')).toMatch(/No broker column/);
  });
});
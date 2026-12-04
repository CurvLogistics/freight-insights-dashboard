import { describe, it, expect } from 'vitest';
import { checkHistoryCsv } from '@/lib/historyImport';
import { parseCSV } from '@/lib/computeLoads';

describe('Historical Turvo CSV import checks', () => {
  it('reads Turvo report column names (Custom ID, Lane Start/End, Net Revenue)', () => {
    const [l] = parseCSV('\uFEFFExternalId,TurvoId,CustomId,LaneStart,LaneEnd,Status,NetRevenue,NetCarrierCosts\nCL-1,99,CL-1,"PHARR, TX, US","BRONX, NY, US",Completed,1000.5,800\n');
    expect(l).toMatchObject({ loadId: 'CL-1', originCity: 'PHARR', originState: 'TX', destinationCity: 'BRONX', destinationState: 'NY', carrierCost: 800 });
    // "Net revenue" is Turvo's margin, never the customer bill.
    expect(l.revenue).toBeUndefined();
  });

  it('uses Customer bill as revenue even when the file also has Net revenue (margin)', () => {
    const [l] = parseCSV('Shipment ID,Pickup date,Customer bill,Carrier and other pay,Net revenue\nCL-19749,11/01/2025,"$6,100.00","$5,700.00",$400.00\n');
    expect(l).toMatchObject({ loadId: 'CL-19749', revenue: 6100, carrierCost: 5700 });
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

describe('Turvo Shipment Summary export', () => {
  const csv = [
    'Shipment ID,Status,Pickup date,Delivery date,Customer,Carrier,Account owner,Origin,Destination,Equipment,Customer bill,Carrier and other pay',
    'CL-20001,Completed,11/03/2025,11/05/2025,S. KATZMAN PRODUCE INC.,PRIME INC,TurvoBot,"Pharr, TX","Bronx, NY",Reefer,"$8,500.00","$7,400.00"',
    'CL-20002,Completed,11/04/2025,11/06/2025,FARMERS BEST,KG XPRESS,Wayne Pearson,"Pharr, TX","Houston, TX",Reefer,"$1,900.00","$1,650.00"',
    'CL-20003,Canceled,11/04/2025,,FARMERS BEST,,TurvoBot,"Pharr, TX","Houston, TX",Reefer,$0.00,$0.00',
  ].join('\n');

  it('reads every column it needs', () => {
    const c = checkHistoryCsv(csv);
    expect(c.error).toBeNull();
    expect(c.loads[1]).toMatchObject({
      loadId: 'CL-20002', shipmentStatus: 'Completed', pickupDate: '2025-11-04', deliveryDate: '2025-11-06',
      customerName: 'FARMERS BEST', carrierName: 'KG XPRESS', broker: 'Wayne Pearson',
      originCity: 'Pharr', originState: 'TX', destinationCity: 'Houston', destinationState: 'TX',
      equipmentType: 'Reefer', revenue: 1900, carrierCost: 1650,
    });
  });

  it('imports TurvoBot loads with no broker (Unassigned), not as a person', () => {
    const c = checkHistoryCsv(csv);
    expect(c.loads[0].broker).toBeUndefined();
    expect(c.loads[2].broker).toBeUndefined();
    expect(c.warnings.join(' ')).toMatch(/2 loads list TurvoBot/);
  });

  it('keeps canceled loads in the file (the dashboard leaves them out of every metric)', () => {
    expect(checkHistoryCsv(csv).loads.map(l => l.shipmentStatus)).toContain('Canceled');
  });
});

// AI disclosure: this file was written with the help of Claude (Anthropic). Claude transcripts can
// be provided if necessary.
import { DroppedFile } from '../../types/CoveyTownSocket';
import {
  isWithinPickupRange,
  nearestPickableDrop,
  PICKUP_RADIUS_PX,
  shortenFileName,
} from './fileDropUtils';

const drop = (id: string, x: number, y: number): DroppedFile => ({
  id,
  fileID: id,
  fileName: `${id}.pdf`,
  mimeType: 'application/pdf',
  size: 1,
  ownerID: 'owner',
  ownerName: 'Owner',
  x,
  y,
  droppedAt: 0,
});

describe('fileDropUtils', () => {
  it('includes the pickup radius of one tile, and nothing beyond it', () => {
    expect(PICKUP_RADIUS_PX).toBe(32);
    expect(isWithinPickupRange({ x: 0, y: 0 }, { x: PICKUP_RADIUS_PX, y: 0 })).toBe(true);
    expect(isWithinPickupRange({ x: 0, y: 0 }, { x: PICKUP_RADIUS_PX + 1, y: 0 })).toBe(false);
    expect(isWithinPickupRange({ x: 0, y: 0 }, { x: 25, y: 25 })).toBe(false);
  });
  it('finds the nearest pickable drop, ignoring ones out of range', () => {
    const drops = [drop('far', 500, 500), drop('mid', 20, 0), drop('near', 10, 0)];
    expect(nearestPickableDrop({ x: 0, y: 0 }, drops)?.id).toBe('near');
    expect(nearestPickableDrop({ x: 0, y: 0 }, [drops[0]])).toBeUndefined();
  });
  it('shortens long names but keeps the extension', () => {
    expect(shortenFileName('a.pdf')).toBe('a.pdf');
    const short = shortenFileName('quarterly-financial-report-final.xlsx');
    expect(short).toHaveLength(22);
    expect(short.endsWith('.xlsx')).toBe(true);
    expect(short).toContain('…');
  });
});

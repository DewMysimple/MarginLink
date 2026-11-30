import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES, readPreferences } from '../src/types';
import { fitPhoto, placePhoto } from '../src/view/photo-layout';

const bounds = { top: 5, bottom: 900 };
const bands = { left: { ...bounds, left: 8, right: 208 }, right: { ...bounds, left: 924, right: 1124 } };
const wide = { width: 144, height: 72 };

describe('margin photo placement', () => {
  it('fits both orientations without enlarging small originals or explicit sizes', () => {
    expect(fitPhoto({ width: 750, height: 1500 }, 144, 144)).toEqual({ width: 72, height: 144 });
    expect(fitPhoto({ width: 1400, height: 700 }, 100, 144)).toEqual({ width: 100, height: 50 });
    expect(fitPhoto({ width: 24, height: 16 }, 144, 144)).toEqual({ width: 24, height: 16 });
  });
  it('uses the available side and scales to its gutter', () => {
    const narrow = { ...bands.left, right: 48 };
    const right = { ...bands.right, right: bands.right.left + 80 };
    expect(placePhoto(wide, 100, { left: narrow, right }, bounds, 'left', 'left', []))
      .toEqual({ ...wide, side: 'right', x: right.left, y: 100, width: 80, height: 40 });
    expect(placePhoto(wide, 100, { left: narrow, right: narrow }, bounds, 'balanced', 'left', [])).toBeUndefined();
  });
  it('uses the preferred side on a tie and keeps clear of cards and other photos', () => {
    const first = placePhoto(wide, 100, bands, bounds, 'balanced', 'right', [])!;
    expect(first).toMatchObject({ side: 'right', x: bands.right.left, y: 100 });
    const second = placePhoto(wide, 100, bands, bounds, 'balanced', 'right', [first])!;
    expect(second).toMatchObject({ side: 'left', y: 100 });
    const third = placePhoto(wide, 105, bands, bounds, 'right', 'left', [first, second])!;
    expect(third).toMatchObject({ side: 'right', y: 182 });
  });
  it('keeps the entire thumbnail within the scrollable note and reports exhausted space', () => {
    const short = { top: 10, bottom: 100 };
    const left = placePhoto(wide, 99, bands, short, 'left', 'right', [])!;
    expect(left.y).toBe(28);
    const right = placePhoto(wide, 99, bands, short, 'left', 'left', [left])!;
    expect(right.side).toBe('right');
    expect(placePhoto(wide, 99, bands, short, 'balanced', 'left', [left, right])).toBeUndefined();
  });
  it('migrates and bounds the two global display preferences', () => {
    expect(readPreferences({ lines: 'hover' })).toMatchObject({ photoPlacement: 'balanced', photoSize: 144, lines: 'hover' });
    expect(readPreferences({ photoPlacement: 'unsafe', photoSize: Infinity })).toEqual(DEFAULT_PREFERENCES);
    expect(readPreferences({ photoPlacement: 'inline', photoSize: -8 })).toMatchObject({ photoPlacement: 'inline', photoSize: 80 });
    expect(readPreferences({ photoPlacement: 'left', photoSize: 300 })).toMatchObject({ photoPlacement: 'left', photoSize: 240 });
  });
});

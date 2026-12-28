import { describe, expect, it } from 'vitest';
import { placeLabels } from './label-placement.js';

const at = (x: number, y: number, angle = 0) => ({ x, y, angle });

describe('placeLabels', () => {
  it('gives the first label its best spot and moves the second out of the way', () => {
    const placed = placeLabels(
      [
        { id: 'a', text: 'located at', size: 13, spots: [at(0, 0)] },
        { id: 'b', text: 'sent to', size: 13, spots: [at(5, 4), at(0, 60)] },
      ],
      [],
    );
    expect(placed.get('a')).toEqual(at(0, 0));
    expect(placed.get('b')).toEqual(at(0, 60));
  });

  it('leaves a label out when every spot is taken, unless it must be shown', () => {
    const obstacle = [{ x: 0, y: 0, r: 25 }];
    const request = { id: 'a', text: 'owned by', size: 13, spots: [at(0, 0)] };
    expect(placeLabels([request], obstacle).size).toBe(0);
    expect(placeLabels([{ ...request, force: true }], obstacle).get('a')).toEqual(at(0, 0));
  });

  it('takes the angle of the text into account', () => {
    const wide = { id: 'a', text: 'participated in the event', size: 13 };
    const obstacle = [{ x: 0, y: 70, r: 10 }];
    expect(placeLabels([{ ...wide, spots: [at(0, 0, 0)] }], obstacle).size).toBe(1);
    expect(placeLabels([{ ...wide, spots: [at(0, 0, 90)] }], obstacle).size).toBe(0);
  });
});

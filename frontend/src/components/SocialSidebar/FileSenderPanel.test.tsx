import PlayerController from '../../classes/PlayerController';
import { eligibleRecipients } from './FileSenderPanel';

const player = (id: string, x: number, y: number) =>
  new PlayerController(id, id, { x, y, moving: false, rotation: 'front' });

describe('file sharing recipient range', () => {
  const sender = player('sender', 0, 0);
  it('Includes nearby recipients at 96 pixels and excludes the sender', () => {
    const boundary = player('boundary', 96, 0);
    const outside = player('outside', 96.01, 0);
    expect(eligibleRecipients([sender, boundary, outside], sender)).toEqual([boundary]);
  });
  it('Sorts by Euclidean distance without mutating the town list', () => {
    const far = player('far', 70, 70);
    const near = player('near', 0, 10);
    const middle = player('middle', 30, 40);
    const players = [middle, far, near];
    expect(eligibleRecipients(players, sender)).toEqual([near, middle]);
    expect(players).toEqual([middle, far, near]);
  });
});

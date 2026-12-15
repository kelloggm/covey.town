/** @jest-environment jsdom */

import { EventEmitter } from 'events';
import { mockDeep } from 'jest-mock-extended';
import Phaser from 'phaser';
import PlayerController from '../../classes/PlayerController';
import TownController from '../../classes/TownController';
import { DroppedFile } from '../../types/CoveyTownSocket';
import TownGameScene from './TownGameScene';

jest.mock('phaser', () => ({
  Scene: class {},
  Input: { Keyboard: { KeyCodes: {}, JustDown: jest.fn(() => false) } },
  Scenes: { Events: { SHUTDOWN: 'shutdown' } },
}));

jest.mock('./Interactable', () => class {});

const drop: DroppedFile = {
  id: 'drop-1',
  fileID: 'file-1',
  fileName: 'notes.pdf',
  mimeType: 'application/pdf',
  size: 10,
  ownerID: 'owner',
  ownerName: 'Morgan',
  x: 160,
  y: 128,
  droppedAt: 0,
};

function createScene(initialDrops: DroppedFile[] = []) {
  const townEvents = new EventEmitter();
  const town = mockDeep<TownController>({
    players: [],
    paused: false,
    ourPlayer: mockDeep<PlayerController>({ id: 'visitor' }),
  });
  Object.defineProperty(town, 'droppedFiles', { value: initialDrops });
  town.addListener.mockImplementation((event, listener) => {
    townEvents.addListener(event, listener);
    return town;
  });
  town.removeListener.mockImplementation((event, listener) => {
    townEvents.removeListener(event, listener);
    return town;
  });

  const scene = new TownGameScene(town);
  const systems = mockDeep<Phaser.Scene>();
  const map = mockDeep<Phaser.Tilemaps.Tilemap>();
  const layer = mockDeep<Phaser.Tilemaps.TilemapLayer>();
  const player = mockDeep<Phaser.Types.Physics.Arcade.SpriteWithDynamicBody>();
  const sceneEvents = new EventEmitter();
  const keyboard = mockDeep<Phaser.Input.Keyboard.KeyboardPlugin>();
  systems.input.keyboard = keyboard;
  systems.make.tilemap.mockReturnValue(map);
  map.addTilesetImage.mockReturnValue(mockDeep<Phaser.Tilemaps.Tileset>());
  map.createLayer.mockReturnValue(layer);
  map.findObject.mockReturnValue({ x: 0, y: 0 } as Phaser.Types.Tilemaps.TiledObject);
  map.filterObjects.mockReturnValue([]);
  map.createFromObjects.mockReturnValue([]);
  keyboard.createCursorKeys.mockReturnValue(mockDeep<Phaser.Types.Input.Keyboard.CursorKeys>());
  keyboard.addKeys.mockReturnValue({});
  systems.physics.add.sprite.mockReturnValue(player);
  player.setSize.mockReturnValue(player);
  player.setOffset.mockReturnValue(player);
  player.setDepth.mockReturnValue(player);
  player.body.velocity.clone.mockReturnValue(mockDeep<Phaser.Math.Vector2>({ x: 0, y: 0 }));
  player.body.velocity.normalize.mockReturnValue(player.body.velocity);
  player.getBounds.mockReturnValue(mockDeep<Phaser.Geom.Rectangle>());

  systems.add.text.mockImplementation((_x, _y, text) => {
    const object = mockDeep<Phaser.GameObjects.Text>({ text: String(text) });
    object.setOrigin.mockReturnValue(object);
    object.setDepth.mockReturnValue(object);
    object.setScrollFactor.mockReturnValue(object);
    object.setText.mockImplementation(value => {
      object.text = String(value);
      return object;
    });
    return object;
  });

  Object.assign(scene, {
    add: systems.add,
    anims: systems.anims,
    cameras: systems.cameras,
    events: sceneEvents,
    input: systems.input,
    make: systems.make,
    physics: systems.physics,
    tweens: systems.tweens,
  });
  scene.create();

  return {
    scene,
    player,
    town,
    townEvents,
    sceneEvents,
    drawText: systems.add.text,
    tweens: systems.tweens,
    publishDrops: (drops: DroppedFile[]) => townEvents.emit('fileDropsChanged', drops),
  };
}

describe('TownGameScene floor drops', () => {
  it('draws a drop icon when the town reports a new drop and does not duplicate it', () => {
    const { drawText, publishDrops, tweens } = createScene();
    drawText.mockClear();

    publishDrops([drop]);
    publishDrops([drop]);

    expect(drawText).toHaveBeenCalledTimes(2);
    expect(drawText).toHaveBeenCalledWith(drop.x, drop.y, expect.any(String), expect.any(Object));
    const icon = drawText.mock.results[0].value;
    expect(tweens.add).toHaveBeenCalledWith(expect.objectContaining({ targets: icon }));
  });

  it('destroys the icon and its label when the town removes a drop', () => {
    const { drawText, publishDrops, tweens } = createScene([drop]);
    const [icon, label] = drawText.mock.results.slice(-2).map(result => result.value);

    publishDrops([]);

    expect(tweens.killTweensOf).toHaveBeenCalledWith(icon);
    expect(icon.destroy).toHaveBeenCalledTimes(1);
    expect(label.destroy).toHaveBeenCalledTimes(1);
  });

  it('Shows the pickup prompt only within one tile', () => {
    const { scene, player, town, drawText } = createScene([drop]);
    const label = drawText.mock.results[drawText.mock.results.length - 1].value;

    player.x = drop.x + 32;
    player.y = drop.y;
    scene.update();
    expect(label.text).toBe('notes.pdf\nMorgan\n[Space] Pick up');
    expect(town.pickUpFile).not.toHaveBeenCalled();

    player.x += 1;
    scene.update();
    expect(label.text).toBe('notes.pdf\nMorgan');
  });

  it('reports a rejected Space pickup and allows another attempt', async () => {
    const { scene, player, town } = createScene([drop]);
    player.x = drop.x;
    player.y = drop.y;
    const justDown = jest.mocked(Phaser.Input.Keyboard.JustDown);
    justDown.mockReturnValue(true);
    town.pickUpFile.mockRejectedValue(new Error('That file is no longer on the ground'));

    try {
      scene.update();
      scene.update();
      expect(town.pickUpFile).toHaveBeenCalledTimes(1);

      await Promise.resolve();
      await Promise.resolve();
      expect(town.emit).toHaveBeenCalledWith(
        'keyboardPickupFailed',
        'That file is no longer on the ground',
      );

      scene.update();
      expect(town.pickUpFile).toHaveBeenCalledTimes(2);
    } finally {
      justDown.mockReturnValue(false);
    }
  });

  it('stops listening for drop updates when the scene shuts down', () => {
    const { sceneEvents, townEvents } = createScene();
    expect(townEvents.listenerCount('fileDropsChanged')).toBe(1);
    sceneEvents.emit(Phaser.Scenes.Events.SHUTDOWN);
    expect(townEvents.listenerCount('fileDropsChanged')).toBe(0);
  });
});

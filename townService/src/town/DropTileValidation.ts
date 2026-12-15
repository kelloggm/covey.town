import { ITiledMap } from '@jonbell/tiled-map-type-guard';
import { PlayerLocation } from '../types/CoveyTownSocket';

// Match the layers that TownGameScene registers as player colliders.
const collisionLayers = new Set(['Walls', 'On The Walls', 'World', 'Above Player']);
// Written with Claude Code (AI-assisted); transcript available on request
// The high four bits of a Tiled GID are transform flags, not part of the tile ID. GIDs are never
// negative, so the remainder after dividing by 2^28 is the tile ID without those flags.
const TILE_ID_RANGE = 2 ** 28;

export default function createDropTileValidator(
  map: ITiledMap,
): (location: PlayerLocation) => boolean {
  const { tilewidth, tileheight, width, height } = map;
  const collidingTileIDs = new Set<number>();
  for (const tileset of map.tilesets) {
    const { firstgid } = tileset;
    for (const tile of tileset.tiles ?? []) {
      if (
        firstgid !== undefined &&
        tile.properties?.some(property => property.name === 'collides' && property.value === true)
      ) {
        collidingTileIDs.add(firstgid + tile.id);
      }
    }
  }

  const layers = map.layers.flatMap(layer =>
    layer.type === 'tilelayer' && collisionLayers.has(layer.name) && Array.isArray(layer.data)
      ? [{ ...layer, data: layer.data }]
      : [],
  );

  return ({ x, y }) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) {
      return false;
    }
    if (!tilewidth || !tileheight) {
      return true;
    }
    if ((width && x >= width * tilewidth) || (height && y >= height * tileheight)) {
      return false;
    }
    return !layers.some(layer => {
      const column = Math.floor((x - (layer.offsetx ?? 0)) / tilewidth) - (layer.x ?? 0);
      const row = Math.floor((y - (layer.offsety ?? 0)) / tileheight) - (layer.y ?? 0);
      if (column < 0 || column >= layer.width || row < 0 || row >= layer.height) {
        return false;
      }
      return collidingTileIDs.has(layer.data[row * layer.width + column] % TILE_ID_RANGE);
    });
  };
}

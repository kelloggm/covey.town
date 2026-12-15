// AI disclosure: this file was written with the help of Claude (Anthropic). Claude transcripts can
// be provided if necessary.
import { DroppedItem } from '../../types/CoveyTownSocket';

/** Match townService FileDropManager.ts: one tile of 32 pixels, inclusive Euclidean radius. */
export const PICKUP_RADIUS_PX = 32;

/** Maximum active drops per player, matching the limit in the town service. */
export const MAX_DROPS_PER_PLAYER = 3;

type Point = { x: number; y: number };

/** Whether a player standing at `location` is close enough to pick up the drop */
export function isWithinPickupRange(location: Point, drop: Point): boolean {
  return Math.hypot(location.x - drop.x, location.y - drop.y) <= PICKUP_RADIUS_PX;
}

/** The closest dropped file the player can currently pick up, if any */
export function nearestPickableDrop(
  location: Point,
  drops: DroppedItem[],
): DroppedItem | undefined {
  const distance = (drop: DroppedItem) => Math.hypot(location.x - drop.x, location.y - drop.y);
  return drops
    .filter(drop => isWithinPickupRange(location, drop))
    .sort((a, b) => distance(a) - distance(b))[0];
}

/** Shortens a long file name for the label on the ground, keeping the extension visible */
export function shortenFileName(name: string, maxLength = 22): string {
  if (name.length <= maxLength) {
    return name;
  }
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : '';
  return `${name.slice(0, maxLength - extension.length - 1)}…${extension}`;
}

/** The custom label or default name shown for a dropped file or link. */
export function dropName(drop: DroppedItem): string {
  if (drop.label) return drop.label;
  return 'link' in drop ? new URL(drop.link).host : drop.fileName;
}

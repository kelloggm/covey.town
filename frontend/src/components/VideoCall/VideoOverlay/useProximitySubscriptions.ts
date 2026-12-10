import { IAgoraRTCClient, IAgoraRTCRemoteUser } from 'agora-rtc-sdk-ng';
import { useEffect, useRef } from 'react';
import { usePlayersInVideoCall } from '../../../classes/TownController';
import useVideoContext from '../VideoFrontend/hooks/useVideoContext/useVideoContext';

type MediaType = 'audio' | 'video';

// Subscribes or unsubscribes one kind of media for one user. Returns true if it did either.
async function syncMedia(
  room: IAgoraRTCClient,
  user: IAgoraRTCRemoteUser,
  mediaType: MediaType,
  nearby: boolean,
) {
  const published = mediaType === 'audio' ? user.hasAudio : user.hasVideo;
  const subscribed = (mediaType === 'audio' ? user.audioTrack : user.videoTrack) !== undefined;
  try {
    if (nearby && published && !subscribed) {
      await room.subscribe(user, mediaType);
      return true;
    }
    if (!nearby && subscribed) {
      await room.unsubscribe(user, mediaType);
      return true;
    }
  } catch (e) {
    // Usually the user left or unpublished while we were working; the next sync fixes it
    console.warn(`Could not update ${mediaType} subscription for ${user.uid}`, e);
  }
  return false;
}

/*
 * Only receive audio/video from players who are nearby (same rules as nearbyPlayers():
 * distance, or being in the same conversation area). Everyone else is unsubscribed, so
 * their media is never sent to us at all.
 *
 * Subscribing takes a moment, and the nearby list can change several times while we walk.
 * So only one sync runs at a time: if something changes mid-sync, we mark it "dirty" and
 * the running sync goes around again with the latest values when it finishes.
 */
export default function useProximitySubscriptions() {
  const { room, remoteUsers, refreshRemoteUsers } = useVideoContext();
  const nearbyPlayers = usePlayersInVideoCall();

  // The latest values, readable from inside a sync that started with older ones
  const latestRef = useRef({ room, remoteUsers, nearbyPlayers, refreshRemoteUsers });
  latestRef.current = { room, remoteUsers, nearbyPlayers, refreshRemoteUsers };

  const busyRef = useRef(false);
  const dirtyRef = useRef(false);

  useEffect(() => {
    dirtyRef.current = true;
    if (busyRef.current) return; // The running sync will pick up the change

    const run = async () => {
      busyRef.current = true;
      try {
        while (dirtyRef.current) {
          dirtyRef.current = false;
          const latest = latestRef.current;
          if (!latest.room) break;

          const nearbyIds = new Set(latest.nearbyPlayers.map(player => player.id));
          let changed = false;
          for (const user of latest.remoteUsers) {
            const nearby = nearbyIds.has(String(user.uid));
            const audioChanged = await syncMedia(latest.room, user, 'audio', nearby);
            const videoChanged = await syncMedia(latest.room, user, 'video', nearby);
            if (audioChanged || videoChanged) changed = true;
          }
          // Always refresh after a change, so React shows the new tracks
          if (changed) latest.refreshRemoteUsers();
        }
      } finally {
        busyRef.current = false;
      }
    };
    run();
  }, [room, remoteUsers, nearbyPlayers, refreshRemoteUsers]);
}

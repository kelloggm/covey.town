import { useMemo, useRef } from 'react';
import { IAgoraRTCRemoteUser } from 'agora-rtc-sdk-ng';
import { VideoParticipant } from '../../types';
import useVideoContext from '../useVideoContext/useVideoContext';

export type ParticipantWithSlot = {
  participant: VideoParticipant;
  slot: number;
};

function toParticipant(user: IAgoraRTCRemoteUser): VideoParticipant {
  return {
    identity: String(user.uid),
    isLocal: false,
    audioTrack: user.audioTrack,
    videoTrack: user.videoTrack,
    hasAudio: user.hasAudio,
    hasVideo: user.hasVideo,
  };
}

/*
 * The remote participants in the call, each with a stable "slot" number used by the grid layout.
 * Slot 0 is reserved for the local participant. A participant keeps their slot for as long as
 * they stay in the call; when someone leaves, their slot is reused by the next person to join.
 */
export default function useParticipants(): ParticipantWithSlot[] {
  const { remoteUsers } = useVideoContext();
  const slotsRef = useRef(new Map<string, number>());

  return useMemo(() => {
    const slots = slotsRef.current;
    const presentIDs = new Set(remoteUsers.map(user => String(user.uid)));

    // Free the slots of anyone who left
    Array.from(slots.keys()).forEach(identity => {
      if (!presentIDs.has(identity)) {
        slots.delete(identity);
      }
    });

    // Give newcomers the lowest free slot, starting at 1
    remoteUsers.forEach(user => {
      const identity = String(user.uid);
      if (!slots.has(identity)) {
        const taken = new Set(slots.values());
        let slot = 1;
        while (taken.has(slot)) {
          slot++;
        }
        slots.set(identity, slot);
      }
    });

    return remoteUsers.map(user => ({
      participant: toParticipant(user),
      slot: slots.get(String(user.uid)) as number,
    }));
  }, [remoteUsers]);
}

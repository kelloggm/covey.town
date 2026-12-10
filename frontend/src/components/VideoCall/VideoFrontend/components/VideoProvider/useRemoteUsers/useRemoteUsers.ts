import { IAgoraRTCClient, IAgoraRTCRemoteUser } from 'agora-rtc-sdk-ng';
import { useCallback, useEffect, useState } from 'react';

/*
 * Keeps React state in sync with the Agora client's list of remote users.
 *
 * Agora mutates its remote user objects in place (for example, user.videoTrack is filled in
 * by client.subscribe()), so React would not notice those changes by itself. This hook copies
 * client.remoteUsers into state whenever a relevant client event fires.
 *
 * client.subscribe() / client.unsubscribe() do NOT fire an event when they finish, so code
 * that subscribes (the proximity subscriptions) must call refreshRemoteUsers() afterwards.
 */
export default function useRemoteUsers(room: IAgoraRTCClient | null) {
  const [remoteUsers, setRemoteUsers] = useState<IAgoraRTCRemoteUser[]>([]);

  const refreshRemoteUsers = useCallback(() => {
    setRemoteUsers(room ? [...room.remoteUsers] : []);
  }, [room]);

  useEffect(() => {
    refreshRemoteUsers();
    if (!room) {
      return;
    }
    const events = ['user-joined', 'user-left', 'user-published', 'user-unpublished'];
    events.forEach(event => room.on(event, refreshRemoteUsers));
    return () => {
      events.forEach(event => room.off(event, refreshRemoteUsers));
    };
  }, [room, refreshRemoteUsers]);

  return { remoteUsers, refreshRemoteUsers };
}

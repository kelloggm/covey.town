import { ConnectionState } from 'agora-rtc-sdk-ng';
import { useEffect, useState } from 'react';
import useVideoContext from '../useVideoContext/useVideoContext';

type RoomStateType = 'disconnected' | 'connected' | 'reconnecting';

/** Collapse Agora's five connection states into the three the UI cares about */
function toRoomState(state: ConnectionState): RoomStateType {
  if (state === 'CONNECTED') return 'connected';
  if (state === 'RECONNECTING') return 'reconnecting';
  return 'disconnected';
}

export default function useRoomState() {
  const { room } = useVideoContext();
  const [state, setState] = useState<RoomStateType>('disconnected');

  useEffect(() => {
    if (!room) {
      setState('disconnected');
      return;
    }
    setState(toRoomState(room.connectionState));
    const handleStateChange = (curState: ConnectionState) => setState(toRoomState(curState));
    room.on('connection-state-change', handleStateChange);
    return () => {
      room.off('connection-state-change', handleStateChange);
    };
  }, [room]);

  return state;
}

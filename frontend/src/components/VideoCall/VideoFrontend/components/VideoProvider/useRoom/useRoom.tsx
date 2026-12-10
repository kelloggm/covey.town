import AgoraRTC, { ConnectionState, IAgoraRTCClient, ILocalTrack } from 'agora-rtc-sdk-ng';
import { useCallback, useRef, useState } from 'react';
import { Callback } from '../../../types';
import { isMobile } from '../../../utils';

const APP_ID = process.env.NEXT_PUBLIC_AGORA_APP_ID ?? '';

export default function useRoom(localTracks: ILocalTrack[], onError: Callback) {
  const clientRef = useRef<IAgoraRTCClient | null>(null);
  if (!clientRef.current) {
    clientRef.current = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
  }
  const client = clientRef.current;

  const [room, setRoom] = useState<IAgoraRTCClient | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  const connect = useCallback(
    async (token: string, channel: string, uid: string) => {
      setIsConnecting(true);
      try {
        if (token === 'missing') {
          throw new Error('Video is not configured on the server (Agora credentials are missing).');
        }
        await client.join(APP_ID, channel, token, uid);
        // Send our mic and camera (acquired on the pre-join screen) to the channel
        if (localTracks.length > 0) {
          await client.publish(localTracks);
        }
        setRoom(client);

        const leave = () => {
          client.leave();
        };

        const handleStateChange = (curState: ConnectionState) => {
          if (curState === 'DISCONNECTED') {
            setRoom(null);
            client.off('connection-state-change', handleStateChange);
            window.removeEventListener('beforeunload', leave);
            if (isMobile) {
              window.removeEventListener('pagehide', leave);
            }
          }
        };
        client.on('connection-state-change', handleStateChange);

        window.addEventListener('beforeunload', leave);
        if (isMobile) {
          window.addEventListener('pagehide', leave);
        }
      } catch (error) {
        onError(error as Error);
      } finally {
        setIsConnecting(false);
      }
    },
    [client, localTracks, onError],
  );

  return { room, isConnecting, connect };
}

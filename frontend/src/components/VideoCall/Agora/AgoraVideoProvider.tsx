// Written with Claude Code (AI-assisted); transcript available on request
import AgoraRTC, {
  ConnectionState,
  IAgoraRTCClient,
  IAgoraRTCRemoteUser,
  ICameraVideoTrack,
  ILocalVideoTrack,
  IMicrophoneAudioTrack,
  NetworkQuality,
} from 'agora-rtc-sdk-ng';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

/** The token the townService sends when Agora isn't configured; video is then turned off */
export const MISSING_VIDEO_TOKEN = 'missing';

/** Where this player's own network quality is kept in networkQuality */
export const LOCAL_NETWORK_KEY = 'local';

/** Agora's own logs at warning level and above, so the console isn't flooded */
const AGORA_LOG_LEVEL_WARNING = 2;

/**
 * Where the video call is: 'unavailable' means video is turned off for this town (no Agora
 * configuration), so the town still works without it.
 */
export type VideoConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'unavailable';

export interface AgoraVideoContextType {
  /** Current connection state for the video channel. */
  connectionState: VideoConnectionState;
  /** The video this player is sending: their camera, or their screen while sharing it */
  localVideoTrack?: ILocalVideoTrack;
  /** Everyone else in the town's channel. Only nearby players are shown (see VideoGrid). */
  remoteUsers: IAgoraRTCRemoteUser[];
  /** Whether the local microphone is sending audio. */
  isAudioEnabled: boolean;
  /** Whether the local camera is sending video. */
  isVideoEnabled: boolean;
  /** Whether the local player is sharing their screen. */
  isSharingScreen: boolean;
  /** Why the camera or microphone couldn't be used, if they couldn't */
  mediaError?: Error;
  /** The cameras and microphones the player can switch between during the call */
  cameras: MediaDeviceInfo[];
  /** Microphones the player can select during the call. */
  microphones: MediaDeviceInfo[];
  /** The device IDs of the camera and microphone in use */
  cameraID?: string;
  /** Identifier of the microphone selected for the call. */
  microphoneID?: string;
  /** Switches the call to another camera, without leaving it */
  selectCamera(deviceID: string): Promise<void>;
  /** Switches the call to another microphone, without leaving it */
  selectMicrophone(deviceID: string): Promise<void>;
  /** The speakers other players can be heard through. Empty where the browser can't choose. */
  speakers: MediaDeviceInfo[];
  /** The speaker chosen in this call, if any (otherwise the system default is used) */
  speakerID?: string;
  /** Plays other players' audio through another speaker */
  selectSpeaker(deviceID: string): Promise<void>;
  /** This player's microphone, for their own audio-level meter */
  localAudioTrack?: IMicrophoneAudioTrack;
  /**
   * How well each player's connection is sending, on Agora's scale (0 unknown, 1 excellent to 5
   * very bad, 6 down), keyed by user account; this player's own is under LOCAL_NETWORK_KEY
   */
  networkQuality: Record<string, number>;
  /**
   * Joins the town's video channel and starts sending this player's camera and microphone
   *
   * @param token the token from the townService (providerVideoToken)
   * @param channel the town's ID
   * @param userAccount this player's ID, which other players use to match video to players
   */
  connect(token: string, channel: string, userAccount: string): Promise<void>;
  /** Leaves the video channel and stops the camera and microphone */
  leave(): Promise<void>;
  /** Leaves the video channel and then the town (the Disconnect button) */
  disconnect(): Promise<void>;
  /** Toggles the local microphone. */
  toggleAudio(): Promise<void>;
  /** Toggles the local camera. */
  toggleVideo(): Promise<void>;
  /** Starts or stops sharing the local screen. */
  toggleScreenShare(): Promise<void>;
}

const videoContext = createContext<AgoraVideoContextType | null>(null);

function toConnectionState(state: ConnectionState): VideoConnectionState {
  switch (state) {
    case 'CONNECTED':
      return 'connected';
    case 'CONNECTING':
      return 'connecting';
    case 'RECONNECTING':
      return 'reconnecting';
    default:
      return 'disconnected';
  }
}

/** Creates a local track, keeping the error instead of failing the whole join */
async function tryCreate<T>(create: () => Promise<T>): Promise<T | Error> {
  try {
    return await create();
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
}

interface AgoraVideoProviderProps {
  /** Called when the player leaves with the Disconnect button, so the app can leave the town */
  onDisconnect?: () => void;
  /** Components that consume the Agora video context. */
  children: React.ReactNode;
}

/**
 * Provides the video call for the current town, using Agora. Each town is one Agora channel, and
 * each player joins it with their player ID as their user account.
 */
export function AgoraVideoProvider({ onDisconnect, children }: AgoraVideoProviderProps) {
  const [client] = useState<IAgoraRTCClient>(() => {
    AgoraRTC.setLogLevel(AGORA_LOG_LEVEL_WARNING);
    return AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
  });
  const [connectionState, setConnectionState] = useState<VideoConnectionState>('disconnected');
  const [remoteUsers, setRemoteUsers] = useState<IAgoraRTCRemoteUser[]>([]);
  const [microphone, setMicrophone] = useState<IMicrophoneAudioTrack>();
  const [camera, setCamera] = useState<ICameraVideoTrack>();
  const [screen, setScreen] = useState<ILocalVideoTrack>();
  const [isAudioEnabled, setIsAudioEnabled] = useState(false);
  const [isVideoEnabled, setIsVideoEnabled] = useState(false);
  const [mediaError, setMediaError] = useState<Error>();
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [cameraID, setCameraID] = useState<string>();
  const [microphoneID, setMicrophoneID] = useState<string>();
  const [speakers, setSpeakers] = useState<MediaDeviceInfo[]>([]);
  const [speakerID, setSpeakerID] = useState<string>();
  const [networkQuality, setNetworkQuality] = useState<Record<string, number>>({});
  // The latest tracks, for event handlers and cleanup that outlive a render
  const tracks = useRef<{
    microphone?: IMicrophoneAudioTrack;
    camera?: ICameraVideoTrack;
    screen?: ILocalVideoTrack;
  }>({});
  tracks.current = { microphone, camera, screen };

  useEffect(() => {
    const refreshUsers = () => setRemoteUsers([...client.remoteUsers]);
    const onPublished = async (user: IAgoraRTCRemoteUser, mediaType: string) => {
      if (mediaType === 'audio' || mediaType === 'video') {
        await client.subscribe(user, mediaType);
      }
      refreshUsers();
    };
    const onStateChange = (state: ConnectionState) => setConnectionState(toConnectionState(state));
    // Agora reports this every 2 seconds while in a channel; others' quality comes with it
    const onNetworkQuality = (stats: NetworkQuality) => {
      const qualities: Record<string, number> = {
        [LOCAL_NETWORK_KEY]: stats.uplinkNetworkQuality,
      };
      Object.entries(client.getRemoteNetworkQuality()).forEach(([uid, quality]) => {
        qualities[uid] = quality.uplinkNetworkQuality;
      });
      setNetworkQuality(qualities);
    };
    client.on('user-published', onPublished);
    client.on('user-unpublished', refreshUsers);
    client.on('user-joined', refreshUsers);
    client.on('user-left', refreshUsers);
    client.on('connection-state-change', onStateChange);
    client.on('network-quality', onNetworkQuality);
    return () => {
      client.off('user-published', onPublished);
      client.off('user-unpublished', refreshUsers);
      client.off('user-joined', refreshUsers);
      client.off('user-left', refreshUsers);
      client.off('connection-state-change', onStateChange);
      client.off('network-quality', onNetworkQuality);
    };
  }, [client]);

  const refreshDevices = useCallback(async () => {
    try {
      // Permission was already asked for when the tracks were made, so device names are known
      const [foundCameras, foundMicrophones] = await Promise.all([
        AgoraRTC.getCameras(true),
        AgoraRTC.getMicrophones(true),
      ]);
      setCameras(foundCameras);
      setMicrophones(foundMicrophones);
    } catch {
      // Without device access there is nothing to choose between
      setCameras([]);
      setMicrophones([]);
    }
    try {
      setSpeakers(await AgoraRTC.getPlaybackDevices(true));
    } catch {
      // Some browsers (Safari, Firefox) can't choose a speaker; the system default is used
      setSpeakers([]);
    }
  }, []);

  // Keep the device lists current when a camera or microphone is plugged in or removed
  useEffect(() => {
    AgoraRTC.onCameraChanged = () => {
      refreshDevices();
    };
    AgoraRTC.onMicrophoneChanged = () => {
      refreshDevices();
    };
    AgoraRTC.onPlaybackDeviceChanged = () => {
      refreshDevices();
    };
    return () => {
      AgoraRTC.onCameraChanged = undefined;
      AgoraRTC.onMicrophoneChanged = undefined;
      AgoraRTC.onPlaybackDeviceChanged = undefined;
    };
  }, [refreshDevices]);

  const connect = useCallback(
    async (token: string, channel: string, userAccount: string) => {
      const appID = process.env.NEXT_PUBLIC_AGORA_APP_ID;
      if (!appID || token === MISSING_VIDEO_TOKEN) {
        setConnectionState('unavailable');
        return;
      }
      await client.join(appID, channel, token, userAccount);
      const [newMicrophone, newCamera] = await Promise.all([
        tryCreate(() => AgoraRTC.createMicrophoneAudioTrack()),
        tryCreate(() => AgoraRTC.createCameraVideoTrack()),
      ]);
      const created = [newMicrophone, newCamera].filter(
        (track): track is IMicrophoneAudioTrack | ICameraVideoTrack => !(track instanceof Error),
      );
      const failure = [newMicrophone, newCamera].find(track => track instanceof Error);
      setMediaError(failure instanceof Error ? failure : undefined);
      if (created.length > 0) {
        await client.publish(created);
      }
      setMicrophone(newMicrophone instanceof Error ? undefined : newMicrophone);
      setCamera(newCamera instanceof Error ? undefined : newCamera);
      setIsAudioEnabled(!(newMicrophone instanceof Error));
      setIsVideoEnabled(!(newCamera instanceof Error));
      setMicrophoneID(
        newMicrophone instanceof Error
          ? undefined
          : newMicrophone.getMediaStreamTrack().getSettings().deviceId,
      );
      setCameraID(
        newCamera instanceof Error
          ? undefined
          : newCamera.getMediaStreamTrack().getSettings().deviceId,
      );
      await refreshDevices();
    },
    [client, refreshDevices],
  );

  const selectCamera = useCallback(
    async (deviceID: string) => {
      if (!camera) return;
      await camera.setDevice(deviceID);
      setCameraID(deviceID);
    },
    [camera],
  );

  const selectMicrophone = useCallback(
    async (deviceID: string) => {
      if (!microphone) return;
      await microphone.setDevice(deviceID);
      setMicrophoneID(deviceID);
    },
    [microphone],
  );

  const selectSpeaker = useCallback(
    async (deviceID: string) => {
      // Players heard from now on use it too: VideoTile applies speakerID when it starts audio
      setSpeakerID(deviceID);
      await Promise.all(
        client.remoteUsers.map(user => user.audioTrack?.setPlaybackDevice(deviceID)),
      );
    },
    [client],
  );

  const leave = useCallback(async () => {
    Object.values(tracks.current).forEach(track => track?.close());
    setMicrophone(undefined);
    setCamera(undefined);
    setScreen(undefined);
    setIsAudioEnabled(false);
    setIsVideoEnabled(false);
    setRemoteUsers([]);
    setNetworkQuality({});
    if (client.connectionState !== 'DISCONNECTED') {
      await client.leave();
    }
    setConnectionState(state => (state === 'unavailable' ? state : 'disconnected'));
  }, [client]);

  const disconnect = useCallback(async () => {
    await leave();
    onDisconnect?.();
  }, [leave, onDisconnect]);

  // Leave the channel if the app stops showing video, for example when the player leaves the town
  useEffect(
    () => () => {
      leave();
    },
    [leave],
  );

  const toggleAudio = useCallback(async () => {
    if (!microphone) return;
    // Disabling a published track also stops sending it, and enabling sends it again
    await microphone.setEnabled(!isAudioEnabled);
    setIsAudioEnabled(!isAudioEnabled);
  }, [microphone, isAudioEnabled]);

  const toggleVideo = useCallback(async () => {
    if (!camera || screen) return;
    await camera.setEnabled(!isVideoEnabled);
    setIsVideoEnabled(!isVideoEnabled);
  }, [camera, screen, isVideoEnabled]);

  const stopScreenShare = useCallback(async () => {
    const { screen: sharing, camera: ownCamera } = tracks.current;
    if (!sharing) return;
    await client.unpublish(sharing);
    sharing.close();
    setScreen(undefined);
    if (ownCamera?.enabled) {
      await client.publish(ownCamera);
    }
  }, [client]);

  const toggleScreenShare = useCallback(async () => {
    if (screen) {
      await stopScreenShare();
      return;
    }
    let sharing: ILocalVideoTrack;
    try {
      sharing = await AgoraRTC.createScreenVideoTrack({}, 'disable');
    } catch {
      // The player closed the browser's screen picker without choosing anything
      return;
    }
    // A client sends one video track at a time, so the screen takes the camera's place
    if (camera?.enabled) {
      await client.unpublish(camera);
    }
    await client.publish(sharing);
    // The browser's own "Stop sharing" button ends the track without going through this app
    sharing.on('track-ended', () => {
      stopScreenShare();
    });
    setScreen(sharing);
  }, [client, camera, screen, stopScreenShare]);

  const value = useMemo<AgoraVideoContextType>(
    () => ({
      connectionState,
      localVideoTrack: screen ?? (isVideoEnabled ? camera : undefined),
      remoteUsers,
      isAudioEnabled,
      isVideoEnabled,
      isSharingScreen: screen !== undefined,
      mediaError,
      cameras,
      microphones,
      cameraID,
      microphoneID,
      selectCamera,
      selectMicrophone,
      speakers,
      speakerID,
      selectSpeaker,
      localAudioTrack: microphone,
      networkQuality,
      connect,
      leave,
      disconnect,
      toggleAudio,
      toggleVideo,
      toggleScreenShare,
    }),
    [
      connectionState,
      screen,
      camera,
      remoteUsers,
      isAudioEnabled,
      isVideoEnabled,
      mediaError,
      cameras,
      microphones,
      cameraID,
      microphoneID,
      selectCamera,
      selectMicrophone,
      speakers,
      speakerID,
      selectSpeaker,
      microphone,
      networkQuality,
      connect,
      leave,
      disconnect,
      toggleAudio,
      toggleVideo,
      toggleScreenShare,
    ],
  );

  return <videoContext.Provider value={value}>{children}</videoContext.Provider>;
}

/** The current town's video call. Must be used inside an AgoraVideoProvider. */
export function useAgoraVideo(): AgoraVideoContextType {
  const context = useContext(videoContext);
  if (!context) {
    throw new Error('useAgoraVideo must be used inside an AgoraVideoProvider');
  }
  return context;
}

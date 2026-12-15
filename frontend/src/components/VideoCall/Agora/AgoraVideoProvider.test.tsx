// Written with Claude Code (AI-assisted); transcript available on request
import { act, renderHook } from '@testing-library/react-hooks';
import AgoraRTC from 'agora-rtc-sdk-ng';
import React from 'react';
import {
  AgoraVideoProvider,
  LOCAL_NETWORK_KEY,
  MISSING_VIDEO_TOKEN,
  useAgoraVideo,
} from './AgoraVideoProvider';

type Listener = (...args: unknown[]) => unknown;

function fakeTrack(deviceId = 'default') {
  const listeners: Record<string, Listener> = {};
  const track = {
    enabled: true,
    setEnabled: jest.fn(async (enabled: boolean) => {
      track.enabled = enabled;
    }),
    setDevice: jest.fn(async () => {}),
    getMediaStreamTrack: () => ({ getSettings: () => ({ deviceId }) }),
    close: jest.fn(),
    on: jest.fn((event: string, listener: Listener) => {
      listeners[event] = listener;
    }),
    listeners,
  };
  return track;
}

const mockClient = {
  connectionState: 'DISCONNECTED',
  remoteUsers: [] as unknown[],
  listeners: {} as Record<string, Listener>,
  on: jest.fn((event: string, listener: Listener) => {
    mockClient.listeners[event] = listener;
  }),
  off: jest.fn(),
  join: jest.fn(async () => {
    mockClient.connectionState = 'CONNECTED';
  }),
  leave: jest.fn(async () => {
    mockClient.connectionState = 'DISCONNECTED';
  }),
  publish: jest.fn(async () => {}),
  unpublish: jest.fn(async () => {}),
  subscribe: jest.fn(async () => {}),
  getRemoteNetworkQuality: jest.fn(() => ({})),
};
let mockMicrophone = fakeTrack();
let mockCamera = fakeTrack();
let mockScreen = fakeTrack();

jest.mock('agora-rtc-sdk-ng', () => ({
  __esModule: true,
  default: {
    setLogLevel: jest.fn(),
    createClient: () => mockClient,
    createMicrophoneAudioTrack: jest.fn(async () => mockMicrophone),
    createCameraVideoTrack: jest.fn(async () => mockCamera),
    createScreenVideoTrack: jest.fn(async () => mockScreen),
    getCameras: jest.fn(async () => [
      { deviceId: 'built-in-camera', label: 'Built-in Camera' },
      { deviceId: 'usb-camera', label: 'USB Camera' },
    ]),
    getMicrophones: jest.fn(async () => [{ deviceId: 'built-in-mic', label: 'Built-in Mic' }]),
    getPlaybackDevices: jest.fn(async () => [{ deviceId: 'headphones', label: 'Headphones' }]),
  },
}));

describe('AgoraVideoProvider', () => {
  const onDisconnect = jest.fn();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <AgoraVideoProvider onDisconnect={onDisconnect}>{children}</AgoraVideoProvider>
  );
  const originalAppID = process.env.NEXT_PUBLIC_AGORA_APP_ID;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_AGORA_APP_ID = 'app-id';
    mockClient.connectionState = 'DISCONNECTED';
    mockClient.remoteUsers = [];
    mockClient.listeners = {};
    mockMicrophone = fakeTrack('built-in-mic');
    mockCamera = fakeTrack('built-in-camera');
    mockScreen = fakeTrack();
    jest.clearAllMocks();
  });
  afterAll(() => {
    process.env.NEXT_PUBLIC_AGORA_APP_ID = originalAppID;
  });

  async function connected() {
    const hook = renderHook(() => useAgoraVideo(), { wrapper });
    await act(() => hook.result.current.connect('token', 'town1', 'player1'));
    return hook;
  }

  it('joins the town channel as the player and sends their camera and microphone', async () => {
    const { result } = await connected();
    expect(mockClient.join).toHaveBeenCalledWith('app-id', 'town1', 'token', 'player1');
    expect(mockClient.publish).toHaveBeenCalledWith([mockMicrophone, mockCamera]);
    expect(result.current.isAudioEnabled).toBe(true);
    expect(result.current.isVideoEnabled).toBe(true);
    expect(result.current.localVideoTrack).toBe(mockCamera);
  });

  it.each([
    ['the townService has no Agora token', MISSING_VIDEO_TOKEN, 'app-id'],
    ['the frontend has no Agora App ID', 'token', ''],
  ])('turns video off without joining when %s', async (_reason, token, appID) => {
    process.env.NEXT_PUBLIC_AGORA_APP_ID = appID;
    const { result } = renderHook(() => useAgoraVideo(), { wrapper });
    await act(() => result.current.connect(token, 'town1', 'player1'));
    expect(mockClient.join).not.toHaveBeenCalled();
    expect(result.current.connectionState).toBe('unavailable');
  });

  it('still joins with the microphone when the camera is refused, and reports why', async () => {
    const refused = new Error('Permission denied');
    (AgoraRTC.createCameraVideoTrack as jest.Mock).mockRejectedValueOnce(refused);
    const { result } = await connected();
    expect(mockClient.publish).toHaveBeenCalledWith([mockMicrophone]);
    expect(result.current.isVideoEnabled).toBe(false);
    expect(result.current.mediaError).toBe(refused);
  });

  it('lists the cameras and microphones, and switches between them mid-call', async () => {
    const { result } = await connected();
    expect(result.current.cameras.map(device => device.deviceId)).toEqual([
      'built-in-camera',
      'usb-camera',
    ]);
    expect(result.current.microphones).toHaveLength(1);
    expect(result.current.cameraID).toBe('built-in-camera');
    expect(result.current.microphoneID).toBe('built-in-mic');
    await act(() => result.current.selectCamera('usb-camera'));
    expect(mockCamera.setDevice).toHaveBeenCalledWith('usb-camera');
    expect(result.current.cameraID).toBe('usb-camera');
    await act(() => result.current.selectMicrophone('built-in-mic'));
    expect(mockMicrophone.setDevice).toHaveBeenCalledWith('built-in-mic');
    expect(mockClient.leave).not.toHaveBeenCalled();
  });

  it('lists speakers and plays everyone already heard through the chosen one', async () => {
    const { result } = await connected();
    expect(result.current.speakers.map(device => device.deviceId)).toEqual(['headphones']);
    const voice = { setPlaybackDevice: jest.fn(async () => {}) };
    mockClient.remoteUsers = [{ uid: 'player2', audioTrack: voice }];
    await act(() => result.current.selectSpeaker('headphones'));
    expect(voice.setPlaybackDevice).toHaveBeenCalledWith('headphones');
    expect(result.current.speakerID).toBe('headphones');
  });

  it('keeps going without speaker choices where the browser has none', async () => {
    (AgoraRTC.getPlaybackDevices as jest.Mock).mockRejectedValueOnce(new Error('unsupported'));
    const { result } = await connected();
    expect(result.current.speakers).toEqual([]);
    expect(result.current.cameras).toHaveLength(2);
  });

  it('Reports local and remote network quality and clears it on leaving', async () => {
    const { result } = await connected();
    mockClient.getRemoteNetworkQuality.mockReturnValue({
      player2: { uplinkNetworkQuality: 4, downlinkNetworkQuality: 1 },
    });
    act(() => {
      mockClient.listeners['network-quality']({
        uplinkNetworkQuality: 1,
        downlinkNetworkQuality: 2,
      });
    });
    expect(result.current.networkQuality).toEqual({ [LOCAL_NETWORK_KEY]: 1, player2: 4 });
    await act(() => result.current.leave());
    expect(result.current.networkQuality).toEqual({});
  });

  it('gives the microphone track for the audio-level meter', async () => {
    const { result } = await connected();
    expect(result.current.localAudioTrack).toBe(mockMicrophone);
  });

  it('refreshes the device lists when a device is plugged in', async () => {
    await connected();
    (AgoraRTC.getCameras as jest.Mock).mockClear();
    await act(async () => {
      AgoraRTC.onCameraChanged?.({} as never);
    });
    expect(AgoraRTC.getCameras).toHaveBeenCalled();
  });

  it('mutes and unmutes the microphone and turns the camera off and on', async () => {
    const { result } = await connected();
    await act(() => result.current.toggleAudio());
    expect(mockMicrophone.setEnabled).toHaveBeenLastCalledWith(false);
    expect(result.current.isAudioEnabled).toBe(false);
    await act(() => result.current.toggleAudio());
    expect(mockMicrophone.setEnabled).toHaveBeenLastCalledWith(true);
    await act(() => result.current.toggleVideo());
    expect(mockCamera.setEnabled).toHaveBeenLastCalledWith(false);
    expect(result.current.localVideoTrack).toBeUndefined();
  });

  it('subscribes to other players as they publish and tracks who is in the channel', async () => {
    const { result } = await connected();
    const other = { uid: 'player2' };
    mockClient.remoteUsers = [other];
    await act(async () => {
      await mockClient.listeners['user-published'](other, 'video');
    });
    expect(mockClient.subscribe).toHaveBeenCalledWith(other, 'video');
    expect(result.current.remoteUsers).toEqual([other]);
    mockClient.remoteUsers = [];
    act(() => {
      mockClient.listeners['user-left'](other, 'Quit');
    });
    expect(result.current.remoteUsers).toEqual([]);
  });

  it('reports the connection state, including reconnecting', async () => {
    const { result } = await connected();
    act(() => {
      mockClient.listeners['connection-state-change']('RECONNECTING', 'CONNECTED');
    });
    expect(result.current.connectionState).toBe('reconnecting');
  });

  it('sends the screen instead of the camera while sharing, and switches back', async () => {
    const { result } = await connected();
    await act(() => result.current.toggleScreenShare());
    expect(mockClient.unpublish).toHaveBeenCalledWith(mockCamera);
    expect(mockClient.publish).toHaveBeenLastCalledWith(mockScreen);
    expect(result.current.isSharingScreen).toBe(true);
    expect(result.current.localVideoTrack).toBe(mockScreen);
    await act(() => result.current.toggleScreenShare());
    expect(mockScreen.close).toHaveBeenCalled();
    expect(mockClient.publish).toHaveBeenLastCalledWith(mockCamera);
    expect(result.current.isSharingScreen).toBe(false);
  });

  it('stops sharing when the browser stop button ends the screen track', async () => {
    const { result } = await connected();
    await act(() => result.current.toggleScreenShare());
    await act(async () => {
      await mockScreen.listeners['track-ended']();
    });
    expect(result.current.isSharingScreen).toBe(false);
  });

  it('does nothing if the player closes the screen picker without choosing', async () => {
    (AgoraRTC.createScreenVideoTrack as jest.Mock).mockRejectedValueOnce(new Error('canceled'));
    const { result } = await connected();
    await act(() => result.current.toggleScreenShare());
    expect(mockClient.unpublish).not.toHaveBeenCalled();
    expect(result.current.isSharingScreen).toBe(false);
  });

  it('Stops devices and leaves the town on disconnect', async () => {
    const { result } = await connected();
    await act(() => result.current.leave());
    expect(mockMicrophone.close).toHaveBeenCalled();
    expect(mockCamera.close).toHaveBeenCalled();
    expect(mockClient.leave).toHaveBeenCalled();
    expect(onDisconnect).not.toHaveBeenCalled();
    await act(() => result.current.connect('token', 'town1', 'player1'));
    await act(() => result.current.disconnect());
    expect(onDisconnect).toHaveBeenCalled();
  });

  it('can only be used inside the provider', () => {
    const { result } = renderHook(() => useAgoraVideo());
    expect(result.error?.message).toMatch('AgoraVideoProvider');
  });
});

import AgoraRTC, { DeviceInfo, ICameraVideoTrack, IMicrophoneAudioTrack } from 'agora-rtc-sdk-ng';
import { useEffect } from 'react';

/*
 * If a user has published an audio track from an external audio input device and
 * disconnects the device, the published audio track will be stopped and the user
 * will no longer be heard by other participants.
 *
 * To prevent this issue, this hook will re-acquire a mediaStreamTrack from the system's
 * default audio device when it detects that the published audio device has been disconnected.
 */

export default function useRestartAudioTrackOnDeviceChange(
  localTracks: (IMicrophoneAudioTrack | ICameraVideoTrack)[],
) {
  const audioTrack = localTracks.find(t => t.trackMediaType === 'audio') as
    | IMicrophoneAudioTrack
    | undefined;

  useEffect(() => {
    const handleDeviceChange = async (info: DeviceInfo) => {
      if (
        audioTrack &&
        info.state === 'INACTIVE' &&
        info.device.label === audioTrack.getTrackLabel()
      ) {
        const mics = await AgoraRTC.getMicrophones();
        if (mics.length > 0) {
          await audioTrack.setDevice(mics[0].deviceId);
        }
      }
    };

    AgoraRTC.on('microphone-changed', handleDeviceChange);

    return () => {
      AgoraRTC.off('microphone-changed', handleDeviceChange);
    };
  }, [audioTrack]);
}

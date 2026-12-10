import { SELECTED_AUDIO_INPUT_KEY, SELECTED_VIDEO_INPUT_KEY } from '../../../constants';
import { getDeviceInfo, isPermissionDenied } from '../../../utils';
import { useCallback, useState } from 'react';
import AgoraRTC, {
  CameraVideoTrackInitConfig,
  ICameraVideoTrack,
  IMicrophoneAudioTrack,
} from 'agora-rtc-sdk-ng';

const videoEncoderConfig = { width: 1280, height: 720, frameRate: 24 };

export default function useLocalTracks() {
  const [audioTrack, setAudioTrack] = useState<IMicrophoneAudioTrack>();
  const [videoTrack, setVideoTrack] = useState<ICameraVideoTrack>();
  const [isAcquiringLocalTracks, setIsAcquiringLocalTracks] = useState(false);

  const getLocalAudioTrack = useCallback(async (deviceId?: string) => {
    const newTrack = await AgoraRTC.createMicrophoneAudioTrack(
      deviceId ? { microphoneId: deviceId } : {},
    );
    setAudioTrack(newTrack);
    return newTrack;
  }, []);

  const getLocalVideoTrack = useCallback(async () => {
    const selectedVideoDeviceId = window.localStorage.getItem(SELECTED_VIDEO_INPUT_KEY);

    const { videoInputDevices } = await getDeviceInfo();

    const hasSelectedVideoDevice = videoInputDevices.some(
      device => selectedVideoDeviceId && device.deviceId === selectedVideoDeviceId,
    );

    const options: CameraVideoTrackInitConfig = {
      encoderConfig: videoEncoderConfig,
      ...(hasSelectedVideoDevice && selectedVideoDeviceId
        ? { cameraId: selectedVideoDeviceId }
        : {}),
    };

    const newTrack = await AgoraRTC.createCameraVideoTrack(options);
    setVideoTrack(newTrack);
    return newTrack;
  }, []);

  const removeLocalAudioTrack = useCallback(() => {
    if (audioTrack) {
      audioTrack.close();
      setAudioTrack(undefined);
    }
  }, [audioTrack]);

  const removeLocalVideoTrack = useCallback(() => {
    if (videoTrack) {
      videoTrack.close();
      setVideoTrack(undefined);
    }
  }, [videoTrack]);

  const getAudioAndVideoTracks = useCallback(async () => {
    const { audioInputDevices, videoInputDevices, hasAudioInputDevices, hasVideoInputDevices } =
      await getDeviceInfo();

    if (!hasAudioInputDevices && !hasVideoInputDevices) return Promise.resolve();
    if (isAcquiringLocalTracks || audioTrack || videoTrack) return Promise.resolve();

    setIsAcquiringLocalTracks(true);

    const selectedAudioDeviceId = window.localStorage.getItem(SELECTED_AUDIO_INPUT_KEY);
    const selectedVideoDeviceId = window.localStorage.getItem(SELECTED_VIDEO_INPUT_KEY);

    const hasSelectedAudioDevice = audioInputDevices.some(
      device => selectedAudioDeviceId && device.deviceId === selectedAudioDeviceId,
    );
    const hasSelectedVideoDevice = videoInputDevices.some(
      device => selectedVideoDeviceId && device.deviceId === selectedVideoDeviceId,
    );

    // In Chrome, it is possible to deny permissions to only audio or only video.
    // If that has happened, then we don't want to attempt to acquire the device.
    const isCameraPermissionDenied = await isPermissionDenied('camera');
    const isMicrophonePermissionDenied = await isPermissionDenied('microphone');

    const shouldAcquireVideo = hasVideoInputDevices && !isCameraPermissionDenied;
    const shouldAcquireAudio = hasAudioInputDevices && !isMicrophonePermissionDenied;

    try {
      // Agora has no single "create both" call that can skip a device, so create each
      // track separately (in parallel) and leave the slot undefined when skipping it.
      const [newAudioTrack, newVideoTrack] = await Promise.all([
        shouldAcquireAudio
          ? AgoraRTC.createMicrophoneAudioTrack(
              hasSelectedAudioDevice && selectedAudioDeviceId
                ? { microphoneId: selectedAudioDeviceId }
                : {},
            )
          : undefined,
        shouldAcquireVideo
          ? AgoraRTC.createCameraVideoTrack({
              encoderConfig: videoEncoderConfig,
              ...(hasSelectedVideoDevice && selectedVideoDeviceId
                ? { cameraId: selectedVideoDeviceId }
                : {}),
            })
          : undefined,
      ]);

      if (newVideoTrack) {
        setVideoTrack(newVideoTrack);
        // Save the deviceId so it can be picked up by the VideoInputList component. This only matters
        // in cases where the user's video is disabled.
        window.localStorage.setItem(
          SELECTED_VIDEO_INPUT_KEY,
          newVideoTrack.getMediaStreamTrack().getSettings().deviceId ?? '',
        );
      }
      if (newAudioTrack) {
        setAudioTrack(newAudioTrack);
      }

      // These custom errors will be picked up by the MediaErrorSnackbar component.
      if (isCameraPermissionDenied && isMicrophonePermissionDenied) {
        const error = new Error();
        error.name = 'NotAllowedError';
        throw error;
      }

      if (isCameraPermissionDenied) {
        throw new Error('CameraPermissionsDenied');
      }

      if (isMicrophonePermissionDenied) {
        throw new Error('MicrophonePermissionsDenied');
      }
    } finally {
      setIsAcquiringLocalTracks(false);
    }
  }, [audioTrack, videoTrack, isAcquiringLocalTracks]);

  const localTracks = [audioTrack, videoTrack].filter(track => track !== undefined) as (
    | IMicrophoneAudioTrack
    | ICameraVideoTrack
  )[];

  return {
    localTracks,
    getLocalVideoTrack,
    getLocalAudioTrack,
    isAcquiringLocalTracks,
    removeLocalAudioTrack,
    removeLocalVideoTrack,
    getAudioAndVideoTracks,
  };
}

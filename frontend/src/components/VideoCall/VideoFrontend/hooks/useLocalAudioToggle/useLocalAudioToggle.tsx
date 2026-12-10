import useVideoContext from '../useVideoContext/useVideoContext';

/*
 * Mute/unmute our microphone. The state lives in VideoProvider (see isAudioEnabled there) so that
 * every button and icon using this hook stays in agreement.
 */
export default function useLocalAudioToggle() {
  const { isAudioEnabled, toggleAudioEnabled } = useVideoContext();
  return [isAudioEnabled, toggleAudioEnabled] as const;
}

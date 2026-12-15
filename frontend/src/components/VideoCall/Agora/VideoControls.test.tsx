// Written with Claude Code (AI-assisted); transcript available on request
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { useAgoraVideo } from './AgoraVideoProvider';
import VideoControls from './VideoControls';

jest.mock('./AgoraVideoProvider', () => ({ useAgoraVideo: jest.fn() }));
jest.mock('../../Login/TownSettings', () => ({ __esModule: true, default: () => null }));
jest.mock('../VideoFrontend/components/Buttons/ToggleChatButton/ToggleChatButton', () => ({
  __esModule: true,
  default: () => null,
}));

describe('VideoControls', () => {
  const video = {
    connectionState: 'connected',
    isAudioEnabled: true,
    isVideoEnabled: true,
    isSharingScreen: false,
    toggleAudio: jest.fn(),
    toggleVideo: jest.fn(),
    toggleScreenShare: jest.fn(),
    cameras: [],
    microphones: [],
    selectCamera: jest.fn(),
    selectMicrophone: jest.fn(),
    speakers: [],
    selectSpeaker: jest.fn(),
    disconnect: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (useAgoraVideo as jest.Mock).mockReturnValue(video);
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getDisplayMedia: jest.fn() },
      configurable: true,
    });
  });

  it('mutes, stops video, shares the screen and disconnects', () => {
    render(<VideoControls />);
    fireEvent.click(screen.getByText('Mute'));
    fireEvent.click(screen.getByText('Stop Video'));
    fireEvent.click(screen.getByText('Share Screen'));
    fireEvent.click(screen.getByText('Disconnect'));
    expect(video.toggleAudio).toHaveBeenCalled();
    expect(video.toggleVideo).toHaveBeenCalled();
    expect(video.toggleScreenShare).toHaveBeenCalled();
    expect(video.disconnect).toHaveBeenCalled();
  });

  it('shows what each button will do next', () => {
    (useAgoraVideo as jest.Mock).mockReturnValue({
      ...video,
      isAudioEnabled: false,
      isVideoEnabled: false,
      isSharingScreen: true,
    });
    render(<VideoControls />);
    expect(screen.getByText('Unmute')).toBeInTheDocument();
    expect(screen.getByText('Start Video').closest('button')).toBeDisabled();
    expect(screen.getByText('Stop Sharing')).toBeInTheDocument();
  });

  it('disables the call buttons, but not Disconnect, when not in a call', () => {
    (useAgoraVideo as jest.Mock).mockReturnValue({ ...video, connectionState: 'unavailable' });
    render(<VideoControls />);
    expect(screen.getByText('Mute').closest('button')).toBeDisabled();
    expect(screen.getByText('Stop Video').closest('button')).toBeDisabled();
    expect(screen.getByText('Share Screen').closest('button')).toBeDisabled();
    expect(screen.getByText('Disconnect').closest('button')).toBeEnabled();
  });

  it('hides screen sharing where the browser cannot do it', () => {
    Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
    render(<VideoControls />);
    expect(screen.queryByText('Share Screen')).not.toBeInTheDocument();
  });
});

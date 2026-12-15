// Written with Claude Code (AI-assisted); transcript available on request
import { act, render, screen } from '@testing-library/react';
import { IRemoteAudioTrack } from 'agora-rtc-sdk-ng';
import React from 'react';
import VideoTile from './VideoTile';

function fakeVoice() {
  return {
    play: jest.fn(),
    stop: jest.fn(),
    setPlaybackDevice: jest.fn(async () => {}),
    getVolumeLevel: jest.fn(() => 0.5),
  };
}

describe('VideoTile', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    [1, 'excellent'],
    [3, 'poor'],
    [6, 'disconnected'],
  ])('shows network quality %i as %s', (quality, label) => {
    render(<VideoTile label='Bob' networkQuality={quality} />);
    expect(screen.getByLabelText(`Network quality: ${label}`)).toBeInTheDocument();
  });

  it('hides the network bars while the quality is unknown', () => {
    render(<VideoTile label='Bob' networkQuality={0} />);
    expect(screen.queryByLabelText(/Network quality/)).not.toBeInTheDocument();
  });

  it('shows how loudly the player is speaking, and stops reading when removed', () => {
    jest.useFakeTimers();
    const voice = fakeVoice();
    const { unmount } = render(<VideoTile label='Bob' volumeSource={voice} />);
    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(screen.getByRole('meter', { name: 'Audio level' })).toHaveAttribute(
      'aria-valuenow',
      '50',
    );
    unmount();
    voice.getVolumeLevel.mockClear();
    jest.advanceTimersByTime(1000);
    expect(voice.getVolumeLevel).not.toHaveBeenCalled();
  });

  it('plays the remote audio through the chosen speaker', () => {
    const voice = fakeVoice();
    render(
      <VideoTile
        label='Bob'
        audioTrack={voice as unknown as IRemoteAudioTrack}
        speakerID='headphones'
      />,
    );
    expect(voice.play).toHaveBeenCalled();
    expect(voice.setPlaybackDevice).toHaveBeenCalledWith('headphones');
  });
});

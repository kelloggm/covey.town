// Written with Claude Code (AI-assisted); transcript available on request
import { render, screen } from '@testing-library/react';
import React from 'react';
import { usePlayersInVideoCall } from '../../../classes/TownController';
import { useAgoraVideo } from './AgoraVideoProvider';
import VideoGrid from './VideoGrid';

jest.mock('./AgoraVideoProvider', () => ({ LOCAL_NETWORK_KEY: 'local', useAgoraVideo: jest.fn() }));
jest.mock('../../../classes/TownController', () => ({ usePlayersInVideoCall: jest.fn() }));
jest.mock('../../../hooks/useTownController', () => ({
  __esModule: true,
  default: () => ({ userName: 'Ann' }),
}));
jest.mock('../../Town/interactables/ViewingAreaVideo', () => ({
  __esModule: true,
  default: () => null,
}));

function fakeRemoteTrack() {
  return { play: jest.fn(), stop: jest.fn() };
}

describe('VideoGrid', () => {
  const nearbyVideo = fakeRemoteTrack();
  const nearbyAudio = fakeRemoteTrack();
  const farAudio = fakeRemoteTrack();

  beforeEach(() => {
    jest.clearAllMocks();
    (useAgoraVideo as jest.Mock).mockReturnValue({
      localVideoTrack: undefined,
      networkQuality: {},
      remoteUsers: [
        { uid: 'bob', videoTrack: nearbyVideo, audioTrack: nearbyAudio },
        { uid: 'carol', videoTrack: fakeRemoteTrack(), audioTrack: farAudio },
      ],
    });
    (usePlayersInVideoCall as jest.Mock).mockReturnValue([{ id: 'bob', userName: 'Bob' }]);
  });

  it('shows your own tile and the nearby players, but not players who are far away', () => {
    render(<VideoGrid />);
    expect(screen.getByLabelText('Video of Ann (you)')).toBeInTheDocument();
    expect(screen.getByLabelText('Video of Bob')).toBeInTheDocument();
    expect(screen.queryByText('carol')).not.toBeInTheDocument();
    expect(screen.getAllByLabelText(/^Video of/)).toHaveLength(2);
  });

  it('plays nearby players and stops when they walk away, and never plays far ones', () => {
    const { rerender } = render(<VideoGrid />);
    expect(nearbyVideo.play).toHaveBeenCalled();
    expect(nearbyAudio.play).toHaveBeenCalled();
    expect(farAudio.play).not.toHaveBeenCalled();
    (usePlayersInVideoCall as jest.Mock).mockReturnValue([]);
    rerender(<VideoGrid />);
    expect(nearbyVideo.stop).toHaveBeenCalled();
    expect(nearbyAudio.stop).toHaveBeenCalled();
  });

  it('skips a nearby player who has not joined the video call yet', () => {
    (usePlayersInVideoCall as jest.Mock).mockReturnValue([{ id: 'dave', userName: 'Dave' }]);
    render(<VideoGrid />);
    expect(screen.queryByLabelText('Video of Dave')).not.toBeInTheDocument();
  });
});

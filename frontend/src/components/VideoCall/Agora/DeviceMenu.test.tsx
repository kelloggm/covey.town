// Written with Claude Code (AI-assisted); transcript available on request
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { useAgoraVideo } from './AgoraVideoProvider';
import DeviceMenu from './DeviceMenu';

jest.mock('./AgoraVideoProvider', () => ({ useAgoraVideo: jest.fn() }));

describe('DeviceMenu', () => {
  const video = {
    cameras: [
      { deviceId: 'built-in-camera', label: 'Built-in Camera' },
      { deviceId: 'usb-camera', label: '' },
    ],
    microphones: [{ deviceId: 'built-in-mic', label: 'Built-in Mic' }],
    cameraID: 'built-in-camera',
    microphoneID: 'built-in-mic',
    selectCamera: jest.fn(),
    selectMicrophone: jest.fn(),
    speakers: [{ deviceId: 'headphones', label: 'Headphones' }],
    speakerID: undefined as string | undefined,
    selectSpeaker: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (useAgoraVideo as jest.Mock).mockReturnValue(video);
  });

  it('lists cameras and microphones, naming unlabeled ones, and marks the ones in use', () => {
    render(<DeviceMenu disabled={false} />);
    fireEvent.click(screen.getByText('Devices'));
    expect(screen.getByText('Built-in Camera').closest('li')).toHaveClass('Mui-selected');
    expect(screen.getByText('Camera 2')).toBeInTheDocument();
    expect(screen.getByText('Built-in Mic').closest('li')).toHaveClass('Mui-selected');
  });

  it('switches to the camera or microphone the player picks', () => {
    render(<DeviceMenu disabled={false} />);
    fireEvent.click(screen.getByText('Devices'));
    fireEvent.click(screen.getByText('Camera 2'));
    expect(video.selectCamera).toHaveBeenCalledWith('usb-camera');
    fireEvent.click(screen.getByText('Devices'));
    fireEvent.click(screen.getByText('Built-in Mic'));
    expect(video.selectMicrophone).toHaveBeenCalledWith('built-in-mic');
  });

  it('switches the speaker, and explains when the browser cannot choose one', () => {
    const { unmount } = render(<DeviceMenu disabled={false} />);
    fireEvent.click(screen.getByText('Devices'));
    fireEvent.click(screen.getByText('Headphones'));
    expect(video.selectSpeaker).toHaveBeenCalledWith('headphones');
    unmount();
    (useAgoraVideo as jest.Mock).mockReturnValue({ ...video, speakers: [] });
    render(<DeviceMenu disabled={false} />);
    fireEvent.click(screen.getByText('Devices'));
    expect(screen.getByText("This browser uses your system's default speaker")).toBeInTheDocument();
  });

  it('says when there are no devices, and is disabled outside a call', () => {
    (useAgoraVideo as jest.Mock).mockReturnValue({ ...video, cameras: [], microphones: [] });
    const { rerender } = render(<DeviceMenu disabled={false} />);
    fireEvent.click(screen.getByText('Devices'));
    expect(screen.getByText('No cameras found')).toBeInTheDocument();
    expect(screen.getByText('No microphones found')).toBeInTheDocument();
    rerender(<DeviceMenu disabled />);
    expect(screen.getByText('Devices').closest('button')).toBeDisabled();
  });
});

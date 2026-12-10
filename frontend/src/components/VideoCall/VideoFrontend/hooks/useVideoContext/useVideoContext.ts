import { useContext } from 'react';
import { videoContext } from '../../components/VideoProvider';

export default function useVideoContext() {
  const context = useContext(videoContext);
  if (!context) {
    throw new Error('useVideoContext must be used within a VideoProvider');
  }
  return context;
}

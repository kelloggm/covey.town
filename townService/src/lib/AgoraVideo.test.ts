// Written with Claude Code (AI-assisted); transcript available on request
type AgoraVideoModule = typeof import('./AgoraVideo');

const originalEnv = { ...process.env };
const TEST_APP_ID = '970CA35de60c44645bbae8a215061b33';
const TEST_APP_CERTIFICATE = '5CFd2fd1755d40ecb72977518be15d3b';

// The singleton reads its credentials once, so each test loads a fresh copy of the module
function loadAgoraVideo(env: { AGORA_APP_ID?: string; AGORA_APP_CERTIFICATE?: string }) {
  let loaded: AgoraVideoModule | undefined;
  jest.isolateModules(() => {
    jest.doMock('dotenv', () => ({ config: jest.fn() }));
    process.env = { ...originalEnv, AGORA_APP_ID: '', AGORA_APP_CERTIFICATE: '', ...env };
    loaded = jest.requireActual<AgoraVideoModule>('./AgoraVideo');
  });
  if (!loaded) throw new Error('AgoraVideo did not load');
  return loaded;
}

describe('AgoraVideo', () => {
  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  it('creates a different Agora token for each player and town', async () => {
    const video = loadAgoraVideo({
      AGORA_APP_ID: TEST_APP_ID,
      AGORA_APP_CERTIFICATE: TEST_APP_CERTIFICATE,
    }).default.getInstance();
    const first = await video.getTokenForTown('town1', 'player1');
    const otherPlayer = await video.getTokenForTown('town1', 'player2');
    const otherTown = await video.getTokenForTown('town2', 'player1');
    // Agora's current token format starts with its version, "007"
    expect(first.startsWith('007')).toBe(true);
    expect(new Set([first, otherPlayer, otherTown]).size).toBe(3);
  });

  it('returns the same instance every time', () => {
    const videoClass = loadAgoraVideo({}).default;
    expect(videoClass.getInstance()).toBe(videoClass.getInstance());
  });

  it.each([
    ['both credentials are missing', {}],
    ['the certificate is missing', { AGORA_APP_ID: TEST_APP_ID }],
  ])('turns video off instead of failing when %s', async (_reason, env) => {
    const trace = jest.spyOn(console, 'trace').mockImplementation(() => {});
    const agoraVideo = loadAgoraVideo(env);
    expect(await agoraVideo.default.getInstance().getTokenForTown('town1', 'player1')).toBe(
      agoraVideo.MISSING_VIDEO_TOKEN,
    );
    expect(trace).toHaveBeenCalled();
  });
});

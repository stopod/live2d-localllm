import { createAudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { fetch } from 'expo/fetch';

export const voicevoxCredit = 'VOICEVOX：冥鳴ひまり';
const himariNormal = 14;
let fileSequence = 0;

export async function playVoicevox(
  baseUrl: string,
  text: string,
  signal: AbortSignal,
  onPlayback: (playing: boolean) => void,
) {
  if (signal.aborted) return;
  const url = baseUrl.replace(/\/+$/, '');
  const request = new AbortController();
  const abortRequest = () => request.abort();
  signal.addEventListener('abort', abortRequest, { once: true });
  const timeout = setTimeout(abortRequest, 15_000);
  let bytes: Uint8Array;
  try {
    const query = await fetch(
      `${url}/audio_query?speaker=${himariNormal}&text=${encodeURIComponent(text)}`,
      { method: 'POST', redirect: 'error', signal: request.signal },
    );
    if (!query.ok) throw new Error(`VOICEVOX audio_query HTTP ${query.status}`);
    const response = await fetch(`${url}/synthesis?speaker=${himariNormal}`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: await query.text(),
      signal: request.signal,
    });
    if (!response.ok) throw new Error(`VOICEVOX synthesis HTTP ${response.status}`);
    bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length < 44 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'RIFF') {
      throw new Error('VOICEVOX did not return a WAV file');
    }
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abortRequest);
  }
  if (signal.aborted) return;

  const file = new File(Paths.cache, `voicevox-${Date.now()}-${fileSequence++}.wav`);
  file.create();
  try {
    file.write(bytes);
    const player = createAudioPlayer(file.uri, { updateInterval: 100 });
    let playerCleanup: (() => void) | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        let wasPlaying = false;
        const stop = () => resolve();
        const ready = setTimeout(() => reject(new Error('VOICEVOX playback did not start')), 5000);
        const subscription = player.addListener('playbackStatusUpdate', (status) => {
          if (status.didJustFinish) {
            resolve();
          } else if (status.playing !== wasPlaying) {
            wasPlaying = status.playing;
            if (wasPlaying) clearTimeout(ready);
            onPlayback(wasPlaying);
          }
        });
        signal.addEventListener('abort', stop, { once: true });
        playerCleanup = () => {
          clearTimeout(ready);
          signal.removeEventListener('abort', stop);
          subscription.remove();
        };
        player.play();
      });
    } finally {
      playerCleanup?.();
      player.remove();
      onPlayback(false);
    }
  } finally {
    if (file.exists) file.delete();
  }
}

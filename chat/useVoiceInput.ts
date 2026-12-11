import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

const japanese = 'ja-JP';
const androidLanguageUnavailable = 13;
type RecognitionState = 'idle' | 'starting' | 'listening' | 'stopping';

export function useVoiceInput(onTranscript: (text: string) => void) {
  const [state, setState] = useState<RecognitionState>('idle');
  const [feedback, setFeedback] = useState('');
  const [modelMissing, setModelMissing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const phase = useRef<RecognitionState>('idle');
  const mounted = useRef(true);

  function transition(next: RecognitionState) {
    phase.current = next;
    setState(next);
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (phase.current !== 'idle') {
        ExpoSpeechRecognitionModule.abort();
      }
      phase.current = 'idle';
    };
  }, []);

  useSpeechRecognitionEvent('start', () => {
    if (phase.current === 'starting') {
      transition('listening');
      if (__DEV__) console.info('[音声入力] 認識開始');
    }
  });
  useSpeechRecognitionEvent('result', ({ isFinal, results }) => {
    if (phase.current === 'idle' || !isFinal) return;
    const text = results[0]?.transcript.trim();
    if (text) {
      onTranscript(text);
      setFeedback('');
      if (__DEV__) console.info('[音声入力] 入力欄に反映');
    }
  });
  useSpeechRecognitionEvent('error', ({ error, code }) => {
    if (phase.current === 'idle' || error === 'aborted') return;
    if (__DEV__) console.info('[音声入力] 認識エラー', error, code);
    if (code === androidLanguageUnavailable) {
      setModelMissing(true);
      setFeedback('日本語の端末内音声モデルを準備してください。');
    } else if (error === 'no-speech' || error === 'speech-timeout') {
      setFeedback('音声を聞き取れませんでした。もう一度お試しください。');
    } else if (error === 'not-allowed') {
      setFeedback('音声入力にはマイクの許可が必要です。');
    } else if (error === 'language-not-supported') {
      setFeedback('この端末の音声認識サービスは日本語の端末内認識に対応していません。');
    } else {
      setFeedback('端末内の音声認識を利用できませんでした。');
    }
  });
  useSpeechRecognitionEvent('end', () => transition('idle'));

  async function toggle() {
    if (phase.current === 'listening') {
      transition('stopping');
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    if (phase.current !== 'idle' || preparing) return;
    setFeedback('');
    setModelMissing(false);
    transition('starting');
    try {
      if (!ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
        setFeedback('この端末では端末内音声認識を利用できません。');
        transition('idle');
        return;
      }
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!mounted.current) return;
      if (!permission.granted) {
        setFeedback('端末の設定でマイクを許可すると音声入力を使えます。');
        transition('idle');
        return;
      }
      Keyboard.dismiss();
      ExpoSpeechRecognitionModule.start({
        lang: japanese,
        requiresOnDeviceRecognition: true,
        continuous: false,
        interimResults: false,
      });
    } catch {
      if (!mounted.current) return;
      setFeedback('音声認識を開始できませんでした。');
      transition('idle');
    }
  }

  async function prepareModel() {
    if (Platform.OS !== 'android' || preparing || phase.current !== 'idle') return;
    setPreparing(true);
    try {
      const result = await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({ locale: japanese });
      if (!mounted.current) return;
      if (result.status === 'download_success') {
        setModelMissing(false);
        setFeedback('日本語モデルを準備しました。もう一度音声入力を押してください。');
      } else {
        setFeedback('日本語モデルの準備が終わったら音声入力をお試しください。');
      }
    } catch {
      if (mounted.current) setFeedback('日本語モデルを準備できませんでした。端末の音声認識設定をご確認ください。');
    } finally {
      if (mounted.current) setPreparing(false);
    }
  }

  return { state, feedback, modelMissing, preparing, toggle, prepareModel };
}

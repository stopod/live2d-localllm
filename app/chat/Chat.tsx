import * as Speech from 'expo-speech';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Button, Keyboard, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { LLMProvider, Message } from './provider';
import { createEmotionParser, type Expression } from './emotion';
import { playVoicevox, voicevoxCredit } from './voicevox';
import { useVoiceInput } from './useVoiceInput';

const voicevoxUrl = process.env.EXPO_PUBLIC_VOICEVOX_URL;

const persona: Message = {
  role: 'system',
  content: 'あなたは親しみやすい会話相手です。自然な日本語で短く返答してください。感情に応じて冒頭に [happy]、[sad]、[angry]、[relaxed]、[surprised] のいずれかを付けられます。',
};

export function Chat({ provider, onExpression, onSpeechActive }: {
  provider: LLMProvider;
  onExpression: (expression: Expression) => void;
  onSpeechActive: (active: boolean) => void;
}) {
  const [draft, setDraft] = useState('');
  const [history, setHistory] = useState<Message[]>([]);
  const [reply, setReply] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [retryMessages, setRetryMessages] = useState<Message[]>();
  const [speaking, setSpeaking] = useState(false);
  const [speechFeedback, setSpeechFeedback] = useState('');
  const voiceInput = useVoiceInput((text) => {
    setDraft((current) => current.trim() ? `${current.trimEnd()} ${text}` : text);
  });
  const voiceInputActive = voiceInput.state !== 'idle';
  const active = useRef<AbortController | null>(null);
  const utterance = useRef<AbortController | undefined>(undefined);
  const transcript = useRef<ComponentRef<typeof ScrollView>>(null);
  const lastMessage = history[history.length - 1];

  function stopReading() {
    const current = utterance.current;
    if (!current) return;
    utterance.current = undefined;
    current.abort();
    setSpeaking(false);
    onSpeechActive(false);
    if (!voicevoxUrl) {
      void Speech.stop().catch(() => setSpeechFeedback('読み上げを停止できませんでした。'));
    }
  }

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
    if (utterance.current) {
      const current = utterance.current;
      utterance.current = undefined;
      current.abort();
      onSpeechActive(false);
      if (!voicevoxUrl) void Speech.stop().catch(() => {});
    }
  }, [onSpeechActive]);

  function readReply() {
    if (utterance.current) {
      stopReading();
      return;
    }
    if (lastMessage?.role !== 'assistant' || active.current || voiceInputActive) return;
    const text = lastMessage.content.trim();
    if (!text) return;

    const id = new AbortController();
    utterance.current = id;
    setSpeechFeedback('');
    setSpeaking(true);
    const finish = (message = '') => {
      if (utterance.current !== id) return;
      utterance.current = undefined;
      setSpeaking(false);
      onSpeechActive(false);
      setSpeechFeedback(message);
    };

    if (voicevoxUrl) {
      const began = Date.now();
      let firstPlayback = true;
      void playVoicevox(voicevoxUrl, text, id.signal, (playing) => {
        if (utterance.current !== id) return;
        if (__DEV__ && playing && firstPlayback) {
          console.info(`[VOICEVOX] 再生開始 ${Date.now() - began} ms`);
        }
        if (playing) firstPlayback = false;
        onSpeechActive(playing);
      }).then(() => {
        if (utterance.current === id && __DEV__) console.info('[VOICEVOX] 再生完了');
        finish();
      }).catch((error: unknown) => {
        if (utterance.current !== id) return;
        if (__DEV__) console.info('[VOICEVOX] 再生エラー', error);
        finish('読み上げできませんでした。USB 接続と PC の VOICEVOX を確認してください。');
      });
      return;
    }

    try {
      Speech.speak(text, {
        language: 'ja',
        onStart: () => {
          if (utterance.current !== id) return;
          onSpeechActive(true);
          if (__DEV__) console.info('[読み上げ] 開始');
        },
        onDone: () => {
          if (__DEV__) console.info('[読み上げ] 完了');
          finish();
        },
        onStopped: () => finish(),
        onError: () => finish('読み上げできませんでした。端末の音声出力設定を確認してください。'),
      });
    } catch {
      finish('読み上げできませんでした。');
    }
  }

  async function send(retry = false) {
    const content = draft.trim();
    if (active.current || voiceInputActive || (retry ? !retryMessages : !content)) return;

    const messages: Message[] = retry && retryMessages
      ? retryMessages
      : [...history, { role: 'user', content }];
    const request = new AbortController();
    active.current = request;
    setHistory(messages);
    if (!retry) setDraft('');
    setRetryMessages(undefined);
    setReply('');
    setFeedback('');
    stopReading();
    setSpeechFeedback('');
    setStreaming(true);
    Keyboard.dismiss();
    onExpression('neutral');

    let response = '';
    let firstBody = false;
    const started = Date.now();
    const parse = createEmotionParser(onExpression);
    try {
      for await (const chunk of provider.chat([persona, ...messages], { signal: request.signal })) {
        if (request.signal.aborted) break;
        const body = parse(chunk);
        if (__DEV__ && !firstBody && body.trim()) {
          firstBody = true;
          console.info(`[チャット] 最初の本文 ${Date.now() - started} ms`);
        }
        response += body;
        setReply(response);
      }
    } catch (error: unknown) {
      if (active.current === request && !request.signal.aborted) {
        const detail = error instanceof Error ? ` ${error.message}` : '';
        setFeedback(`返答を取得できませんでした。${detail}`);
        setRetryMessages(messages);
      }
    } finally {
      if (active.current === request) {
        if (request.signal.aborted) setFeedback('返答を停止しました。');
        if (response) setHistory([...messages, { role: 'assistant', content: response }]);
        setReply('');
        setStreaming(false);
        active.current = null;
      }
    }
  }

  return (
    <View style={styles.chat}>
      <ScrollView
        ref={transcript}
        accessibilityLabel="会話履歴"
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => transcript.current?.scrollToEnd({ animated: false })}
        contentContainerStyle={styles.transcript}
      >
        {history.map((message, index) => (
          <Text
            key={index}
            style={[styles.message, message.role === 'user' ? styles.user : styles.assistant]}
          >
            {message.content}
          </Text>
        ))}
        {streaming && <Text style={[styles.message, styles.assistant]}>{reply || '返答を待っています…'}</Text>}
        {feedback && <Text accessibilityLiveRegion="polite" style={styles.feedback}>{feedback}</Text>}
        {speechFeedback && <Text accessibilityLiveRegion="polite" style={styles.feedback}>{speechFeedback}</Text>}
      </ScrollView>
      {!streaming && lastMessage?.role === 'assistant' && (
        <View style={styles.speechAction}>
          <Button title={speaking ? '読み上げ停止' : '読み上げ'} onPress={readReply} disabled={voiceInputActive} />
          {voicevoxUrl && <Text style={styles.feedback}>{voicevoxCredit}</Text>}
        </View>
      )}
      {voiceInput.feedback !== '' && (
        <Text accessibilityLiveRegion="polite" style={styles.feedback}>{voiceInput.feedback}</Text>
      )}
      {voiceInput.modelMissing && (
        <View style={styles.speechAction}>
          <Button title="日本語モデルを準備" disabled={voiceInput.preparing} onPress={() => { void voiceInput.prepareModel(); }} />
        </View>
      )}
      <View style={styles.composer}>
        <TextInput
          accessibilityLabel="メッセージ"
          placeholder="メッセージを入力"
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={() => { void send(); }}
          returnKeyType="send"
          style={styles.input}
        />
        <Button
          title={voiceInput.state === 'listening' ? '聞き取り停止'
            : voiceInputActive ? '準備中…' : '音声入力'}
          onPress={() => { void voiceInput.toggle(); }}
          disabled={streaming || speaking || voiceInput.preparing
            || voiceInput.state === 'starting' || voiceInput.state === 'stopping'}
        />
        {streaming
          ? <Button title="停止" onPress={() => active.current?.abort()} />
          : <Button title="送信" onPress={() => { void send(); }} disabled={!draft.trim() || voiceInputActive} />}
        {retryMessages && !streaming && (
          <Button title="再送" onPress={() => { void send(true); }} disabled={voiceInputActive} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chat: {
    flex: 0.68,
    minHeight: 110,
    gap: 8,
  },
  transcript: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    gap: 6,
    paddingVertical: 4,
  },
  message: {
    maxWidth: '91%',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
  },
  assistant: {
    alignSelf: 'flex-start',
    backgroundColor: '#edf2f9',
    color: '#25334a',
  },
  user: {
    alignSelf: 'flex-end',
    backgroundColor: '#2752a1',
    color: '#fff',
  },
  feedback: {
    color: '#49617f',
    fontSize: 13,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  speechAction: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#becbdd',
    borderRadius: 10,
    paddingHorizontal: 12,
    color: '#25334a',
  },
});

import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Button, Keyboard, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { LLMProvider, Message } from './provider';
import { createEmotionParser, type Expression } from './emotion';

export function Chat({ provider, onExpression }: {
  provider: LLMProvider;
  onExpression: (expression: Expression) => void;
}) {
  const [draft, setDraft] = useState('');
  const [history, setHistory] = useState<Message[]>([]);
  const [reply, setReply] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [feedback, setFeedback] = useState('');
  const active = useRef<AbortController | null>(null);
  const transcript = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  async function send() {
    const content = draft.trim();
    if (!content || active.current) return;

    const messages: Message[] = [...history, { role: 'user', content }];
    const request = new AbortController();
    active.current = request;
    setHistory(messages);
    setDraft('');
    setReply('');
    setFeedback('');
    setStreaming(true);
    Keyboard.dismiss();
    onExpression('neutral');

    let response = '';
    const parse = createEmotionParser(onExpression);
    try {
      for await (const chunk of provider.chat(messages, { signal: request.signal })) {
        if (request.signal.aborted) break;
        response += parse(chunk);
        setReply(response);
      }
    } catch {
      if (active.current === request && !request.signal.aborted) {
        setFeedback('返答を取得できませんでした。');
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
      </ScrollView>
      <View style={styles.composer}>
        <TextInput
          accessibilityLabel="メッセージ"
          placeholder="メッセージを入力"
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={send}
          returnKeyType="send"
          style={styles.input}
        />
        {streaming
          ? <Button title="停止" onPress={() => active.current?.abort()} />
          : <Button title="送信" onPress={send} disabled={!draft.trim()} />}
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

import { Asset } from 'expo-asset';
import { Directory, File, Paths } from 'expo-file-system';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Button, StatusBar as NativeStatusBar, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import viewerModule from './assets/viewer/index.html';
import modelModule from './assets/viewer/avatar.vrm';
import { Chat } from './chat/Chat';
import type { Expression } from './chat/emotion';
import { dummyProvider } from './chat/provider';
import { createOnDeviceProvider } from './chat/on-device';
import { createRemoteProvider } from './chat/remote';

const expressionButtons = [
  ['neutral', '通常'],
  ['happy', '笑顔'],
  ['angry', '怒り'],
  ['sad', '悲しみ'],
  ['relaxed', '穏やか'],
  ['surprised', '驚き'],
] as const;

async function prepareViewer() {
  const assets = [Asset.fromModule(viewerModule), Asset.fromModule(modelModule)];
  await Promise.all(assets.map((asset) => asset.downloadAsync()));
  const directory = new Directory(Paths.cache, 'vrm-viewer', assets.map((asset) => asset.hash).join('-'));
  directory.create({ idempotent: true, intermediates: true });

  for (const [index, name] of ['index.html', 'avatar.vrm'].entries()) {
    const assetUri = assets[index].localUri;
    if (!assetUri) throw new Error(`${name} の保存先を取得できませんでした。`);
    const destination = new File(directory, name);
    if (!destination.exists) new File(assetUri).copy(destination);
  }

  return new File(directory, 'index.html').uri;
}

type ViewerState =
  | { type: 'loading' }
  | { type: 'ready'; expressions: string[] }
  | { type: 'error'; message: string };

export default function App() {
  const [{ provider, engine }] = useState(() => {
    const remoteUrl = process.env.EXPO_PUBLIC_LLM_BASE_URL;
    const remoteModel = process.env.EXPO_PUBLIC_LLM_MODEL;
    if (remoteUrl && remoteModel) {
      return { provider: createRemoteProvider(remoteUrl, remoteModel), engine: '自宅 PC' };
    }
    const model = new File(Paths.document, 'chat-model.gguf');
    return model.exists
      ? { provider: createOnDeviceProvider(model.uri), engine: '端末内モデル' }
      : { provider: dummyProvider, engine: 'ダミー応答' };
  });
  const webView = useRef<WebView<unknown>>(null);
  const [uri, setUri] = useState<string>();
  const [generation, setGeneration] = useState(0);
  const [state, setState] = useState<ViewerState>({ type: 'loading' });
  const [expression, setExpression] = useState<Expression>('neutral');
  const [speechActive, setSpeechActive] = useState(false);
  const displayedExpression = state.type === 'ready' && state.expressions.includes(expression)
    ? expression
    : 'neutral';

  useEffect(() => {
    let active = true;
    prepareViewer().then(
      (viewerUri) => { if (active) setUri(viewerUri); },
      (reason: unknown) => {
        if (active) setState({
          type: 'error',
          message: reason instanceof Error ? reason.message : String(reason),
        });
      },
    );
    return () => { active = false; };
  }, [generation]);

  function onMessage(event: WebViewMessageEvent) {
    try {
      const message = JSON.parse(event.nativeEvent.data);
      if (message?.type === 'ready' && Array.isArray(message.expressions)) {
        setState({
          type: 'ready',
          expressions: message.expressions.filter((name: unknown): name is string => typeof name === 'string'),
        });
      } else if (message?.type === 'error' && typeof message.message === 'string') {
        setState({ type: 'error', message: message.message });
      }
    } catch {
      setState({ type: 'error', message: '描画画面から無効なメッセージを受信しました。' });
    }
  }

  useEffect(() => {
    if (state.type === 'ready') {
      webView.current?.injectJavaScript(`window.setVrmExpression(${JSON.stringify(displayedExpression)}); true;`);
    }
  }, [displayedExpression, state]);

  useEffect(() => {
    if (state.type === 'ready') {
      webView.current?.injectJavaScript(`window.setVrmSpeechActive(${speechActive}); true;`);
    }
  }, [speechActive, state]);

  function recreateViewer() {
    setUri(undefined);
    setState({ type: 'loading' });
    setExpression('neutral');
    setGeneration((value) => value + 1);
  }

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>VRMチャット</Text>
        <Text style={styles.engine}>{engine}</Text>
      </View>
      <View style={styles.viewer}>
        {uri && (
          <WebView<unknown>
            key={generation}
            ref={webView}
            source={{ uri }}
            originWhitelist={['file://']}
            onShouldStartLoadWithRequest={(request) => request.url === uri}
            allowFileAccess
            allowFileAccessFromFileURLs
            onMessage={onMessage}
            onError={({ nativeEvent }) => setState({ type: 'error', message: nativeEvent.description })}
            onRenderProcessGone={() => setState({ type: 'error', message: '描画プロセスが終了しました。' })}
            style={styles.webView}
          />
        )}
        {state.type !== 'ready' && (
          <View style={styles.overlay}>
            <Text accessibilityLiveRegion="polite">
              {state.type === 'error' ? `モデルを表示できませんでした。\n${state.message}` : 'モデルを読み込み中…'}
            </Text>
          </View>
        )}
      </View>
      <View style={styles.actions}>
        {expressionButtons.map(([name, label]) => (
          <Button
            key={name}
            title={label}
            color={displayedExpression === name ? '#2752a1' : '#49617f'}
            disabled={state.type !== 'ready' || (name !== 'neutral' && !state.expressions.includes(name))}
            onPress={() => setExpression(name)}
          />
        ))}
        <Button title="再読み込み" onPress={recreateViewer} />
      </View>
      <Chat provider={provider} onExpression={setExpression} onSpeechActive={setSpeechActive} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    paddingTop: (NativeStatusBar.currentHeight ?? 0) + 12,
    paddingBottom: 32,
    paddingHorizontal: 16,
    gap: 12,
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  engine: {
    color: '#49617f',
  },
  viewer: {
    flex: 1,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#e8eff7',
  },
  webView: {
    backgroundColor: '#e8eff7',
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#e8eff7',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});

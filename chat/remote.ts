import { fetch } from 'expo/fetch';
import type { LLMProvider } from './provider';

const idleTimeoutMs = 10_000;
const connectionError = '自宅 PC に接続できません。PC と推論サーバーが起動したら再送してください。';

export function createRemoteProvider(baseUrl: string, model: string): LLMProvider {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  return {
    async *chat(messages, { signal } = {}) {
      if (signal?.aborted) return;

      const request = new AbortController();
      const stop = () => request.abort();
      signal?.addEventListener('abort', stop, { once: true });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const setDeadline = () => {
        clearTimeout(timer);
        timer = setTimeout(stop, idleTimeoutMs);
      };
      setDeadline();

      try {
        let response: Awaited<ReturnType<typeof fetch>>;
        try {
          response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
            redirect: 'error',
            body: JSON.stringify({
              model,
              messages,
              stream: true,
              max_tokens: 128,
            }),
            signal: request.signal,
          });
        } catch {
          throw new Error(connectionError);
        }

        if (!response.ok) {
          throw new Error(response.status === 503
            ? '推論サーバーを準備中です。しばらくしてから再送してください。'
            : `推論サーバーがエラーを返しました (HTTP ${response.status})。`);
        }
        if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
          throw new Error('推論サーバーから応答ストリームを受け取れませんでした。');
        }

        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let pending = '';
        let event: string[] = [];
        let receivedText = false;
        try {
          while (!request.signal.aborted) {
            setDeadline();
            const { done, value } = await reader.read().catch(() => {
              throw new Error('推論サーバーとの接続が途中で切れました。');
            });
            if (done) break;
            pending += value;
            let newline = pending.indexOf('\n');
            while (newline >= 0) {
              const line = pending.slice(0, newline).replace(/\r$/, '');
              pending = pending.slice(newline + 1);
              newline = pending.indexOf('\n');
              if (line.startsWith('data:')) {
                event.push(line.slice(5).replace(/^ /, ''));
              } else if (!line && event.length) {
                const data = event.join('\n');
                event = [];
                if (data === '[DONE]') {
                  if (!receivedText) throw new Error('推論サーバーの返答が空でした。');
                  return;
                }
                const parsed = JSON.parse(data);
                if (parsed.error) throw new Error('推論サーバーで生成に失敗しました。');
                const content = parsed.choices?.[0]?.delta?.content;
                if (typeof content === 'string' && content) {
                  receivedText = true;
                  clearTimeout(timer);
                  yield content;
                  setDeadline();
                }
              }
            }
          }
          if (!signal?.aborted) throw new Error('推論サーバーとの接続が途中で切れました。');
        } finally {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
      }
    },
  };
}

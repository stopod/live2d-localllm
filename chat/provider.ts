export type Message = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export interface LLMProvider {
  chat(messages: Message[], options?: { signal?: AbortSignal }): AsyncIterable<string>;
}

const chunks = ['こんにちは。[ha', 'ppy]ここでメッセージを', '受け取れました。', 'また話しかけてくださいね。'];

function waitForChunk(signal?: AbortSignal) {
  return new Promise<boolean>((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve(true);
    }, 650);

    function stop() {
      clearTimeout(timer);
      resolve(false);
    }

    signal?.addEventListener('abort', stop, { once: true });
  });
}

export const dummyProvider: LLMProvider = {
  async *chat(_messages, { signal } = {}) {
    for (const chunk of chunks) {
      if (!(await waitForChunk(signal)) || signal?.aborted) return;
      yield chunk;
    }
  },
};

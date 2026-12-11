import { initLlama, type LlamaContext } from 'llama.rn';
import type { LLMProvider } from './provider';

const contextSize = 2048;
const replyTokens = 128;

export function createOnDeviceProvider(model: string): LLMProvider {
  let loaded: Promise<LlamaContext> | undefined;
  let running = false;

  return {
    async *chat(messages, { signal } = {}) {
      if (signal?.aborted) return;
      if (running) throw new Error('前の応答の終了を待ってください。');
      running = true;

      try {
        if (!loaded) {
          const started = Date.now();
          loaded = initLlama({
            model,
            n_ctx: contextSize,
            n_batch: 128,
            n_threads: 4,
            n_parallel: 1,
            n_gpu_layers: 0,
            use_mmap: true,
          }).then((context) => {
            if (__DEV__) console.info(`[llama.rn] モデル読み込み ${Date.now() - started} ms`);
            return context;
          }).catch((error: unknown) => {
            loaded = undefined;
            throw error;
          });
        }
        const context = await loaded;
        if (signal?.aborted) return;

        const system = messages.filter(({ role }) => role === 'system');
        const recent = messages.filter(({ role }) => role !== 'system');
        let prompt: string;
        while (true) {
          const formatted = await context.getFormattedChat([...system, ...recent], undefined, {
            jinja: true,
            enable_thinking: false,
          });
          const { tokens } = await context.tokenize(formatted.prompt);
          if (signal?.aborted) return;
          if (tokens.length <= contextSize - replyTokens - 16) {
            prompt = formatted.prompt;
            break;
          }
          if (recent.length < 2) throw new Error('メッセージを短くしてから再送してください。');
          recent.shift();
          while (recent[0]?.role === 'assistant') recent.shift();
        }

        let buffered = '';
        let wake: (() => void) | undefined;
        let finished = false;
        let failure: unknown;
        let stopping: Promise<void> | undefined;
        const notify = () => { wake?.(); };
        const completion = context.completion({
          prompt,
          n_predict: replyTokens,
          stop: ['<|im_end|>', '<|endoftext|>'],
        }, ({ token }) => {
          if (signal?.aborted) return;
          buffered += token;
          notify();
        }).catch((error: unknown) => {
          failure = error;
        }).finally(() => {
          finished = true;
          notify();
        });
        const stop = () => {
          notify();
          stopping ??= Promise.resolve()
            .then(() => context.stopCompletion())
            .catch((error: unknown) => {
              if (__DEV__) console.warn('[llama.rn] 停止エラー', error);
            });
        };
        signal?.addEventListener('abort', stop, { once: true });

        try {
          while (!signal?.aborted) {
            if (buffered) {
              const chunk = buffered;
              buffered = '';
              yield chunk;
            } else if (finished) {
              if (failure) throw failure;
              break;
            } else {
              await new Promise<void>((resolve) => { wake = resolve; });
              wake = undefined;
            }
          }
        } finally {
          signal?.removeEventListener('abort', stop);
          if (!finished && !signal?.aborted) stop();
          await completion;
          await stopping;
        }
      } finally {
        running = false;
      }
    },
  };
}

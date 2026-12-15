import { env, pipeline, TextStreamer } from './vendor/transformers/transformers.mjs';

const checkpoint = 'onnx-community/Qwen2.5-0.5B-Instruct';
const revision = '22942cb7d7ba4cc81bb4673549ca4d4614469b5e';
env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = new URL('./vendor/transformers/', import.meta.url).href;
let generator;

self.onmessage = async ({ data: { action, messages, device } }) => {
  try {
    if (action === 'load') {
      generator = await pipeline('text-generation', checkpoint, {
        device, revision, dtype: 'q4',
        progress_callback: ({ status, file, loaded, total }) =>
          postMessage({ event: 'progress', status, file, loaded, total }),
      });
      postMessage({ event: 'ready' });
    } else if (action === 'generate') {
      const prompt = generator.tokenizer.apply_chat_template(messages, { tokenize: false, add_generation_prompt: true });
      const [result] = await generator(prompt, {
        add_special_tokens: false,
        max_new_tokens: 96,
        do_sample: false,
        repetition_penalty: 1.12,
        return_full_text: false,
        streamer: new TextStreamer(generator.tokenizer, {
          skip_prompt: true, skip_special_tokens: true,
          callback_function: token => postMessage({ event: 'token', token }),
        }),
      });
      postMessage({ event: 'done', answer: result.generated_text });
    }
  } catch (error) {
    postMessage({ event: 'error', message: error.message || String(error) });
  }
};

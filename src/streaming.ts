import type { ChatCompletionChunk as GeneratedChatCompletionChunk } from "./generated";

export type ChatCompletionChunk = GeneratedChatCompletionChunk;

/**
 * Iterate over Server-Sent Events, yielding the data payload for each `data:` line.
 */
export async function* parseEventStream(
  response: Response,
  options?: { signal?: AbortSignal },
): AsyncGenerator<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    return;
  }

  const decoder = new TextDecoder();
  let buffer = "";
  const signal = options?.signal;
  const abortHandler = () => {
    reader.cancel().catch(() => undefined);
  };
  signal?.addEventListener("abort", abortHandler, { once: true });

  while (true) {
    const { value, done } = await reader.read();
    if (done || signal?.aborted) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";

    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith(":")) {
        continue;
      }
      if (line.startsWith("data:")) {
        yield line.slice(5).trim();
      }
    }
  }

  const tail = decoder.decode();
  if (tail) {
    buffer += tail;
  }
  const remaining = buffer.split(/\r?\n/);
  for (const raw of remaining) {
    const line = raw.trim();
    if (!line || line.startsWith(":")) {
      continue;
    }
    if (line.startsWith("data:")) {
      yield line.slice(5).trim();
    }
  }
  signal?.removeEventListener("abort", abortHandler);
}

/**
 * Convert an SSE response into chat completion chunks. Stops when `[DONE]` is received.
 */
export async function* parseChatCompletionStream(
  response: Response,
  options?: { signal?: AbortSignal },
): AsyncGenerator<ChatCompletionChunk> {
  for await (const payload of parseEventStream(response, options)) {
    if (payload === "[DONE]") {
      return;
    }

    try {
      const parsed = JSON.parse(payload) as ChatCompletionChunk;
      yield parsed;
    } catch (error) {
      console.warn("Skipping malformed SSE payload", { payload, error });
    }
  }
}

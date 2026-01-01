export {
  AIServiceClient,
  AIServiceError,
  type AIServiceClientOptions,
} from "./client";

export {
  parseEventStream,
  parseChatCompletionStream,
  type ChatCompletionChunk as StreamChunk,
} from "./streaming";

export type {
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatCompletionChunk,
  ErrorResponse,
  Model,
  ModelsListResponse,
} from "./generated";

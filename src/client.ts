import { parseChatCompletionStream } from "./streaming";
import type {
  ChatCompletionChunk,
  ChatCompletionRequest,
  ChatCompletionResponse,
  ErrorResponse,
  Model,
  ModelsListResponse,
} from "./generated";

type RequestContext = {
  operationId: string;
  url: string;
  method: string;
};

type RequestInterceptor = (
  request: RequestInit,
  context: RequestContext,
) => Promise<RequestInit> | RequestInit;

type ResponseInterceptor = (
  response: Response,
  context: RequestContext,
) => Promise<Response> | Response;

type OAuth2TokenProvider = () => Promise<string> | string;

export type AIServiceClientOptions = {
  baseUrl?: string;
  apiKey?: string;
  tokenProvider?: OAuth2TokenProvider;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  interceptors?: {
    request?: RequestInterceptor[];
    response?: ResponseInterceptor[];
  };
};

export class AIServiceError extends Error {
  public readonly status: number;
  public readonly code?: string | null;
  public readonly type?: string;
  public readonly response?: ErrorResponse;

  constructor(message: string, status: number, response?: ErrorResponse) {
    super(message);
    this.name = "AIServiceError";
    this.status = status;
    this.response = response;
    this.code = response?.error?.code ?? undefined;
    this.type = response?.error?.type;
  }
}

export class AIServiceClient {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly tokenProvider?: OAuth2TokenProvider;
  private readonly timeoutMs?: number;
  private readonly fetchImpl: typeof fetch;
  private readonly requestInterceptors: RequestInterceptor[];
  private readonly responseInterceptors: ResponseInterceptor[];

  constructor(options: AIServiceClientOptions = {}) {
    this.baseUrl =
      options.baseUrl?.replace(/\/$/, "") ?? "https://api.m14.ai/v1";
    this.apiKey = options.apiKey;
    this.tokenProvider = options.tokenProvider;
    this.timeoutMs = options.timeoutMs;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.requestInterceptors = options.interceptors?.request ?? [];
    this.responseInterceptors = options.interceptors?.response ?? [];
  }

  async createChatCompletion(
    body: ChatCompletionRequest,
  ): Promise<ChatCompletionResponse> {
    const ctx: RequestContext = {
      url: `${this.baseUrl}/chat/completions`,
      method: "POST",
      operationId: "createChatCompletion",
    };

    return this.requestJson<ChatCompletionResponse>(ctx, body);
  }

  createChatCompletionStream(
    body: ChatCompletionRequest,
    options?: { signal?: AbortSignal },
  ): AsyncIterable<ChatCompletionChunk> {
    const ctx: RequestContext = {
      url: `${this.baseUrl}/chat/completions`,
      method: "POST",
      operationId: "createChatCompletionStream",
    };

    const requestInit: RequestInit = {
      method: "POST",
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ...body, stream: true }),
      signal: options?.signal,
    };

    const streamPromise = this.fetchStream(ctx, requestInit);

    return {
      async *[Symbol.asyncIterator]() {
        const stream = await streamPromise;
        for await (const chunk of stream) {
          yield chunk;
        }
      },
    };
  }

  async listModels(): Promise<ModelsListResponse> {
    const ctx: RequestContext = {
      url: `${this.baseUrl}/models`,
      method: "GET",
      operationId: "listModels",
    };

    return this.requestJson<ModelsListResponse>(ctx);
  }

  async getModel(modelId: string): Promise<Model> {
    const ctx: RequestContext = {
      url: `${this.baseUrl}/models/${encodeURIComponent(modelId)}`,
      method: "GET",
      operationId: "getModel",
    };

    return this.requestJson<Model>(ctx);
  }

  private async requestJson<T>(
    context: RequestContext,
    body?: unknown,
  ): Promise<T> {
    const requestInit: RequestInit = {
      method: context.method,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    };

    const response = await this.fetchWithInterceptors(context, requestInit);
    if (!response.ok) {
      throw await this.toError(response);
    }

    return (await response.json()) as T;
  }

  private async fetchStream(
    context: RequestContext,
    request: RequestInit,
  ): Promise<AsyncIterable<ChatCompletionChunk>> {
    const response = await this.fetchWithInterceptors(context, request);
    if (!response.ok) {
      throw await this.toError(response);
    }

    return parseChatCompletionStream(response, {
      signal: request.signal as AbortSignal | undefined,
    });
  }

  private async fetchWithInterceptors(
    context: RequestContext,
    request: RequestInit,
  ): Promise<Response> {
    const headers = new Headers(request.headers ?? {});
    const authHeader = await this.resolveAuthHeader();
    if (authHeader) {
      headers.set("Authorization", authHeader);
    }

    const withAuth: RequestInit = {
      ...request,
      headers,
    };

    const requestWithInterceptors = await this.applyRequestInterceptors(
      withAuth,
      context,
    );
    const { finalRequest, clearTimeoutRef } = this.applyTimeout(
      requestWithInterceptors,
    );

    try {
      const response = await this.fetchImpl(context.url, finalRequest);
      return this.applyResponseInterceptors(response, context);
    } finally {
      clearTimeoutRef();
    }
  }

  private async resolveAuthHeader(): Promise<string | undefined> {
    if (this.apiKey) {
      return `Bearer ${this.apiKey}`;
    }

    if (this.tokenProvider) {
      const token = await this.tokenProvider();
      if (token) {
        return `Bearer ${token}`;
      }
    }

    return undefined;
  }

  private async applyRequestInterceptors(
    init: RequestInit,
    context: RequestContext,
  ): Promise<RequestInit> {
    let current = init;
    for (const interceptor of this.requestInterceptors) {
      current = await interceptor(current, context);
    }
    return current;
  }

  private async applyResponseInterceptors(
    response: Response,
    context: RequestContext,
  ): Promise<Response> {
    let current = response;
    for (const interceptor of this.responseInterceptors) {
      current = await interceptor(current, context);
    }
    return current;
  }

  private applyTimeout(init: RequestInit): {
    finalRequest: RequestInit;
    clearTimeoutRef: () => void;
  } {
    if (!this.timeoutMs || this.timeoutMs <= 0) {
      return {
        finalRequest: init,
        clearTimeoutRef: () => {
          /* noop */
        },
      };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    if (init.signal) {
      init.signal.addEventListener("abort", () => controller.abort(), {
        once: true,
      });
    }

    return {
      finalRequest: {
        ...init,
        signal: controller.signal,
      },
      clearTimeoutRef: () => clearTimeout(timeoutId),
    };
  }

  private async toError(response: Response): Promise<AIServiceError> {
    try {
      const parsed = (await response.json()) as ErrorResponse;
      const message = parsed?.error?.message ?? response.statusText;
      return new AIServiceError(message, response.status, parsed);
    } catch (_) {
      return new AIServiceError(response.statusText, response.status);
    }
  }
}

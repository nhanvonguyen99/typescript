# M14 AI Service TypeScript Client

TypeScript client for the OpenAI-compatible endpoints of the M14 AI Service. Generated from `specs/004-openapi-client-codegen/contracts/openapi-compatible.yaml` with `@hey-api/openapi-ts`, plus hand-written streaming helpers and interceptors.

## Install

- **AI Portal download (preferred):**
  - Download the npm tarball from the Portal downloads page (`/client-downloads`) or from the repo at `src/m14.AIService.Portal/public/clients/m14-aiservice-client-<VERSION>.tgz`.
  - `npm install ../src/m14.AIService.Portal/public/clients/m14-aiservice-client-<VERSION>.tgz`
- **Registry (if published):** `npm install m14-aiservice-client`

## Quickstart (API key)

```typescript
import { AIServiceClient } from "m14-aiservice-client";

const client = new AIServiceClient({
  apiKey: process.env.M14_API_KEY!,
  baseUrl: "https://api.m14.ai/v1", // optional; this is the default
});

const response = await client.createChatCompletion({
  model: "gpt-4",
  messages: [
    { role: "system", content: "You are a helpful assistant." },
    { role: "user", content: "Summarize the news." },
  ],
});

console.log(response.choices[0]?.message?.content);
```

## Streaming with cancellation

```typescript
const abort = new AbortController();
const stream = client.createChatCompletionStream(
  {
    model: "gpt-4",
    messages: [{ role: "user", content: "Write a short poem." }],
  },
  { signal: abort.signal },
);

setTimeout(() => abort.abort(), 10_000); // optional timeout

for await (const chunk of stream) {
  process.stdout.write(chunk.choices[0]?.delta?.content ?? "");
}
```

## Authentication

- **API key (Bearer):** pass `apiKey` in the constructor; it is sent as `Authorization: Bearer <key>`.
- **OAuth2 / dynamic tokens:** supply `tokenProvider` to fetch a token before each request:

```typescript
const client = new AIServiceClient({
  tokenProvider: async () =>
    msal.acquireTokenSilent({ scopes: ["api://m14-ai/.default"] }).accessToken,
});
```

## Interceptors (headers, logging, retries)

```typescript
const client = new AIServiceClient({
  apiKey: process.env.M14_API_KEY!,
  interceptors: {
    request: [
      (req, ctx) => ({
        ...req,
        headers: {
          ...req.headers,
          "X-Correlation-ID": crypto.randomUUID(),
        },
      }),
    ],
    response: [
      async (res, ctx) => {
        console.info(`[${ctx.operationId}] ${res.status}`);
        return res;
      },
    ],
  },
});
```

## Configuration reference

- `baseUrl` (default `https://api.m14.ai/v1`)
- `apiKey` or `tokenProvider` (choose one for auth)
- `timeoutMs` (per-request timeout)
- `fetchImpl` (custom fetch for Node/browsers)
- `interceptors.request` / `interceptors.response` for middleware-like hooks

## Regeneration & packaging

- Generate: `./tools/client-codegen/generate-typescript.sh`
- Package: `./tools/client-codegen/package-typescript.sh <VERSION>`

Generated types live in `src/generated/`; runtime helpers and streaming live in `src/`.

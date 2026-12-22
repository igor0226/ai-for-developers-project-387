export class ApiRequestMock {
  readonly url: string;
  readonly method: string;
  readonly body: BodyInit | null;
  readonly signal: AbortSignal | null;

  constructor(input: RequestInfo | URL, init?: RequestInit) {
    this.url =
      typeof input === "object" && input !== null && "url" in input
        ? String(input.url)
        : String(input);
    this.method = init?.method ?? "GET";
    this.body = init?.body ?? null;
    this.signal = init?.signal ?? null;
  }
}

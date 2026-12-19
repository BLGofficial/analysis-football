import type { ApiErrorBody, ApiErrorCode } from "@/types/football";

/** Error shape the UI renders; NETWORK covers offline and unreadable replies. */
export interface ClientError {
  code: ApiErrorCode | "NETWORK";
  message: string;
  retryAfterSeconds?: number;
}

export type JsonOutcome<T> = { ok: true; data: T } | { ok: false; error: ClientError } | { ok: false; aborted: true };

const NETWORK_ERROR: ClientError = { code: "NETWORK", message: "Can't reach the server. Check your connection and try again." };

function isErrorBody(body: unknown): body is ApiErrorBody {
  return !!body && typeof body === "object" && "error" in body && typeof (body as ApiErrorBody).error?.code === "string";
}

/**
 * GETs one of this app's JSON routes. Never throws: aborts, HTTP errors and malformed bodies come
 * back as values so polling loops can decide what to do next.
 * @param isValid shape check for a successful body
 */
export async function getJson<T>(url: string, signal: AbortSignal, isValid: (body: unknown) => body is T): Promise<JsonOutcome<T>> {
  try {
    const response = await fetch(url, { signal, headers: { accept: "application/json" } });
    const body: unknown = await response.json().catch(() => null);
    if (response.ok && isValid(body)) return { ok: true, data: body };
    if (isErrorBody(body)) return { ok: false, error: body.error };
    return { ok: false, error: NETWORK_ERROR };
  } catch (error) {
    if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return { ok: false, aborted: true };
    return { ok: false, error: NETWORK_ERROR };
  }
}

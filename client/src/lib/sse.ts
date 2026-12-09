export type SseMessage = {
  id?: string;
  event?: string;
  data: string;
  retry?: number;
};

export function parseSseBlock(block: string): SseMessage | null {
  const lines = block.replace(/\r/g, "").split("\n");
  const data: string[] = [];
  let id: string | undefined;
  let event: string | undefined;
  let retry: number | undefined;

  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    const separator = line.indexOf(":");
    const field = separator === -1 ? line : line.slice(0, separator);
    const rawValue = separator === -1 ? "" : line.slice(separator + 1);
    const value = rawValue.startsWith(" ") ? rawValue.slice(1) : rawValue;

    if (field === "data") data.push(value);
    else if (field === "id") id = value;
    else if (field === "event") event = value;
    else if (field === "retry") {
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed >= 0) retry = parsed;
    }
  }

  if (data.length === 0 && !event && !id) return null;

  return { id, event, data: data.join("\n"), retry };
}

export async function consumeSseResponse(
  response: Response,
  onMessage: (message: SseMessage) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!response.body) throw new Error("SSE_BODY_UNAVAILABLE");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    if (signal?.aborted) {
      await reader.cancel();
      return;
    }

    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, "\n");

    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const message = parseSseBlock(block);
      if (message) onMessage(message);
      boundary = buffer.indexOf("\n\n");
    }

    if (done) break;
  }

  if (buffer.trim()) {
    const message = parseSseBlock(buffer);
    if (message) onMessage(message);
  }
}

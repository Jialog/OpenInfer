// Read upstream SSE directly so an interrupted body rejects the active read.
export async function* inferenceLines(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  try {
    while (true) {
      const {value, done} = await reader.read();
      buffered += decoder.decode(value, {stream: !done});
      const lines = buffered.split('\n');
      buffered = lines.pop()!;
      for (const line of lines) yield line;
      if (done) break;
    }
    if (buffered) yield buffered;
  } finally {
    reader.releaseLock();
  }
}

export type LspMessage = {
  id?: number | string | null;
  method?: string;
  params?: { command?: string; arguments?: Array<{ uri: string }>; uri?: string };
  result?: unknown;
};

export type ProxyEvent = {
  event: string;
  session: number;
  pid?: number | null;
};

// Decode frames for observation while forwarding the exact original bytes.
export function frames(accept: (message: LspMessage, frame: Buffer) => void) {
  let buffered = Buffer.alloc(0);
  return (chunk: Uint8Array) => {
    buffered = Buffer.concat([buffered, chunk]);
    for (;;) {
      const split = buffered.indexOf('\r\n\r\n');
      if (split === -1) return;
      const match = /^Content-Length:\s*(\d+)\s*$/im.exec(buffered.subarray(0, split).toString('ascii'));
      if (!match) throw new Error('Missing Content-Length in captured LSP stream');
      const end = split + 4 + Number(match[1]);
      if (buffered.length < end) return;
      const frame = buffered.subarray(0, end);
      const message: LspMessage = JSON.parse(buffered.subarray(split + 4, end).toString('utf8'));
      buffered = buffered.subarray(end);
      accept(message, frame);
    }
  };
}

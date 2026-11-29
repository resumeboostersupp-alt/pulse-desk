// Decoder for Yahoo's streaming quote feed (wss://streamer.finance.yahoo.com).
// It needs no key and carries stocks, funds, futures and currencies while
// their markets are open. Each message is a small protobuf record, base64
// encoded; only the handful of fields the board needs are read.
//
// The feed is unofficial. If it changes shape, decodeTick returns null and the
// board falls back to its 15-second poll.

export const LIVE_FEED_URL = "wss://streamer.finance.yahoo.com/?version=2";

export type Tick = {
  id: string;
  price: number;
  /** Milliseconds since 1970. */
  time: number;
  /** Percent change from the previous close, when the feed sends it. */
  changePercent: number | null;
  /** 0 before the open, 1 regular hours, 2 after the close, 3 extended. */
  session: number | null;
};

function bytesOf(base64: string): Uint8Array {
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Reads one feed record. Returns null for anything that is not a usable price. */
export function decodeTick(base64: string): Tick | null {
  let bytes: Uint8Array;
  try {
    bytes = bytesOf(base64);
  } catch {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const varint = (): number | null => {
    let value = 0;
    let scale = 1;
    for (let i = 0; i < 10; i++) {
      if (at >= bytes.length) return null;
      const byte = bytes[at++];
      value += (byte & 0x7f) * scale;
      if (!(byte & 0x80)) return value;
      scale *= 128;
    }
    return null;
  };
  let id: string | null = null;
  let price: number | null = null;
  let time: number | null = null;
  let changePercent: number | null = null;
  let session: number | null = null;
  while (at < bytes.length) {
    const tag = varint();
    if (tag == null) return null;
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (wire === 0) {
      const value = varint();
      if (value == null) return null;
      // Field 3 is the trade time, stored zigzag-encoded.
      if (field === 3) time = value % 2 === 0 ? value / 2 : -(value + 1) / 2;
      if (field === 7) session = value;
    } else if (wire === 5) {
      if (at + 4 > bytes.length) return null;
      const value = view.getFloat32(at, true);
      at += 4;
      if (field === 2) price = value;
      if (field === 8) changePercent = value;
    } else if (wire === 1) {
      if (at + 8 > bytes.length) return null;
      at += 8;
    } else if (wire === 2) {
      const length = varint();
      if (length == null || at + length > bytes.length) return null;
      if (field === 1) id = new TextDecoder().decode(bytes.subarray(at, at + length));
      at += length;
    } else {
      return null;
    }
  }
  if (!id || price == null || !Number.isFinite(price) || price <= 0) return null;
  const stamp = time != null && time > 1e12 ? time : Date.now();
  return { id, price, time: stamp, changePercent: changePercent != null && Number.isFinite(changePercent) ? changePercent : null, session };
}

/** Reads one websocket frame. The feed wraps each record as {"type":"pricing","message":"<base64>"}. */
export function readFrame(data: string): Tick | null {
  try {
    const frame = JSON.parse(data) as { type?: string; message?: string };
    return frame.type === "pricing" && typeof frame.message === "string" ? decodeTick(frame.message) : null;
  } catch {
    return null;
  }
}

/** The close the day's change is measured from. */
export function previousClose(tick: Tick): number | null {
  if (tick.changePercent == null || tick.changePercent <= -99.9) return null;
  const prev = tick.price / (1 + tick.changePercent / 100);
  return Number.isFinite(prev) && prev > 0 ? prev : null;
}

/**
 * A tiny Chrome DevTools Protocol client over the WebSocket that Node ships.
 *
 * Only what this plugin needs: browser-level target management, one flat
 * session, and event subscriptions.
 */

export class CdpError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'CdpError';
    this.code = code;
  }
}

export class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;

    socket.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
      } catch {
        return;
      }
      if (message.id !== undefined) {
        const entry = this.pending.get(message.id);
        if (!entry) return;
        this.pending.delete(message.id);
        if (message.error) {
          entry.reject(new CdpError(message.error.message ?? 'CDP error', message.error.code));
        } else {
          entry.resolve(message.result ?? {});
        }
        return;
      }
      if (message.method) {
        const list = this.listeners.get(message.method);
        if (!list) return;
        for (const handler of list) {
          try {
            handler(message.params ?? {}, message.sessionId);
          } catch {
            /* a listener must not break the socket */
          }
        }
      }
    });

    socket.addEventListener('close', () => {
      this.closed = true;
      for (const [, entry] of this.pending) {
        entry.reject(new CdpError('The browser connection closed.', 'closed'));
      }
      this.pending.clear();
    });
  }

  /** Connect to a ws:// endpoint. */
  static async connect(wsUrl, timeoutMs = 15000) {
    const socket = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        try {
          socket.close();
        } catch {
          /* already closing */
        }
        reject(new CdpError(`Timed out connecting to ${wsUrl}`, 'timeout'));
      }, timeoutMs);
      socket.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
      socket.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new CdpError(`Cannot connect to ${wsUrl}`, 'connect'));
        },
        { once: true },
      );
    });
    return new Cdp(socket);
  }

  send(method, params = {}, sessionId) {
    if (this.closed) return Promise.reject(new CdpError('The browser connection is closed.', 'closed'));
    const id = this.nextId++;
    const message = sessionId ? { id, method, params, sessionId } : { id, method, params };
    const promise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new CdpError(`CDP ${method} timed out`, 'timeout'));
      }, 30000);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
    });
    try {
      this.socket.send(JSON.stringify(message));
    } catch (error) {
      this.pending.delete(id);
      return Promise.reject(new CdpError(error.message, 'send'));
    }
    return promise;
  }

  on(method, handler) {
    const list = this.listeners.get(method) ?? [];
    list.push(handler);
    this.listeners.set(method, list);
    return () => {
      const current = this.listeners.get(method) ?? [];
      const at = current.indexOf(handler);
      if (at !== -1) current.splice(at, 1);
    };
  }

  close() {
    try {
      this.socket.close();
    } catch {
      /* already closed */
    }
    this.closed = true;
  }
}

/** Resolve with the first matching event, or reject on timeout. */
export function once(cdp, method, { sessionId, timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new CdpError(`Timed out waiting for ${method}`, 'timeout'));
    }, timeoutMs);
    const off = cdp.on(method, (params, eventSession) => {
      if (sessionId !== undefined && eventSession !== sessionId) return;
      clearTimeout(timer);
      off();
      resolve(params);
    });
  });
}
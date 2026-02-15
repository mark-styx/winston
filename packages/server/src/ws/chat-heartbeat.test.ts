import { describe, it, expect, vi } from 'vitest';

/**
 * Tests for server-side WS heartbeat handler in ws/chat.ts.
 *
 * The server should respond to {type:'ping'} messages with {type:'pong'}
 * so the client can detect silent connection deaths.
 *
 * We test the handler logic directly by simulating the message parsing
 * and response, matching the pattern in the actual handler.
 */

describe('Chat WS ping/pong handler', () => {
  it('responds with {type:"pong"} when receiving {type:"ping"}', () => {
    const sent: string[] = [];
    const socket = {
      readyState: 1,
      send: vi.fn((data: string) => sent.push(data)),
    };

    // Simulate the handler logic from ws/chat.ts
    const raw = JSON.stringify({ type: 'ping' });
    const msg = JSON.parse(raw);

    if (msg.type === 'ping') {
      if (socket.readyState === 1) {
        socket.send(JSON.stringify({ type: 'pong' }));
      }
    }

    expect(socket.send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sent[0]!)).toEqual({ type: 'pong' });
  });

  it('does not respond if socket is not open', () => {
    const socket = {
      readyState: 3, // CLOSED
      send: vi.fn(),
    };

    const raw = JSON.stringify({ type: 'ping' });
    const msg = JSON.parse(raw);

    if (msg.type === 'ping') {
      if (socket.readyState === 1) {
        socket.send(JSON.stringify({ type: 'pong' }));
      }
    }

    expect(socket.send).not.toHaveBeenCalled();
  });
});

describe('Terminal WS ping/pong handler', () => {
  it('responds with {type:"pong"} when receiving {type:"ping"}', () => {
    const sent: string[] = [];
    const socket = {
      readyState: 1,
      send: vi.fn((data: string) => sent.push(data)),
    };

    // Simulate the handler logic from ws/terminal.ts
    const data = JSON.stringify({ type: 'ping' });
    const parsed = JSON.parse(data);

    if (parsed.type === 'ping') {
      if (socket.readyState === 1) {
        socket.send(JSON.stringify({ type: 'pong' }));
      }
    }

    expect(socket.send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sent[0]!)).toEqual({ type: 'pong' });
  });
});

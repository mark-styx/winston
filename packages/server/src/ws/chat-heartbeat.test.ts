import { describe, it, expect, vi } from 'vitest';
import { handlePing } from './heartbeat.js';

/**
 * Tests for the server-side WS heartbeat handler used by both
 * ws/chat.ts and ws/terminal.ts.
 *
 * The server should respond to {type:'ping'} messages with {type:'pong'}
 * so the client can detect silent connection deaths.
 */

describe('handlePing', () => {
  it('responds with {type:"pong"} when receiving {type:"ping"}', () => {
    const socket = {
      readyState: 1,
      send: vi.fn(),
    };

    const result = handlePing({ type: 'ping' }, socket);

    expect(result).toBe(true);
    expect(socket.send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(socket.send.mock.calls[0]![0])).toEqual({ type: 'pong' });
  });

  it('does not respond if socket is not open', () => {
    const socket = {
      readyState: 3, // CLOSED
      send: vi.fn(),
    };

    const result = handlePing({ type: 'ping' }, socket);

    expect(result).toBe(true); // still returns true (message was handled)
    expect(socket.send).not.toHaveBeenCalled();
  });

  it('returns false for non-ping messages', () => {
    const socket = {
      readyState: 1,
      send: vi.fn(),
    };

    expect(handlePing({ type: 'message' }, socket)).toBe(false);
    expect(handlePing({ type: 'resize' }, socket)).toBe(false);
    expect(handlePing({}, socket)).toBe(false);
    expect(socket.send).not.toHaveBeenCalled();
  });
});

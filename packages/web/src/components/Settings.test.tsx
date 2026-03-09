import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Settings from './Settings';

describe('Settings', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(global, 'fetch').mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/config/server-diagnostics')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            server: { host: '0.0.0.0', port: 3000, origin: 'http://192.168.1.50:3000' },
            auth: { enabled: true, mode: 'token', cookieName: 'winston_auth' },
            access: {
              loopbackUrl: 'http://127.0.0.1:3000',
              lanUrls: ['http://192.168.1.50:3000'],
              bootstrapTokenParam: '?token=<SERVER_AUTH_TOKEN>',
            },
          }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          llm: { baseUrl: 'http://localhost:11434/v1', model: 'llama3', apiKey: '', systemPrompt: '', providers: [] },
          agent: { maxIterations: 10, allowedCommands: ['*'] },
          terminal: { shell: '/bin/zsh', cwd: '/tmp' },
          server: { host: '0.0.0.0', port: 3000 },
          project: { directory: '/tmp' },
          editor: { formatOnSave: true },
          quickCommands: [],
        }),
      } as Response);
    });
  });

  it('renders remote access diagnostics', async () => {
    render(<Settings open={true} onClose={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText('Auth Mode')).toBeInTheDocument();
    });
    expect(screen.getByText('Token required')).toBeInTheDocument();
    expect(screen.getByText('http://127.0.0.1:3000')).toBeInTheDocument();
    expect(screen.getByText('http://192.168.1.50:3000')).toBeInTheDocument();
    expect(screen.getByText(/Browser bootstrap:/)).toBeInTheDocument();
  });
});

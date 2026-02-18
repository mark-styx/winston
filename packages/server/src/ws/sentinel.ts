import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import type { WinstonConfig } from '../config.js';
import { SentinelClient } from '../sentinel/client.js';
import { handlePing } from './heartbeat.js';

export function registerSentinelWs(app: FastifyInstance, config: WinstonConfig) {
  if (!config.sentinel.enabled) return;

  const client = new SentinelClient(config.sentinel.chesterGatewayUrl);
  const clients = new Set<WebSocket>();

  // Track last state for each data type to detect changes
  let lastCluster: string | null = null;
  let lastJobs: string | null = null;
  let lastSessions: string | null = null;
  let lastProposals: string | null = null;

  function broadcast(data: unknown) {
    const message = JSON.stringify(data);
    for (const ws of clients) {
      if (ws.readyState === 1) {
        ws.send(message);
      }
    }
  }

  // Poll Chester gateway and broadcast changes
  let pollTimer: ReturnType<typeof setInterval> | null = null;

  async function pollAll() {
    if (clients.size === 0) {
      stopPolling();
      return;
    }

    // Fetch all data in parallel
    const results = await Promise.allSettled([
      client.getClusterStatus(),
      client.getJobs(),
      client.getSessions(),
      client.getProposals(),
    ]);

    const [clusterResult, jobsResult, sessionsResult, proposalsResult] = results;

    if (clusterResult.status === 'fulfilled') {
      const serialized = JSON.stringify(clusterResult.value);
      if (serialized !== lastCluster) {
        lastCluster = serialized;
        broadcast({ type: 'cluster', data: clusterResult.value });
      }
    } else {
      broadcast({ type: 'error', message: 'Chester gateway unreachable' });
      return; // If cluster fails, gateway is probably down — skip the rest
    }

    if (jobsResult.status === 'fulfilled') {
      const serialized = JSON.stringify(jobsResult.value);
      if (serialized !== lastJobs) {
        lastJobs = serialized;
        broadcast({ type: 'jobs', data: jobsResult.value });
      }
    }

    if (sessionsResult.status === 'fulfilled') {
      const serialized = JSON.stringify(sessionsResult.value);
      if (serialized !== lastSessions) {
        lastSessions = serialized;
        broadcast({ type: 'sessions', data: sessionsResult.value });
      }
    }

    if (proposalsResult.status === 'fulfilled') {
      const serialized = JSON.stringify(proposalsResult.value);
      if (serialized !== lastProposals) {
        lastProposals = serialized;
        broadcast({ type: 'proposals', data: proposalsResult.value });
      }
    }
  }

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(() => void pollAll(), config.sentinel.pollIntervalMs);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function sendCurrent(ws: WebSocket) {
    if (lastCluster) {
      ws.send(JSON.stringify({ type: 'cluster', data: JSON.parse(lastCluster) }));
    }
    if (lastJobs) {
      ws.send(JSON.stringify({ type: 'jobs', data: JSON.parse(lastJobs) }));
    }
    if (lastSessions) {
      ws.send(JSON.stringify({ type: 'sessions', data: JSON.parse(lastSessions) }));
    }
    if (lastProposals) {
      ws.send(JSON.stringify({ type: 'proposals', data: JSON.parse(lastProposals) }));
    }
  }

  app.get('/ws/sentinel', { websocket: true }, (socket) => {
    clients.add(socket);

    // Start polling when first client connects
    if (clients.size === 1) {
      startPolling();
    }

    // Send current state immediately on connect if available
    sendCurrent(socket);

    socket.on('message', (message: Buffer | string) => {
      const data = message.toString();
      try {
        const parsed = JSON.parse(data) as { type?: string };
        if (handlePing(parsed, socket)) return;

        // Handle refresh requests
        if (parsed.type === 'refresh') {
          void pollAll();
        }
      } catch {
        // Ignore non-JSON messages
      }
    });

    socket.on('close', () => {
      clients.delete(socket);
      if (clients.size === 0) {
        stopPolling();
        lastCluster = null;
        lastJobs = null;
        lastSessions = null;
        lastProposals = null;
      }
    });
  });
}

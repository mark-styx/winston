import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import type { WinstonConfig } from '../config.js';
import { SentinelClient } from '../sentinel/client.js';
import type { SentinelRequestStore } from '../sentinel/requests-store.js';
import { handlePing } from './heartbeat.js';

export function registerSentinelWs(app: FastifyInstance, config: WinstonConfig, requestStore?: SentinelRequestStore) {
  if (!config.sentinel.enabled) return;

  const client = new SentinelClient(config.sentinel.chesterGatewayUrl);
  const clients = new Set<WebSocket>();

  // All known Chester URLs to probe during failover (deduplicated)
  const allKnownUrls = [
    ...new Set([
      config.sentinel.chesterGatewayUrl.replace(/\/+$/, ''),
      ...(config.sentinel.fallbackUrls ?? []).map((u: string) => u.replace(/\/+$/, '')),
    ]),
  ];

  // Track last state for each data type to detect changes
  let lastCluster: string | null = null;
  let lastJobs: string | null = null;
  let lastSessions: string | null = null;
  let lastProposals: string | null = null;
  let lastCampaigns: string | null = null;
  let lastElection: string | null = null;
  let lastRequests: string | null = null;

  // SSE streaming state
  let sseController: AbortController | null = null;
  let sseConnected = false;
  let sseReconnectTimer: ReturnType<typeof setTimeout> | null = null;

  // Debounce timer for SSE-triggered polls
  let debouncedPollTimer: ReturnType<typeof setTimeout> | null = null;

  // Leader probe state — prevent concurrent probes
  let probing = false;
  let consecutiveFailures = 0;

  /** Switch the client to a new Chester URL, reconnect SSE, and re-poll. */
  function switchToLeader(newUrl: string) {
    client.setBaseUrl(newUrl);
    disconnectSSE();
    connectSSE();
    lastCluster = null;
    lastJobs = null;
    lastSessions = null;
    lastProposals = null;
    lastCampaigns = null;
    lastElection = null;
    consecutiveFailures = 0;
    void pollAll();
  }

  /**
   * Probe all known URLs (fallbackUrls + original) to find a live Chester.
   * Checks /api/health on each candidate. If one responds, check its
   * /api/election to see if it reports a leader with a different address.
   */
  async function probeForLeader() {
    if (probing || allKnownUrls.length <= 1) return;
    probing = true;
    try {
      const currentUrl = client.getBaseUrl();
      // Probe all candidates except the current (already known dead)
      const candidates = allKnownUrls.filter((u) => u !== currentUrl);
      for (const url of candidates) {
        try {
          const res = await fetch(`${url}/api/health`, {
            signal: AbortSignal.timeout(3000),
          });
          if (res.ok) {
            // Found a live Chester — try to get election info for the canonical leader URL
            try {
              const electionRes = await fetch(`${url}/api/election`, {
                signal: AbortSignal.timeout(3000),
              });
              if (electionRes.ok) {
                const info = (await electionRes.json()) as { leader?: { httpAddress?: string } };
                const leaderUrl = info.leader?.httpAddress?.replace(/\/+$/, '');
                if (leaderUrl && leaderUrl !== currentUrl) {
                  switchToLeader(leaderUrl);
                  return;
                }
              }
            } catch {
              // Election endpoint failed — just use this healthy URL directly
            }
            // Fallback: this URL is healthy, switch to it
            switchToLeader(url);
            return;
          }
        } catch {
          // This candidate is also unreachable, try next
        }
      }
    } finally {
      probing = false;
    }
  }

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

  let gatewayWasOnline: boolean | null = null;

  async function pollAll() {
    if (clients.size === 0) return;

    // Fetch all data in parallel
    const results = await Promise.allSettled([
      client.getClusterStatus(),
      client.getJobs(),
      client.getSessions(),
      client.getProposals(),
      client.getCampaigns(),
      client.getElectionState(),
    ]);

    const [clusterResult, jobsResult, sessionsResult, proposalsResult, campaignsResult, electionResult] = results;

    if (clusterResult.status === 'fulfilled') {
      const serialized = JSON.stringify(clusterResult.value);
      if (serialized !== lastCluster) {
        lastCluster = serialized;
        broadcast({ type: 'cluster', data: clusterResult.value });
      }
    } else {
      consecutiveFailures++;
      // Notify clients gateway is offline (only on state change to avoid spam)
      if (gatewayWasOnline !== false) {
        gatewayWasOnline = false;
        broadcast({ type: 'gateway_status', online: false });
      }
      // After 2 consecutive failures, probe fallback URLs for a live Chester
      if (consecutiveFailures >= 2) {
        void probeForLeader();
      }
      return;
    }

    // Reset failure counter on successful poll
    consecutiveFailures = 0;
    // Notify clients gateway is back online (only on state change)
    if (gatewayWasOnline !== true) {
      gatewayWasOnline = true;
      broadcast({ type: 'gateway_status', online: true });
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

    if (campaignsResult.status === 'fulfilled') {
      const serialized = JSON.stringify(campaignsResult.value);
      if (serialized !== lastCampaigns) {
        lastCampaigns = serialized;
        broadcast({ type: 'campaigns', data: campaignsResult.value });
      }
    }

    if (electionResult.status === 'fulfilled') {
      const serialized = JSON.stringify(electionResult.value);
      if (serialized !== lastElection) {
        lastElection = serialized;
        broadcast({ type: 'election', data: electionResult.value });
      }

      // Dynamic leader rediscovery: if the elected leader's HTTP address
      // differs from our current client target, swap and reconnect.
      const info = electionResult.value;
      if (info.leader?.httpAddress) {
        const leaderUrl = info.leader.httpAddress.replace(/\/+$/, '');
        if (leaderUrl && leaderUrl !== client.getBaseUrl()) {
          switchToLeader(leaderUrl);
        }
      }
    }
  }

  /** Schedule a debounced poll — coalesces rapid SSE events into a single poll. */
  function schedulePoll() {
    if (debouncedPollTimer) clearTimeout(debouncedPollTimer);
    debouncedPollTimer = setTimeout(() => {
      debouncedPollTimer = null;
      void pollAll();
    }, 500);
  }

  function startFallbackPolling() {
    if (pollTimer) return;
    // When SSE is connected, poll infrequently as a safety net.
    // When SSE is down, poll at the configured interval.
    const interval = sseConnected ? 30_000 : config.sentinel.pollIntervalMs;
    pollTimer = setInterval(() => void pollAll(), interval);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (debouncedPollTimer) {
      clearTimeout(debouncedPollTimer);
      debouncedPollTimer = null;
    }
  }

  function restartPolling() {
    stopPolling();
    startFallbackPolling();
  }

  function connectSSE() {
    if (sseController) return;

    sseController = client.streamEvents(
      (eventType, data) => {
        sseConnected = true;
        // Forward the raw event to browser clients
        broadcast({ type: 'event', eventType, data });
        // Trigger a debounced full poll to refresh state
        schedulePoll();
      },
      () => {
        sseConnected = false;
        sseController = null;
        // Switch to fast polling as fallback
        restartPolling();
        // Try to reconnect SSE after 5 seconds
        if (clients.size > 0 && !sseReconnectTimer) {
          sseReconnectTimer = setTimeout(() => {
            sseReconnectTimer = null;
            if (clients.size > 0) connectSSE();
          }, 5000);
        }
      },
    );

    // Switch to slow polling since SSE provides real-time updates
    restartPolling();
  }

  function disconnectSSE() {
    if (sseController) {
      sseController.abort();
      sseController = null;
    }
    sseConnected = false;
    if (sseReconnectTimer) {
      clearTimeout(sseReconnectTimer);
      sseReconnectTimer = null;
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
    if (lastCampaigns) {
      ws.send(JSON.stringify({ type: 'campaigns', data: JSON.parse(lastCampaigns) }));
    }
    if (lastElection) {
      ws.send(JSON.stringify({ type: 'election', data: JSON.parse(lastElection) }));
    }
    if (lastRequests) {
      ws.send(JSON.stringify({ type: 'requests', data: JSON.parse(lastRequests) }));
    }
  }

  function syncRequests() {
    if (!requestStore || clients.size === 0) return;
    const next = JSON.stringify(requestStore.listRequests({}));
    if (next === lastRequests) return;
    lastRequests = next;
    broadcast({ type: 'requests', data: JSON.parse(next) });
  }

  const unsubscribeRequests = requestStore?.subscribe((event) => {
    if (clients.size === 0) return;
    broadcast({
      type: 'request_event',
      eventType: event.type,
      data: event,
    });
    syncRequests();
  });

  app.get('/ws/sentinel', { websocket: true }, (socket) => {
    clients.add(socket);

    // Start streaming + polling when first client connects
    if (clients.size === 1) {
      connectSSE();
      startFallbackPolling();
      // Immediate poll on first connect
      void pollAll();
      syncRequests();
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
        disconnectSSE();
        stopPolling();
        lastCluster = null;
        lastJobs = null;
        lastSessions = null;
        lastProposals = null;
        lastCampaigns = null;
        lastElection = null;
        lastRequests = null;
      }
    });
  });

  app.addHook('onClose', (_instance, done) => {
    unsubscribeRequests?.();
    done();
  });
}

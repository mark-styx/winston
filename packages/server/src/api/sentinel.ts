import type { FastifyInstance } from 'fastify';
import type { WinstonConfig } from '../config.js';
import { SentinelClient } from '../sentinel/client.js';

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) return err.message;
  return fallback;
}

export function registerSentinelApi(app: FastifyInstance, config: WinstonConfig) {
  if (!config.sentinel.enabled) return;

  const client = new SentinelClient(config.sentinel.chesterGatewayUrl);

  // Cluster overview
  app.get('/api/sentinel/cluster', async (_req, reply) => {
    try {
      return await client.getClusterStatus();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to reach Chester gateway') });
    }
  });

  // List nodes
  app.get('/api/sentinel/nodes', async (_req, reply) => {
    try {
      return await client.getNodes();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch nodes') });
    }
  });

  // Metrics (time-series snapshots + summaries)
  app.get('/api/sentinel/metrics', async (_req, reply) => {
    try {
      return await client.getMetrics();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch metrics') });
    }
  });

  // List jobs
  app.get('/api/sentinel/jobs', async (_req, reply) => {
    try {
      return await client.getJobs();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch jobs') });
    }
  });

  // Cancel a job
  app.post<{ Params: { id: string } }>('/api/sentinel/jobs/:id/cancel', async (req, reply) => {
    try {
      return await client.cancelJob(req.params.id);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to cancel job') });
    }
  });

  // List sessions
  app.get('/api/sentinel/sessions', async (_req, reply) => {
    try {
      return await client.getSessions();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch sessions') });
    }
  });

  // Cancel a session
  app.post<{ Params: { id: string } }>('/api/sentinel/sessions/:id/cancel', async (req, reply) => {
    try {
      return await client.cancelSession(req.params.id);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to cancel session') });
    }
  });

  // List proposals
  app.get('/api/sentinel/proposals', async (_req, reply) => {
    try {
      return await client.getProposals();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch proposals') });
    }
  });

  // Review a proposal (approve or reject)
  app.post<{ Params: { id: string }; Body: { action: 'approve' | 'reject'; notes?: string } }>(
    '/api/sentinel/proposals/:id/review',
    async (req, reply) => {
      const { action, notes } = req.body;
      if (action !== 'approve' && action !== 'reject') {
        return reply.status(400).send({ error: 'action must be "approve" or "reject"' });
      }
      try {
        await client.reviewProposal(req.params.id, action, notes);
        return { success: true };
      } catch (err: unknown) {
        return reply.status(502).send({ error: errorMessage(err, 'Failed to review proposal') });
      }
    },
  );

  // Submit a feature for planning
  app.post<{ Body: { title: string; description?: string; priority?: string } }>(
    '/api/sentinel/features',
    async (req, reply) => {
      const { title, description, priority } = req.body;
      if (!title) {
        return reply.status(400).send({ error: 'title is required' });
      }
      try {
        return await client.submitFeature(title, description, priority);
      } catch (err: unknown) {
        return reply.status(502).send({ error: errorMessage(err, 'Failed to submit feature') });
      }
    },
  );

  // Refine a feature idea with AI
  app.post<{ Body: { rawIdea: string } }>('/api/sentinel/features/refine', async (req, reply) => {
    const { rawIdea } = req.body;
    if (!rawIdea) {
      return reply.status(400).send({ error: 'rawIdea is required' });
    }
    try {
      return await client.refineFeature(rawIdea);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to refine feature') });
    }
  });

  // --- Node action endpoints ---

  // Drain a node
  app.post<{ Params: { id: string } }>('/api/sentinel/nodes/:id/drain', async (req, reply) => {
    try {
      return await client.drainNode(req.params.id);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to drain node') });
    }
  });

  // Kick a node
  app.post<{ Params: { id: string } }>('/api/sentinel/nodes/:id/kick', async (req, reply) => {
    try {
      return await client.kickNode(req.params.id);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to kick node') });
    }
  });

  // --- Campaign endpoints ---

  // List campaigns
  app.get('/api/sentinel/campaigns', async (_req, reply) => {
    try {
      return await client.getCampaigns();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch campaigns') });
    }
  });

  // Get campaign detail
  app.get<{ Params: { id: string } }>('/api/sentinel/campaigns/:id', async (req, reply) => {
    try {
      return await client.getCampaign(req.params.id);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch campaign') });
    }
  });

  // Start new campaign
  app.post<{
    Body: {
      northStarPath?: string;
      northStarYaml?: string;
      mode?: string;
      budget?: number;
      cluster?: boolean;
    };
  }>('/api/sentinel/campaigns', async (req, reply) => {
    try {
      return await client.startCampaign(req.body);
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to start campaign') });
    }
  });

  // Pause campaign
  app.post<{ Params: { id: string } }>('/api/sentinel/campaigns/:id/pause', async (req, reply) => {
    try {
      await client.pauseCampaign(req.params.id);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to pause campaign') });
    }
  });

  // Resume campaign
  app.post<{ Params: { id: string } }>('/api/sentinel/campaigns/:id/resume', async (req, reply) => {
    try {
      await client.resumeCampaign(req.params.id);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to resume campaign') });
    }
  });

  // Stop campaign
  app.post<{ Params: { id: string } }>('/api/sentinel/campaigns/:id/stop', async (req, reply) => {
    try {
      await client.stopCampaign(req.params.id);
      return { success: true };
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to stop campaign') });
    }
  });

  // Get campaign templates
  app.get('/api/sentinel/campaigns/templates', async (_req, reply) => {
    try {
      return await client.getCampaignTemplates();
    } catch (err: unknown) {
      return reply.status(502).send({ error: errorMessage(err, 'Failed to fetch templates') });
    }
  });
}

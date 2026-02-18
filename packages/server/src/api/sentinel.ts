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
}

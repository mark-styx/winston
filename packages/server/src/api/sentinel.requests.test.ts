import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import { registerSentinelApi } from './sentinel.js';
import type { WinstonConfig } from '../config.js';

const testConfig: WinstonConfig = {
  server: { port: 0, host: '127.0.0.1', authToken: '' },
  llm: { baseUrl: '', apiKey: '', model: '', systemPrompt: '', providers: [] },
  agent: { maxIterations: 1, allowedCommands: [] },
  terminal: { shell: '/bin/sh', cwd: '/tmp' },
  project: { directory: '/tmp/winston-project' },
  cli: { claudePath: '', cursorPath: '' },
  chat: {
    maxMessages: 500,
    maxDisplayItems: 500,
    archiveThreshold: 1000,
    compressionEnabled: true,
    archiveDirectory: '/tmp',
  },
  editor: { formatOnSave: false, historyEnabled: false, historyMaxSnapshots: 20 },
  sentinel: { enabled: true, chesterGatewayUrl: 'http://localhost:50053', pollIntervalMs: 5000, fallbackUrls: [] },
  quickCommands: [],
};

let app: ReturnType<typeof Fastify>;

beforeAll(async () => {
  app = Fastify({ logger: false });
  registerSentinelApi(app, testConfig);
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

describe('Sentinel request tracking API', () => {
  it('lists default project', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/sentinel/projects' });
    expect(res.statusCode).toBe(200);
    const projects = res.json() as Array<{ id: string; path: string }>;
    expect(projects.length).toBeGreaterThan(0);
    expect(projects[0]).toBeDefined();
    expect(projects[0]!.path).toBe('/tmp/winston-project');
  });

  it('creates a project and request, then updates and lists events', async () => {
    const createProjectRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/projects',
      payload: {
        name: 'Winston',
        path: '/Users/mark/sentinel/winston',
        repoUrl: 'https://github.com/Cleboost/Rustmius',
      },
    });
    expect(createProjectRes.statusCode).toBe(200);
    const project = createProjectRes.json() as { id: string };

    const createRequestRes = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      payload: {
        projectId: project.id,
        type: 'feature',
        title: 'Add project-scoped request tracking',
        description: 'Users should track feedback end-to-end',
        priority: 'high',
        impactArea: 'ux',
      },
    });
    expect(createRequestRes.statusCode).toBe(200);
    const request = createRequestRes.json() as { id: string; status: string; priority: string };
    expect(request.status).toBe('new');
    expect(request.priority).toBe('high');

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests?projectId=${project.id}&status=new&type=feature`,
    });
    expect(listRes.statusCode).toBe(200);
    const listed = listRes.json() as Array<{ id: string }>;
    expect(listed.some((entry) => entry.id === request.id)).toBe(true);

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/sentinel/requests/${request.id}`,
      payload: {
        status: 'triaged',
        assignee: 'owner-1',
        actor: 'triage-user',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = patchRes.json() as { status: string; assignee: string };
    expect(updated.status).toBe('triaged');
    expect(updated.assignee).toBe('owner-1');

    const eventsRes = await app.inject({
      method: 'GET',
      url: `/api/sentinel/requests/${request.id}/events`,
    });
    expect(eventsRes.statusCode).toBe(200);
    const events = eventsRes.json() as Array<{ eventType: string }>;
    expect(events.length).toBe(2);
    expect(events[0]).toBeDefined();
    expect(events[1]).toBeDefined();
    expect(events[0]!.eventType).toBe('created');
    expect(events[1]!.eventType).toBe('updated');
  });

  it('rejects request creation without projectId', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/sentinel/requests',
      payload: {
        type: 'feature',
        title: 'missing project',
      },
    });
    expect(res.statusCode).toBe(400);
  });
});

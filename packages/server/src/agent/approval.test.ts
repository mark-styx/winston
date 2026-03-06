import { describe, it, expect } from 'vitest';
import { TOOLS_REQUIRING_APPROVAL, generateRequestId } from './approval.js';

describe('Approval Protocol', () => {
  describe('TOOLS_REQUIRING_APPROVAL', () => {
    it('includes write_file', () => {
      expect(TOOLS_REQUIRING_APPROVAL.has('write_file')).toBe(true);
    });

    it('includes delete_file', () => {
      expect(TOOLS_REQUIRING_APPROVAL.has('delete_file')).toBe(true);
    });

    it('includes run_command', () => {
      expect(TOOLS_REQUIRING_APPROVAL.has('run_command')).toBe(true);
    });

    it('does not include read_file', () => {
      expect(TOOLS_REQUIRING_APPROVAL.has('read_file')).toBe(false);
    });

    it('does not include list_directory', () => {
      expect(TOOLS_REQUIRING_APPROVAL.has('list_directory')).toBe(false);
    });
  });

  describe('generateRequestId', () => {
    it('generates unique IDs', () => {
      const id1 = generateRequestId();
      const id2 = generateRequestId();
      expect(id1).not.toBe(id2);
    });

    it('starts with "approval_"', () => {
      const id = generateRequestId();
      expect(id.startsWith('approval_')).toBe(true);
    });

    it('includes timestamp', () => {
      const before = Date.now();
      const id = generateRequestId();
      const after = Date.now();
      const timestamp = parseInt(id.split('_')[1]!, 10);
      expect(timestamp).toBeGreaterThanOrEqual(before);
      expect(timestamp).toBeLessThanOrEqual(after);
    });
  });

  describe('ApprovalRequest message', () => {
    it('has correct structure', () => {
      const request = {
        type: 'approval_request' as const,
        requestId: 'test-123',
        agentName: 'TestAgent',
        action: 'Execute write_file',
        toolName: 'write_file',
        toolArgs: { path: '/test/file.ts' },
        timestamp: Date.now(),
      };

      expect(request.type).toBe('approval_request');
      expect(request.requestId).toBe('test-123');
      expect(request.agentName).toBe('TestAgent');
      expect(request.action).toBe('Execute write_file');
      expect(request.toolName).toBe('write_file');
      expect(request.toolArgs).toEqual({ path: '/test/file.ts' });
      expect(request.timestamp).toBeGreaterThan(0);
    });
  });

  describe('ApprovalResponse message', () => {
    it('has correct structure for approved', () => {
      const response = {
        type: 'approval_response' as const,
        requestId: 'test-123',
        approved: true,
        timestamp: Date.now(),
      };

      expect(response.type).toBe('approval_response');
      expect(response.requestId).toBe('test-123');
      expect(response.approved).toBe(true);
      expect(response.timestamp).toBeGreaterThan(0);
    });

    it('has correct structure for rejected', () => {
      const response = {
        type: 'approval_response' as const,
        requestId: 'test-456',
        approved: false,
        timestamp: Date.now(),
      };

      expect(response.approved).toBe(false);
    });
  });

  describe('ApprovalTimeout message', () => {
    it('has correct structure', () => {
      const timeout = {
        type: 'approval_timeout' as const,
        requestId: 'test-789',
        timestamp: Date.now(),
      };

      expect(timeout.type).toBe('approval_timeout');
      expect(timeout.requestId).toBe('test-789');
      expect(timeout.timestamp).toBeGreaterThan(0);
    });
  });
});

/**
 * Phase 3.4: Agent Approval Protocol
 *
 * WebSocket message types for approval requests and responses.
 */

export interface ApprovalRequest {
  type: 'approval_request';
  requestId: string;
  agentName: string;
  action: string;
  toolName: string;
  toolArgs: Record<string, unknown>;
  timestamp: number;
}

export interface ApprovalResponse {
  type: 'approval_response';
  requestId: string;
  approved: boolean;
  timestamp: number;
}

export interface ApprovalTimeout {
  type: 'approval_timeout';
  requestId: string;
  timestamp: number;
}

export type ApprovalMessage = ApprovalRequest | ApprovalResponse | ApprovalTimeout;

/**
 * Tool names that require approval
 */
export const TOOLS_REQUIRING_APPROVAL: Set<string> = new Set([
  'write_file',
  'delete_file',
  'run_command',
  // Add more tools as needed
]);

/**
 * Generate a unique request ID
 */
export function generateRequestId(): string {
  return `approval_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

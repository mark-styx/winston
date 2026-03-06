import { useState, useEffect, useRef } from 'react';

export interface ApprovalRequest {
  requestId: string;
  agentName: string;
  action: string;
  toolName: string;
  toolArgs: Record<string, unknown>;
  timestamp: number;
}

interface AgentApprovalModalProps {
  request: ApprovalRequest | null;
  onRespond: (requestId: string, approved: boolean) => void;
}

export default function AgentApprovalModal({ request, onRespond }: AgentApprovalModalProps) {
  // Key the modal state by request ID to reset on new requests
  const requestKey = request?.requestId;

  if (!request) return null;

  return <ApprovalModalContent key={requestKey} request={request} onRespond={onRespond} />;
}

function ApprovalModalContent({ request, onRespond }: AgentApprovalModalProps) {
  const [timeLeft, setTimeLeft] = useState(30);
  const [responded, setResponded] = useState(false);
  const respondedRef = useRef(false);

  // Keep ref in sync
  useEffect(() => {
    respondedRef.current = responded;
  }, [responded]);

  // Countdown timer
  useEffect(() => {
    const interval = setInterval(() => {
      setTimeLeft((prev) => {
        const newTime = prev - 1;
        if (newTime <= 0 && !respondedRef.current) {
          // Auto-reject on timeout
          setResponded(true);
          onRespond(request!.requestId, false);
          return 0;
        }
        return Math.max(0, newTime);
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [request, onRespond]);

  const handleApprove = () => {
    if (responded) return;
    setResponded(true);
    onRespond(request!.requestId, true);
  };

  const handleReject = () => {
    if (responded) return;
    setResponded(true);
    onRespond(request!.requestId, false);
  };

  const toolArgsStr = JSON.stringify(request!.toolArgs, null, 2);

  return (
    <div className="approval-modal-overlay">
      <div className="approval-modal">
        <div className="approval-modal-header">
          <h2 className="approval-modal-title">Agent Approval Request</h2>
          <div className="approval-modal-timer">{timeLeft}s</div>
        </div>

        <div className="approval-modal-body">
          <div className="approval-modal-field">
            <label>Agent:</label>
            <span>{request!.agentName}</span>
          </div>

          <div className="approval-modal-field">
            <label>Action:</label>
            <span>{request!.action}</span>
          </div>

          <div className="approval-modal-field">
            <label>Tool:</label>
            <span className="approval-modal-code">{request!.toolName}</span>
          </div>

          <div className="approval-modal-field">
            <label>Arguments:</label>
            <pre className="approval-modal-args">{toolArgsStr}</pre>
          </div>
        </div>

        <div className="approval-modal-actions">
          <button className="approval-modal-btn approval-modal-reject" onClick={handleReject} disabled={responded}>
            Reject
          </button>
          <button className="approval-modal-btn approval-modal-approve" onClick={handleApprove} disabled={responded}>
            Approve
          </button>
        </div>
      </div>
    </div>
  );
}

import { useState, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';

interface ChatMessageProps {
  content: string;
  role: 'user' | 'assistant' | 'error';
  roleName: string;
  onApplyCode?: (code: string, language: string) => void;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const copy = useCallback(() => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [text]);

  return (
    <button className="code-copy-btn" onClick={copy} title="Copy code">
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function ApplyButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="code-apply-btn" onClick={onClick} title="Apply to editor">
      Apply
    </button>
  );
}

function MessageCopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(() => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [text]);
  return (
    <button className="msg-copy-btn" onClick={copy} title="Copy message">
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

export default function ChatMessage({ content, role, roleName, onApplyCode }: ChatMessageProps) {
  if (role === 'user' || role === 'error') {
    return (
      <div className={`chat-message ${role}`}>
        <div className="chat-message-header">
          <div className="chat-message-role">
            {role === 'user' ? 'You' : 'Error'}
          </div>
        </div>
        <div className="chat-message-content">{content}</div>
      </div>
    );
  }

  return (
    <div className={`chat-message ${role}`}>
      <div className="chat-message-header">
        <div className="chat-message-role">{roleName}</div>
        <MessageCopyButton text={content} />
      </div>
      <div className="chat-message-content markdown-body">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            code({ className, children, ...props }) {
              const match = /language-(\w+)/.exec(className || '');
              const codeString = String(children).replace(/\n$/, '');

              if (match) {
                return (
                  <div className="code-block-wrapper">
                    <div className="code-block-header">
                      <span className="code-block-lang">{match[1]}</span>
                      <div className="code-block-actions">
                        {onApplyCode && (
                          <ApplyButton onClick={() => onApplyCode(codeString, match[1])} />
                        )}
                        <CopyButton text={codeString} />
                      </div>
                    </div>
                    <SyntaxHighlighter
                      style={oneDark}
                      language={match[1]}
                      PreTag="div"
                      customStyle={{
                        margin: 0,
                        borderRadius: '0 0 6px 6px',
                        fontSize: '13px',
                      }}
                    >
                      {codeString}
                    </SyntaxHighlighter>
                  </div>
                );
              }

              return (
                <code className="inline-code" {...props}>
                  {children}
                </code>
              );
            },
          }}
        >
          {content}
        </ReactMarkdown>
      </div>
    </div>
  );
}

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ChatMessage from './ChatMessage';

// react-syntax-highlighter is heavy and expects a DOM that doesn't fully exist in jsdom.
// Replace it with a simple <pre> that renders the code content.
vi.mock('react-syntax-highlighter', () => ({
  Prism: ({ children }: { children: React.ReactNode }) => <pre data-testid="syntax-highlighter">{children}</pre>,
}));
vi.mock('react-syntax-highlighter/dist/esm/styles/prism', () => ({
  oneDark: {},
}));

// Stub navigator.clipboard
const clipboardWriteText = vi.fn().mockResolvedValue(undefined);
Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: clipboardWriteText },
  configurable: true,
});

beforeEach(() => {
  clipboardWriteText.mockClear();
});

describe('ChatMessage — user role', () => {
  it('renders the message content', () => {
    render(<ChatMessage content="Hello from user" role="user" roleName="You" />);
    expect(screen.getByText('Hello from user')).toBeInTheDocument();
  });

  it('shows "You" as the role label', () => {
    render(<ChatMessage content="Hi" role="user" roleName="You" />);
    expect(screen.getByText('You')).toBeInTheDocument();
  });

  it('applies the user CSS class', () => {
    const { container } = render(<ChatMessage content="Hi" role="user" roleName="You" />);
    expect(container.querySelector('.chat-message.user')).toBeInTheDocument();
  });
});

describe('ChatMessage — error role', () => {
  it('renders the error content', () => {
    render(<ChatMessage content="Something went wrong" role="error" roleName="Error" />);
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
  });

  it('shows "Error" as the role label', () => {
    render(<ChatMessage content="Oops" role="error" roleName="Error" />);
    expect(screen.getByText('Error')).toBeInTheDocument();
  });

  it('applies the error CSS class', () => {
    const { container } = render(<ChatMessage content="Oops" role="error" roleName="Error" />);
    expect(container.querySelector('.chat-message.error')).toBeInTheDocument();
  });
});

describe('ChatMessage — assistant role', () => {
  it('renders the roleName for assistant', () => {
    render(<ChatMessage content="I can help" role="assistant" roleName="Claude" />);
    expect(screen.getByText('Claude')).toBeInTheDocument();
  });

  it('applies the assistant CSS class', () => {
    const { container } = render(<ChatMessage content="Hi" role="assistant" roleName="Claude" />);
    expect(container.querySelector('.chat-message.assistant')).toBeInTheDocument();
  });

  it('renders markdown content inside .markdown-body', () => {
    const { container } = render(<ChatMessage content="**bold text**" role="assistant" roleName="Claude" />);
    expect(container.querySelector('.markdown-body')).toBeInTheDocument();
  });

  it('renders inline code', () => {
    render(<ChatMessage content="Use `console.log`" role="assistant" roleName="Claude" />);
    expect(screen.getByText('console.log')).toBeInTheDocument();
  });

  it('renders a fenced code block with syntax highlighter', () => {
    render(<ChatMessage content={'```typescript\nconst x = 1;\n```'} role="assistant" roleName="Claude" />);
    expect(screen.getByTestId('syntax-highlighter')).toBeInTheDocument();
  });

  it('shows the language label in code block header', () => {
    render(<ChatMessage content={'```typescript\nconst x = 1;\n```'} role="assistant" roleName="Claude" />);
    expect(screen.getByText('typescript')).toBeInTheDocument();
  });

  it('shows the Copy button in a code block', () => {
    render(<ChatMessage content={'```typescript\nconst x = 1;\n```'} role="assistant" roleName="Claude" />);
    expect(screen.getByTitle('Copy code')).toBeInTheDocument();
  });

  it('shows Apply button when onApplyCode is provided', () => {
    render(
      <ChatMessage
        content={'```typescript\nconst x = 1;\n```'}
        role="assistant"
        roleName="Claude"
        onApplyCode={vi.fn()}
      />,
    );
    expect(screen.getByTitle('Apply to editor')).toBeInTheDocument();
  });

  it('does not show Apply button when onApplyCode is not provided', () => {
    render(<ChatMessage content={'```typescript\nconst x = 1;\n```'} role="assistant" roleName="Claude" />);
    expect(screen.queryByTitle('Apply to editor')).toBeNull();
  });

  it('calls onApplyCode with code and language when Apply is clicked', () => {
    const onApply = vi.fn();
    render(
      <ChatMessage content={'```typescript\nconst x = 1;'} role="assistant" roleName="Claude" onApplyCode={onApply} />,
    );
    fireEvent.click(screen.getByTitle('Apply to editor'));
    expect(onApply).toHaveBeenCalledWith(expect.any(String), 'typescript');
  });

  it('copies code to clipboard when Copy button is clicked', async () => {
    render(<ChatMessage content={"```js\nconsole.log('hi');\n```"} role="assistant" roleName="Claude" />);
    fireEvent.click(screen.getByTitle('Copy code'));
    expect(clipboardWriteText).toHaveBeenCalledWith(expect.stringContaining('console.log'));
  });

  it('shows "Copied" text after clicking copy', async () => {
    render(<ChatMessage content={"```js\nconsole.log('hi');\n```"} role="assistant" roleName="Claude" />);
    fireEvent.click(screen.getByTitle('Copy code'));
    await waitFor(() => {
      expect(screen.getByTitle('Copy code').textContent).toBe('Copied');
    });
  });

  it('shows the message copy button', () => {
    render(<ChatMessage content="Hello" role="assistant" roleName="Claude" />);
    expect(screen.getByTitle('Copy message')).toBeInTheDocument();
  });

  it('copies message text to clipboard when message copy button is clicked', async () => {
    render(<ChatMessage content="Copy this message" role="assistant" roleName="Claude" />);
    fireEvent.click(screen.getByTitle('Copy message'));
    expect(clipboardWriteText).toHaveBeenCalledWith('Copy this message');
  });
});

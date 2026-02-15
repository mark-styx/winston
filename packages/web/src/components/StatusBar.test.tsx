// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import StatusBar from './StatusBar';

describe('StatusBar', () => {
  it('shows connection status when connected', () => {
    render(<StatusBar connected={true} />);
    expect(screen.getByText('Connected')).toBeInTheDocument();
  });

  it('shows disconnected status when not connected', () => {
    render(<StatusBar connected={false} />);
    expect(screen.getByText('Disconnected')).toBeInTheDocument();
  });

  it('shows git branch when provided', () => {
    render(<StatusBar gitBranch="main" />);
    expect(screen.getByText('main')).toBeInTheDocument();
  });

  it('does not show branch when not provided', () => {
    const { container } = render(<StatusBar />);
    expect(container.querySelector('.status-bar-branch')).toBeNull();
  });

  it('shows cursor position when file and cursor provided', () => {
    render(<StatusBar filePath="index.ts" cursorLine={10} cursorCol={5} />);
    expect(screen.getByText('Ln 10, Col 5')).toBeInTheDocument();
  });

  it('defaults cursor col to 1 when not provided', () => {
    render(<StatusBar filePath="index.ts" cursorLine={10} />);
    expect(screen.getByText('Ln 10, Col 1')).toBeInTheDocument();
  });

  it('does not show cursor when no file', () => {
    render(<StatusBar cursorLine={10} cursorCol={5} />);
    expect(screen.queryByText(/Ln/)).toBeNull();
  });

  it('shows language for known extensions', () => {
    render(<StatusBar filePath="app.tsx" />);
    expect(screen.getByText('TypeScript React')).toBeInTheDocument();
  });

  it('shows uppercase extension for unknown types', () => {
    render(<StatusBar filePath="data.csv" />);
    expect(screen.getByText('CSV')).toBeInTheDocument();
  });

  it('shows selection info for character selection', () => {
    render(<StatusBar selectionInfo={{ selections: 1, selectedChars: 42, selectedLines: 1 }} />);
    expect(screen.getByText('42 selected')).toBeInTheDocument();
  });

  it('shows line count for multi-line selection', () => {
    render(<StatusBar selectionInfo={{ selections: 1, selectedChars: 100, selectedLines: 5 }} />);
    expect(screen.getByText('100 selected (5 lines)')).toBeInTheDocument();
  });

  it('shows cursor count for multiple cursors with no selection', () => {
    render(<StatusBar selectionInfo={{ selections: 3, selectedChars: 0, selectedLines: 0 }} />);
    expect(screen.getByText('3 cursors')).toBeInTheDocument();
  });

  it('shows font size when provided', () => {
    render(<StatusBar fontSize={14} />);
    expect(screen.getByText('14px')).toBeInTheDocument();
  });

  it('always shows UTF-8', () => {
    render(<StatusBar />);
    expect(screen.getByText('UTF-8')).toBeInTheDocument();
  });

  it('shows remote file presence indicator', () => {
    render(<StatusBar remoteFile="/src/app.tsx" />);
    expect(screen.getByText(/app\.tsx/)).toBeInTheDocument();
  });
});

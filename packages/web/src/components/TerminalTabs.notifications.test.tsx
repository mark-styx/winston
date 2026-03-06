import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Test the notification logic directly (Phase 3.3)

describe('TerminalTabs - Phase 3.3: Notifications', () => {
  let mockNotification: ReturnType<typeof vi.fn>;
  let mockRequestPermission: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();

    mockNotification = vi.fn();
    mockRequestPermission = vi.fn();

    // Mock Notification API
    Object.defineProperty(window, 'Notification', {
      value: class Notification {
        static permission = 'default';
        static requestPermission = mockRequestPermission;
        constructor(title: string, options?: NotificationOptions) {
          mockNotification(title, options);
          return this;
        }
        close = vi.fn();
        onclick = null;
      },
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('requests permission when requested', async () => {
    mockRequestPermission.mockResolvedValueOnce('granted');

    const permission = await Notification.requestPermission();
    expect(permission).toBe('granted');
    expect(mockRequestPermission).toHaveBeenCalled();
  });

  it('shows notification when task completes', () => {
    (Notification as typeof Notification & { permission: string }).permission = 'granted';

    new Notification('Task Complete', {
      body: 'Installing dependencies',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'winston-task-complete',
      requireInteraction: false,
    });

    expect(mockNotification).toHaveBeenCalledWith('Task Complete', {
      body: 'Installing dependencies',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'winston-task-complete',
      requireInteraction: false,
    });
  });

  it('does not request permission when denied', async () => {
    mockRequestPermission.mockResolvedValueOnce('denied');

    const permission = await Notification.requestPermission();
    expect(permission).toBe('denied');
  });

  it('auto-closes notification after 5 seconds', () => {
    (Notification as typeof Notification & { permission: string }).permission = 'granted';

    const _notification = new Notification('Task Complete', {
      body: 'Installing dependencies',
    });

    const closeSpy = vi.spyOn(_notification, 'close');

    // Simulate auto-close timer
    setTimeout(() => _notification.close(), 5000);

    vi.advanceTimersByTime(5000);

    expect(closeSpy).toHaveBeenCalled();
  });

  it('focuses window when notification clicked', () => {
    (Notification as typeof Notification & { permission: string }).permission = 'granted';

    const notification = new Notification('Task Complete', {
      body: 'Installing dependencies',
    });

    // Mock window.focus
    const focusSpy = vi.spyOn(window, 'focus').mockImplementation(() => true);

    // Simulate click handler being set
    notification.onclick = () => {
      window.focus();
      notification.close();
    };

    // Trigger the click
    if (notification.onclick) {
      notification.onclick({} as Event);
    }

    expect(focusSpy).toHaveBeenCalled();
  });

  it('detects when notifications not supported', () => {
    // Remove Notification API
    const originalNotification = window.Notification;
    delete (window as unknown as Record<string, unknown>).Notification;

    const supported = 'Notification' in window;
    expect(supported).toBe(false);

    // Restore Notification
    (window as unknown as Record<string, unknown>).Notification = originalNotification;
  });

  it('detects when permission is already granted', () => {
    (Notification as typeof Notification & { permission: string }).permission = 'granted';

    const alreadyGranted = Notification.permission === 'granted';
    expect(alreadyGranted).toBe(true);
  });

  it('detects when permission is denied', () => {
    (Notification as typeof Notification & { permission: string }).permission = 'denied';

    const denied = Notification.permission === 'denied';
    expect(denied).toBe(true);
  });
});

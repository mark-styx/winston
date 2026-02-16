// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { registerServiceWorker } from './sw-register';

describe('registerServiceWorker', () => {
  let originalServiceWorker: ServiceWorkerContainer;
  let loadListeners: Array<() => void>;

  beforeEach(() => {
    originalServiceWorker = navigator.serviceWorker;
    loadListeners = [];
    vi.spyOn(window, 'addEventListener').mockImplementation((event, handler) => {
      if (event === 'load') loadListeners.push(handler as () => void);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: originalServiceWorker,
      configurable: true,
    });
  });

  it('does nothing when serviceWorker is not supported', () => {
    // Remove serviceWorker from navigator to simulate unsupported browser
    const desc = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (navigator as any).serviceWorker;
    registerServiceWorker();
    expect(window.addEventListener).not.toHaveBeenCalled();
    // Restore
    if (desc) Object.defineProperty(navigator, 'serviceWorker', desc);
  });

  it('registers a load event listener when serviceWorker is supported', () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { register: vi.fn().mockResolvedValue({}) },
      configurable: true,
    });
    registerServiceWorker();
    expect(window.addEventListener).toHaveBeenCalledWith('load', expect.any(Function));
  });

  it('dispatches sw-update-waiting when registration.waiting is truthy', async () => {
    const mockRegistration = {
      waiting: { postMessage: vi.fn() },
      installing: null,
      addEventListener: vi.fn(),
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        register: vi.fn().mockResolvedValue(mockRegistration),
        controller: {},
      },
      configurable: true,
    });

    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
    registerServiceWorker();

    // Trigger the load handler
    for (const fn of loadListeners) fn();
    // Let the register promise resolve
    await vi.waitFor(() => {
      expect(dispatchSpy).toHaveBeenCalledWith(expect.any(CustomEvent));
    });

    const event = dispatchSpy.mock.calls.find((call) => (call[0] as Event).type === 'sw-update-waiting');
    expect(event).toBeDefined();
  });

  it('does NOT dispatch sw-update-waiting when registration.waiting is null', async () => {
    const mockRegistration = {
      waiting: null,
      installing: null,
      addEventListener: vi.fn(),
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        register: vi.fn().mockResolvedValue(mockRegistration),
        controller: {},
      },
      configurable: true,
    });

    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
    registerServiceWorker();

    for (const fn of loadListeners) fn();
    // Wait for the register promise to settle
    await vi.waitFor(() => {
      expect(mockRegistration.addEventListener).toHaveBeenCalled();
    });

    const updateEvents = dispatchSpy.mock.calls.filter((call) => (call[0] as Event).type === 'sw-update-waiting');
    expect(updateEvents).toHaveLength(0);
  });

  it('dispatches sw-update-waiting when a new worker transitions to installed', async () => {
    const stateChangeListeners: Array<() => void> = [];
    const mockNewWorker = {
      state: 'installing',
      addEventListener: vi.fn((event: string, handler: () => void) => {
        if (event === 'statechange') stateChangeListeners.push(handler);
      }),
    };
    const updateFoundListeners: Array<() => void> = [];
    const mockRegistration = {
      waiting: null,
      installing: mockNewWorker,
      addEventListener: vi.fn((event: string, handler: () => void) => {
        if (event === 'updatefound') updateFoundListeners.push(handler);
      }),
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        register: vi.fn().mockResolvedValue(mockRegistration),
        controller: {}, // existing controller means this is an update, not first install
      },
      configurable: true,
    });

    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
    registerServiceWorker();

    for (const fn of loadListeners) fn();
    // Wait for register promise to settle and set up listeners
    await vi.waitFor(() => {
      expect(mockRegistration.addEventListener).toHaveBeenCalled();
    });

    // Trigger updatefound
    for (const fn of updateFoundListeners) fn();

    // Simulate the new worker transitioning to 'installed'
    mockNewWorker.state = 'installed';
    for (const fn of stateChangeListeners) fn();

    const updateEvents = dispatchSpy.mock.calls.filter((call) => (call[0] as Event).type === 'sw-update-waiting');
    expect(updateEvents).toHaveLength(1);
  });

  it('does NOT dispatch sw-update-waiting when state changes but not to installed', async () => {
    const stateChangeListeners: Array<() => void> = [];
    const mockNewWorker = {
      state: 'installing',
      addEventListener: vi.fn((event: string, handler: () => void) => {
        if (event === 'statechange') stateChangeListeners.push(handler);
      }),
    };
    const updateFoundListeners: Array<() => void> = [];
    const mockRegistration = {
      waiting: null,
      installing: mockNewWorker,
      addEventListener: vi.fn((event: string, handler: () => void) => {
        if (event === 'updatefound') updateFoundListeners.push(handler);
      }),
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        register: vi.fn().mockResolvedValue(mockRegistration),
        controller: {},
      },
      configurable: true,
    });

    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
    registerServiceWorker();

    for (const fn of loadListeners) fn();
    await vi.waitFor(() => {
      expect(mockRegistration.addEventListener).toHaveBeenCalled();
    });

    for (const fn of updateFoundListeners) fn();

    // State changes to 'activating' (not 'installed')
    mockNewWorker.state = 'activating';
    for (const fn of stateChangeListeners) fn();

    const updateEvents = dispatchSpy.mock.calls.filter((call) => (call[0] as Event).type === 'sw-update-waiting');
    expect(updateEvents).toHaveLength(0);
  });

  it('does NOT dispatch when installed but no existing controller (first install)', async () => {
    const stateChangeListeners: Array<() => void> = [];
    const mockNewWorker = {
      state: 'installing',
      addEventListener: vi.fn((event: string, handler: () => void) => {
        if (event === 'statechange') stateChangeListeners.push(handler);
      }),
    };
    const updateFoundListeners: Array<() => void> = [];
    const mockRegistration = {
      waiting: null,
      installing: mockNewWorker,
      addEventListener: vi.fn((event: string, handler: () => void) => {
        if (event === 'updatefound') updateFoundListeners.push(handler);
      }),
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        register: vi.fn().mockResolvedValue(mockRegistration),
        controller: null, // no existing controller — first install
      },
      configurable: true,
    });

    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
    registerServiceWorker();

    for (const fn of loadListeners) fn();
    await vi.waitFor(() => {
      expect(mockRegistration.addEventListener).toHaveBeenCalled();
    });

    for (const fn of updateFoundListeners) fn();

    mockNewWorker.state = 'installed';
    for (const fn of stateChangeListeners) fn();

    const updateEvents = dispatchSpy.mock.calls.filter((call) => (call[0] as Event).type === 'sw-update-waiting');
    expect(updateEvents).toHaveLength(0);
  });

  it('handles registration errors gracefully', async () => {
    const registerMock = vi.fn().mockRejectedValue(new Error('SW registration failed'));
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        register: registerMock,
      },
      configurable: true,
    });

    registerServiceWorker();
    for (const fn of loadListeners) fn();
    // Wait for register to be called and its rejection to be handled
    await vi.waitFor(() => {
      expect(registerMock).toHaveBeenCalled();
    });
  });
});

import { useState, useEffect, useCallback, type RefObject } from 'react';

const PULL_THRESHOLD = 60;

export function usePullToRefresh(
  containerRef: RefObject<HTMLElement | null>,
  onRefresh: () => Promise<void> | void
) {
  const [refreshing, setRefreshing] = useState(false);

  const doRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }, [onRefresh]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let startY = 0;
    let pulling = false;

    const onTouchStart = (e: TouchEvent) => {
      // Only activate when scrolled to top
      if (el.scrollTop <= 0) {
        startY = e.touches[0].clientY;
        pulling = true;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pulling) return;
      const dy = e.touches[0].clientY - startY;
      if (dy > 10 && el.scrollTop <= 0) {
        // Provide visual feedback via a CSS class
        el.classList.toggle('pull-active', dy > PULL_THRESHOLD);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!pulling) return;
      pulling = false;
      el.classList.remove('pull-active');

      const dy = e.changedTouches[0].clientY - startY;
      if (dy > PULL_THRESHOLD && el.scrollTop <= 0) {
        doRefresh();
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
    };
  }, [containerRef, doRefresh]);

  return { refreshing };
}

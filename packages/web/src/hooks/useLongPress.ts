import { useCallback, useRef } from 'react';

interface LongPressHandlers {
  onTouchStart: (e: React.TouchEvent) => void;
  onTouchEnd: () => void;
  onTouchMove: (e: React.TouchEvent) => void;
}

export function useLongPress(callback: (x: number, y: number) => void, delay = 500): LongPressHandlers {
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const startPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      const touch = e.touches[0]!;
      startPos.current = { x: touch.clientX, y: touch.clientY };
      timerRef.current = setTimeout(() => {
        callback(touch.clientX, touch.clientY);
      }, delay);
    },
    [callback, delay],
  );

  const onTouchEnd = useCallback(() => {
    clearTimeout(timerRef.current);
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    const touch = e.touches[0]!;
    const dx = touch.clientX - startPos.current.x;
    const dy = touch.clientY - startPos.current.y;
    if (Math.sqrt(dx * dx + dy * dy) > 10) {
      clearTimeout(timerRef.current);
    }
  }, []);

  return { onTouchStart, onTouchEnd, onTouchMove };
}

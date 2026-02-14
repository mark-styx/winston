import { useRef, useCallback, useEffect, useState } from 'react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  height?: string;
  children: React.ReactNode;
}

export default function BottomSheet({ open, onClose, height = '85vh', children }: BottomSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const dragStartY = useRef(0);
  const currentTranslate = useRef(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      // Trigger slide-up on next frame
      requestAnimationFrame(() => setVisible(true));
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- animation coordination
      setVisible(false);
    }
  }, [open]);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    dragStartY.current = e.touches[0]!.clientY;
    currentTranslate.current = 0;
    if (sheetRef.current) {
      sheetRef.current.style.transition = 'none';
    }
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    const dy = e.touches[0]!.clientY - dragStartY.current;
    if (dy > 0) {
      currentTranslate.current = dy;
      if (sheetRef.current) {
        sheetRef.current.style.transform = `translateY(${dy}px)`;
      }
    }
  }, []);

  const handleTouchEnd = useCallback(() => {
    if (sheetRef.current) {
      sheetRef.current.style.transition = '';
    }
    if (currentTranslate.current > 100) {
      onClose();
    } else if (sheetRef.current) {
      sheetRef.current.style.transform = '';
    }
    currentTranslate.current = 0;
  }, [onClose]);

  if (!open) return null;

  return (
    <div className="bottom-sheet-overlay" onClick={onClose}>
      <div
        ref={sheetRef}
        className={`bottom-sheet ${visible ? 'open' : ''}`}
        style={{ height }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="bottom-sheet-handle"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div className="bottom-sheet-handle-bar" />
        </div>
        <div className="bottom-sheet-content">{children}</div>
      </div>
    </div>
  );
}

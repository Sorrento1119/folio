import { useRef } from 'react';

interface ResizeHandleProps {
  direction: 'vertical' | 'horizontal';
  onDelta: (deltaPx: number) => void;
  onReset?: () => void;
  ariaLabel: string;
}

export function ResizeHandle({ direction, onDelta, onReset, ariaLabel }: ResizeHandleProps) {
  const draggingRef = useRef(false);
  const lastPosRef = useRef(0);

  const isVertical = direction === 'vertical';

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    draggingRef.current = true;
    lastPosRef.current = isVertical ? e.clientX : e.clientY;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    document.body.style.cursor = isVertical ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      if (!draggingRef.current) return;
      const cur = isVertical ? ev.clientX : ev.clientY;
      const delta = cur - lastPosRef.current;
      if (delta !== 0) {
        lastPosRef.current = cur;
        onDelta(delta);
      }
    };

    const onUp = () => {
      draggingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
    };

    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  return (
    <div
      role="separator"
      aria-orientation={isVertical ? 'vertical' : 'horizontal'}
      aria-label={ariaLabel}
      title={`${ariaLabel} (double-click to reset)`}
      onPointerDown={handlePointerDown}
      onDoubleClick={onReset}
      className={
        isVertical
          ? 'group relative z-20 -mx-[2px] flex w-[5px] shrink-0 cursor-col-resize items-center justify-center bg-transparent transition-colors hover:bg-[#1D4ED8]/10 active:bg-[#1D4ED8]/20'
          : 'group relative z-20 -my-[2px] flex h-[5px] w-full shrink-0 cursor-row-resize items-center justify-center bg-transparent transition-colors hover:bg-[#1D4ED8]/10 active:bg-[#1D4ED8]/20'
      }
    >
      <div
        className={
          isVertical
            ? 'h-full w-px bg-[#E2E5EA] transition-colors group-hover:w-[2px] group-hover:bg-[#1D4ED8]/70 group-active:bg-[#1D4ED8]'
            : 'h-px w-full bg-[#E2E5EA] transition-colors group-hover:h-[2px] group-hover:bg-[#1D4ED8]/70 group-active:bg-[#1D4ED8]'
        }
      />
    </div>
  );
}

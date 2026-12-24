import { useEffect, useId, useRef, type MouseEvent } from 'react';

export function useModalDialog(onClose: () => void) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const backdropPressRef = useRef(false);
  const backdropReleaseRef = useRef(false);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousActiveElement =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    dialogRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      if (previousActiveElement && previousActiveElement.isConnected) {
        previousActiveElement.focus({ preventScroll: true });
      }
    };
  }, []);

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    backdropPressRef.current = event.button === 0 && event.target === event.currentTarget;
    backdropReleaseRef.current = false;
  };

  const handleBackdropMouseUp = (event: MouseEvent<HTMLDivElement>) => {
    backdropReleaseRef.current = event.target === event.currentTarget;
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    const shouldClose =
      backdropPressRef.current &&
      backdropReleaseRef.current &&
      event.target === event.currentTarget;
    backdropPressRef.current = false;
    backdropReleaseRef.current = false;
    if (shouldClose) {
      onCloseRef.current();
    }
  };

  return {
    titleId,
    dialogRef,
    backdropProps: {
      onMouseDown: handleBackdropMouseDown,
      onMouseUp: handleBackdropMouseUp,
      onClick: handleBackdropClick,
    },
  };
}

import { useEffect, useRef, type RefObject } from 'react';

/** Restores focus to the invoking element after an overlay closes and unmounts. */
export function useReturnFocus(isOpen: boolean, triggerRef: RefObject<HTMLElement | null>): void {
  const wasOpenRef = useRef(isOpen);

  useEffect(() => {
    if (wasOpenRef.current && !isOpen) {
      const target = triggerRef.current;

      triggerRef.current = null;

      if (target !== null && target.isConnected) {
        target.focus();
      }
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, triggerRef]);
}

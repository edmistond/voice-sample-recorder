import { useEffect, useCallback } from 'react';

interface KeyboardHandlers {
  onSpacebar?: () => void;
  onR?: () => void;
  onS?: () => void;
  onArrowRight?: () => void;
  onArrowLeft?: () => void;
  onP?: () => void;
}

export function useKeyboard(handlers: KeyboardHandlers) {
  const handleKeyDown = useCallback((event: KeyboardEvent) => {
    // Ignore if modifier keys are pressed
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
      return;
    }

    switch (event.code) {
      case 'Space':
        event.preventDefault();
        handlers.onSpacebar?.();
        break;
      case 'KeyR':
        event.preventDefault();
        handlers.onR?.();
        break;
      case 'KeyS':
        event.preventDefault();
        handlers.onS?.();
        break;
      case 'ArrowRight':
        event.preventDefault();
        handlers.onArrowRight?.();
        break;
      case 'ArrowLeft':
        event.preventDefault();
        handlers.onArrowLeft?.();
        break;
      case 'KeyP':
        event.preventDefault();
        handlers.onP?.();
        break;
    }
  }, [handlers]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);
}

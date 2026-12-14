import { useCallback, useState } from 'react';

/** Lleva si un control tiene el foco y avisa al dueño cuando lo pierde. */
export function useFocusState(onBlur?: () => void) {
  const [focused, setFocused] = useState(false);

  const handleFocus = useCallback(() => setFocused(true), []);
  const handleBlur = useCallback(() => {
    setFocused(false);
    onBlur?.();
  }, [onBlur]);

  return { focused, handleFocus, handleBlur };
}

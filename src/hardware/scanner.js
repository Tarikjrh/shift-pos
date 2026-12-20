// ----------------------------------------------------------------------

/**
 * Keyboard-wedge barcode scanners "type" the code very fast and press Enter.
 * createWedgeDetector() tells a scan from a person typing: every key of a scan arrives
 * within `maxGapMs` of the previous one, and there are at least `minLength` of them.
 *
 *   const detector = createWedgeDetector({ onScan: (code) => addByCode(code) });
 *   window.addEventListener('keydown', detector.handleKey, true);
 *
 * handleKey(event) returns true when it consumed the event (the Enter that ends a scan),
 * after calling event.preventDefault() so the Enter doesn't submit a form.
 * `now` can be passed in for tests.
 */
export function createWedgeDetector({
  onScan,
  minLength = 4,
  maxGapMs = 40,
  now = () => Date.now(),
}) {
  let buffer = '';
  let last = 0;

  const reset = () => {
    buffer = '';
  };

  const handleKey = (event) => {
    const t = now();
    if (t - last > maxGapMs) reset();
    last = t;

    if (event.key === 'Enter') {
      const code = buffer;
      reset();
      if (code.length >= minLength) {
        event.preventDefault?.();
        event.stopPropagation?.();
        onScan(code);
        return true;
      }
      return false;
    }

    if (event.key && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      buffer += event.key;
    } else if (event.key !== 'Shift') {
      reset();
    }
    return false;
  };

  return { handleKey, reset };
}

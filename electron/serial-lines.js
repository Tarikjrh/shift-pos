// ----------------------------------------------------------------------

/**
 * Serial barcode scanners send the code followed by CR, LF or CR LF (some send nothing).
 * createLineSplitter() turns the byte stream into codes: a line ends at CR/LF, or when no
 * byte arrived for `idleMs` (scanners set up without a terminator).
 * Pure; timers can be passed in for tests.
 */
export function createLineSplitter({
  onLine,
  idleMs = 80,
  maxLength = 256,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let buffer = '';
  let overflow = false; // a line longer than maxLength is dropped whole
  let timer = null;

  const flush = () => {
    if (timer) clearTimer(timer);
    timer = null;
    const code = buffer.trim();
    buffer = '';
    if (code && !overflow) onLine(code);
    overflow = false;
  };

  const push = (chunk) => {
    [...String(chunk)].forEach((ch) => {
      if (ch === '\r' || ch === '\n') flush();
      // keep printable characters only (scanners may send STX/ETX or other prefixes)
      else if (ch >= ' ' && ch !== '\u007f') {
        buffer += ch;
        if (buffer.length > maxLength) {
          buffer = buffer.slice(-1);
          overflow = true;
        }
      }
    });
    if (timer) clearTimer(timer);
    timer = buffer ? setTimer(flush, idleMs) : null;
  };

  const dispose = () => {
    if (timer) clearTimer(timer);
    timer = null;
    buffer = '';
    overflow = false;
  };

  return { push, flush, dispose };
}

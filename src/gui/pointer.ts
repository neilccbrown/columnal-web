// Capturing the pointer for a drag (so that its moves and release come to the element that started it).

/**
 * Captures the pointer, if it is still active: a pointer already released (by the time a handler runs)
 * has none to capture, nor does a synthetic event's, and Firefox and Safari throw for those (Chromium
 * doesn't).  Capture only keeps the drag's events coming when the pointer leaves the element, so the
 * drag goes on without it.
 */
export function capturePointer(element: Element, pointerId: number): void
{
    try
    {
        element.setPointerCapture(pointerId);
    }
    catch
    {
        // (No active pointer with that id)
    }
}

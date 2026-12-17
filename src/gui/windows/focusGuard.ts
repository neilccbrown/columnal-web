// Keeps the keyboard focus in a window when what had it loses it to nothing.
import { onBeforeUnmount, onMounted, type Ref } from "vue";

/**
 * When the element with the focus, inside root, loses it to nothing (as when a table's hat is remade, or
 * hidden while it is laid out again, around the link that had it), the browser leaves the focus on the
 * page's body, where keys do nothing.  This gives it to fallback instead (Java: JavaFX's scene moved the
 * focus on to another of its nodes).  When the focus goes elsewhere, as to a dialog's elements (which
 * are put at the end of the body, outside root), it is left to them.
 */
export function useFocusGuard(root: Readonly<Ref<HTMLElement | null>>, fallback: () => void): void
{
    // (Where the focus was, in root: some browsers send no focusout when it is removed)
    let focused: Element | null = null;
    const lost = (): boolean => document.activeElement === null || document.activeElement === document.body;
    const focusIn = (e: FocusEvent): void =>
    {
        focused = e.target instanceof Element ? e.target : null;
    };
    const focusOut = (e: FocusEvent): void =>
    {
        if (e.relatedTarget !== null)
        {
            if (e.relatedTarget instanceof Node && !(root.value?.contains(e.relatedTarget) ?? false))
                focused = null;
            return;
        }
        // (To nothing: wait for whatever takes it next.  A window that loses the focus keeps its active
        // element, so is not lost.)
        setTimeout(() =>
        {
            if (focused === e.target && lost())
            {
                focused = null;
                fallback();
            }
        });
    };
    const observer = new MutationObserver(() =>
    {
        if (focused !== null && !focused.isConnected && lost())
        {
            focused = null;
            fallback();
        }
    });
    let element: HTMLElement | null = null;
    onMounted(() =>
    {
        element = root.value;
        element?.addEventListener("focusin", focusIn);
        element?.addEventListener("focusout", focusOut);
        if (element !== null)
            observer.observe(element, { childList: true, subtree: true });
    });
    onBeforeUnmount(() =>
    {
        element?.removeEventListener("focusin", focusIn);
        element?.removeEventListener("focusout", focusOut);
        observer.disconnect();
    });
}

// How a Text column's cell is shown.  (On its own so that the MCP server's view, scripts/mcp/view/,
// can use it without the rest of cellDisplay.ts.)

/**
 * The parts of a Text column's cell: line breaks show as ↵, and empty text, and spaces at the start or
 * end, have classes which mark them faintly (cells.css).  An invalid one has its error marked.
 * PORT-NOTE: Java showed text in quotes, with escapes, which made these plain.
 */
export function textSpans(text: string, errorPosition: number | null = null): { readonly classes: readonly string[], readonly text: string }[]
{
    if (text === "")
        return [{ classes: ["stf-text-empty"], text: "" }];
    const leading = /^ */.exec(text)![0].length;
    let trailingStart = text.length;
    while (trailingStart > leading && text[trailingStart - 1] === " ")
        trailingStart--;
    const spans: { classes: string[], text: string }[] = [];
    for (const part of text.matchAll(/\r\n|[\s\S]/gu))
    {
        const start = part.index, end = start + part[0].length;
        const classes: string[] = [];
        const lineBreak = /^[\r\n]/.test(part[0]);
        if (lineBreak)
            classes.push("stf-text-newline");
        else if (part[0] === " " && (start < leading || start >= trailingStart))
            classes.push("stf-text-space");
        if (errorPosition !== null && errorPosition >= start && errorPosition < end)
            classes.push("input-error");
        const shown = lineBreak ? "↵" : part[0];
        const last = spans[spans.length - 1];
        if (last !== undefined && last.classes.join(" ") === classes.join(" "))
            last.text += shown;
        else
            spans.push({ classes, text: shown });
    }
    return spans;
}

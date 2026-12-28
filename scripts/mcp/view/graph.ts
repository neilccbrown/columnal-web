// Lays out the view's list of tables as a graph of which feeds which, like a Git history: each table
// below the tables it is made from, with lines down to it from them.

export interface GraphTable
{
    readonly id: string;
    // The tables it is made from
    readonly sources: readonly string[];
}

export interface Graph
{
    // The tables, in the order listed (one a row), each with its column
    readonly rows: readonly { readonly id: string, readonly lane: number }[];
    // A line from a source to a table made from it: down the source's column, then across to the
    // table's just above it
    readonly edges: readonly { readonly from: string, readonly to: string }[];
    readonly lanes: number;
}

// Sources before what is made from them, otherwise in the order given.  Each table is followed as soon
// as possible by those made from it, so that a chain stays together.
function order(tables: readonly GraphTable[]): GraphTable[]
{
    const byId = new Map(tables.map(t => [t.id, t]));
    const placed = new Set<string>();
    const visiting = new Set<string>();
    const result: GraphTable[] = [];
    const place = (table: GraphTable): void =>
    {
        // (A table in a cycle of sources, which is an error, is just placed where it comes)
        if (placed.has(table.id) || visiting.has(table.id))
            return;
        visiting.add(table.id);
        for (const source of table.sources)
        {
            const t = byId.get(source);
            if (t !== undefined)
                place(t);
        }
        visiting.delete(table.id);
        placed.add(table.id);
        result.push(table);
        for (const next of tables)
        {
            if (next.sources.includes(table.id) && next.sources.every(s => placed.has(s) || !byId.has(s)))
                place(next);
        }
    };
    tables.forEach(place);
    return result;
}

export function layoutGraph(tables: readonly GraphTable[]): Graph
{
    const ordered = order(tables);
    const row = new Map(ordered.map((t, i) => [t.id, i]));
    // (Lines only go downwards, and only from tables which are there)
    const edges = ordered.flatMap((t, i) => [...new Set(t.sources)].filter(s => (row.get(s) ?? i) < i).map(s => ({ from: s, to: t.id })));
    // The row of the last table each feeds:
    const last = new Map<string, number>();
    for (const edge of edges)
        last.set(edge.from, Math.max(last.get(edge.from) ?? 0, row.get(edge.to)!));

    // Which table's line is going down each column, or null if it is free
    const busy: (string | null)[] = [];
    let above: { readonly id: string, readonly lane: number } | null = null;
    const rows = ordered.map((table, i) =>
    {
        // Carry on down the column of a source which feeds nothing further, else take the first free one
        const ending = edges.filter(e => e.to === table.id && last.get(e.from) === i).map(e => busy.indexOf(e.from));
        busy.forEach((source, lane) =>
        {
            if (source !== null && last.get(source) === i)
                busy[lane] = null;
        });
        // (But not the column of an unrelated table just above, which a line coming in would seem to
        // start from)
        const avoid = above !== null && !table.sources.includes(above.id) ? above.lane : -1;
        const fed = edges.some(e => e.to === table.id);
        let lane = ending.length > 0 ? Math.min(...ending) : busy.findIndex((s, l) => s === null && !(fed && l === avoid));
        if (lane < 0)
            lane = fed && busy.length === avoid ? busy.length + 1 : busy.length;
        while (busy.length < lane)
            busy.push(null);
        busy[lane] = last.has(table.id) ? table.id : null;
        above = { id: table.id, lane };
        return above;
    });
    return { rows, edges, lanes: Math.max(0, ...rows.map(r => r.lane + 1)) };
}

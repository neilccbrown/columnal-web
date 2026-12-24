// Port of xyz.columnal.gui.grid.GridWithColumnWidths (stf module).
import type { AbsColIndex } from "../../../../engine/anns/Annotations.js";

export class GridWithColumnWidths
{
    public static readonly DEFAULT_COLUMN_WIDTH = 100;
    // TS-only: the first column holds the row labels of the tables in column 1, so its width is set to fit them
    // (0 with none); it starts at Java's fixed 20.
    public static readonly fixedFirstColumnWidth = 20;
    protected firstColumnWidth = GridWithColumnWidths.fixedFirstColumnWidth;

    protected readonly customisedColumnWidths = new Map<AbsColIndex, number>();

    public getColumnWidth(columnIndex: number): number
    {
        if (columnIndex === 0)
            return this.firstColumnWidth;
        else
            return this.customisedColumnWidths.get(columnIndex) ?? GridWithColumnWidths.DEFAULT_COLUMN_WIDTH;
    }
}

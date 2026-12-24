// The pictures of a visualizer's presets: one image, with a picture for each in the order of the manifest, row by row.

export const SHEET_COLUMNS = 10
/** The size of one picture. A row that isn't full is black at the end. */
export const SHEET_PICTURE = { width: 240, height: 135 }

/** The column and the row of a preset's picture. */
export const sheetPlace = (index: number) => ({ column: index % SHEET_COLUMNS, row: Math.floor(index / SHEET_COLUMNS) })

/** The size of the image for this many presets, in pictures. */
export const sheetSize = (count: number) => ({ columns: Math.min(count, SHEET_COLUMNS), rows: Math.ceil(count / SHEET_COLUMNS) })

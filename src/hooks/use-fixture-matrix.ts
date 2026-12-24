import { useMemo, useState } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  ColumnDef,
  SortingState,
} from "@tanstack/react-table";
import {
  averageDifficulty,
  BLANK_DIFFICULTY,
  weekSortValue,
  type FixtureMatrix,
  type MatrixFixture,
  type MatrixRow,
} from "@/lib/fpl/transforms";

export type { MatrixFixture };

function getColumns([from, to]: [number, number]): ColumnDef<MatrixRow>[] {
  return [
    {
      id: "team",
      accessorKey: "team",
      header: "Club",
      enableSorting: true,
    },
    {
      id: "average",
      // A range with no match at all has nothing to rate: it sorts after every average.
      accessorFn: (row) => averageDifficulty(row, from, to) ?? BLANK_DIFFICULTY + 1,
      header: "Avg",
      enableSorting: true,
      cell: ({ row }) => averageDifficulty(row.original, from, to)?.toFixed(1) ?? "—",
    },
    ...Array.from({ length: to - from + 1 }, (_, idx): ColumnDef<MatrixRow> => {
      const gw = from + idx;
      return {
        id: `gw${gw}`,
        accessorFn: (row) => row.weeks[gw - 1] ?? [],
        header: String(gw),
        enableSorting: true,
        sortingFn: (a, b, columnId) =>
          weekSortValue(a.getValue<MatrixFixture[]>(columnId)) -
          weekSortValue(b.getValue<MatrixFixture[]>(columnId)),
      };
    }),
  ];
}

export function useFixtureMatrix(matrix: FixtureMatrix) {
  const [range, setRange] = useState<[number, number]>(matrix.defaultRange);
  const [sorting, setSorting] = useState<SortingState>([]);
  const columns = useMemo(() => getColumns(range), [range]);

  const table = useReactTable({
    data: matrix.rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return { range, setRange, table };
}

import type { JSX } from 'react';
import type { BacktestTrade, BacktestTradeSide } from '@crypto-force/shared';
import {
  createColumnHelper,
  createPaginatedRowModel,
  createSortedRowModel,
  flexRender,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type PaginationState,
  type Updater,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '~/components/ui/button';
import { Card, CardAction, CardContent, CardHeader } from '~/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select';
import { cn } from '~/utils/cn';

const features = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
});

const PAGE_SIZES = [10, 25, 50] as const;

const LEFT_ALIGNED_COLUMNS = new Set(['index', 'openedAt', 'side']);

const usd = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const percent = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function signed(value: number, body: string): string {
  if (value > 0) return `+${body}`;

  if (value < 0) return `−${body}`;

  return body;
}

function formatUsd(value: number): string {
  return signed(value, usd.format(Math.abs(value)));
}

function formatPercent(value: number): string {
  return signed(value, `${percent.format(Math.abs(value))}%`);
}

function formatPrice(value: number | null): string {
  return value === null ? '—' : usd.format(value);
}

/** Page buttons in the order the prototype shows them, for example 1 2 3 … 18. */
function pageItems(current: number, last: number): Array<number | 'gap'> {
  if (last <= 5) return Array.from({ length: last }, (_, index) => index + 1);

  if (current <= 3) return [1, 2, 3, 'gap', last];

  if (current >= last - 2) return [1, 'gap', last - 2, last - 1, last];

  return [1, 'gap', current, 'gap', last];
}

function pnlColor(value: number): string {
  if (value > 0) return 'text-success';

  if (value < 0) return 'text-destructive';

  return 'text-foreground';
}

function SideLabel({ side }: { side: BacktestTradeSide }) {
  const long = side === 'LONG';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-xs font-semibold',
        long ? 'text-success' : 'text-destructive',
      )}
    >
      {long ? (
        <ArrowUp aria-hidden="true" className="size-3" />
      ) : (
        <ArrowDown aria-hidden="true" className="size-3" />
      )}
      {side}
    </span>
  );
}

const helper = createColumnHelper<typeof features, BacktestTrade>();

const columns = helper.columns([
  helper.accessor('index', {
    header: '#',
    cell: (info) => <span className="text-muted-foreground">{info.getValue()}</span>,
  }),
  helper.accessor('openedAt', { header: 'Opened' }),
  helper.accessor('side', {
    header: 'Side',
    cell: (info) => <SideLabel side={info.getValue()} />,
  }),
  helper.accessor('pnlUsd', {
    header: 'P/L (USD)',
    cell: (info) => (
      <span className={cn('font-semibold', pnlColor(info.getValue()))}>
        {formatUsd(info.getValue())}
      </span>
    ),
  }),
  helper.accessor('pnlPercent', {
    header: 'P/L %',
    cell: (info) => (
      <span className={pnlColor(info.getValue())}>{formatPercent(info.getValue())}</span>
    ),
  }),
  helper.accessor('entryPrice', {
    header: 'Entry',
    cell: (info) => formatPrice(info.getValue()),
  }),
  helper.accessor('exitPrice', {
    header: 'Exit',
    cell: (info) => formatPrice(info.getValue()),
  }),
  helper.accessor('stopLoss', {
    header: 'Stop loss',
    cell: (info) => formatPrice(info.getValue()),
  }),
  helper.accessor('takeProfit', {
    header: 'Take profit',
    cell: (info) => formatPrice(info.getValue()),
  }),
  helper.accessor('feeUsd', {
    header: 'Fee',
    cell: (info) => <span className="text-muted-foreground">{formatUsd(-info.getValue())}</span>,
  }),
  helper.accessor('slippageUsd', {
    header: 'Slippage',
    cell: (info) => <span className="text-muted-foreground">{formatUsd(-info.getValue())}</span>,
  }),
  helper.accessor('heldDuration', {
    header: 'Held',
    cell: (info) => <span className="text-muted-foreground">{info.getValue()}</span>,
  }),
]);

function MobileCard({ trade }: { trade: BacktestTrade }) {
  return (
    <li className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-semibold whitespace-nowrap tabular-nums">#{trade.index}</span>
        <span className="whitespace-nowrap text-muted-foreground tabular-nums">
          {trade.openedAt}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <SideLabel side={trade.side} />
        <span
          className={cn('font-semibold whitespace-nowrap tabular-nums', pnlColor(trade.pnlUsd))}
        >
          {formatUsd(trade.pnlUsd)}
        </span>
        <span className={cn('whitespace-nowrap tabular-nums', pnlColor(trade.pnlPercent))}>
          {formatPercent(trade.pnlPercent)}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Entry</dt>
          <dd className="whitespace-nowrap tabular-nums">{formatPrice(trade.entryPrice)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Exit</dt>
          <dd className="whitespace-nowrap tabular-nums">{formatPrice(trade.exitPrice)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Stop loss</dt>
          <dd className="whitespace-nowrap tabular-nums">{formatPrice(trade.stopLoss)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Take profit</dt>
          <dd className="whitespace-nowrap tabular-nums">{formatPrice(trade.takeProfit)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Fee</dt>
          <dd className="whitespace-nowrap text-muted-foreground tabular-nums">
            {formatUsd(-trade.feeUsd)}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Slippage</dt>
          <dd className="whitespace-nowrap text-muted-foreground tabular-nums">
            {formatUsd(-trade.slippageUsd)}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Held</dt>
          <dd className="whitespace-nowrap text-muted-foreground tabular-nums">
            {trade.heldDuration}
          </dd>
        </div>
      </dl>
    </li>
  );
}

export function BacktestTradesTable({
  trades,
  serverPagination,
  isLoading = false,
  isUpdating = false,
}: {
  trades: BacktestTrade[];
  serverPagination?: {
    page: number;
    pageSize: number;
    total: number;
    onChange: (page: number, pageSize: number) => void;
  };
  isLoading?: boolean;
  isUpdating?: boolean;
}): JSX.Element {
  const controlled =
    serverPagination === undefined
      ? undefined
      : {
          pageIndex: serverPagination.page - 1,
          pageSize: serverPagination.pageSize,
        };
  const table = useTable({
    features,
    columns,
    data: trades,
    initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
    ...(controlled && serverPagination
      ? {
          manualPagination: true,
          rowCount: serverPagination.total,
          state: { pagination: controlled },
          onPaginationChange(updater: Updater<PaginationState>) {
            const next = typeof updater === 'function' ? updater(controlled) : updater;

            serverPagination.onChange(next.pageIndex + 1, next.pageSize);
          },
        }
      : {}),
  });
  const pagination = table.state.pagination;
  const total = serverPagination?.total ?? trades.length;
  const start = total === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1;
  const end = Math.min(total, (pagination.pageIndex + 1) * pagination.pageSize);
  const rows = table.getRowModel().rows;

  return (
    <Card
      role="region"
      aria-labelledby="backtest-trades-heading"
      aria-busy={isLoading || isUpdating}
      className="gap-3 py-4 sm:py-5"
    >
      <CardHeader className="items-baseline px-4 sm:px-5">
        <h3 id="backtest-trades-heading" className="text-base font-semibold">
          Trades
        </h3>
        <CardAction>
          <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
            {total === 0 ? '0 of 0' : `${String(start)}–${String(end)} of ${String(total)}`}
          </span>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-3 px-4 sm:px-5">
        <div className="overflow-x-auto">
          <table className="hidden w-full min-w-[900px] border-collapse text-sm sm:table">
            <thead>
              <tr className="border-b text-muted-foreground">
                {table.getHeaderGroups().map((headerGroup) =>
                  headerGroup.headers.map((header) => {
                    const sorted = header.column.getIsSorted();
                    const alignRight = !LEFT_ALIGNED_COLUMNS.has(header.column.id);
                    const sortIcon =
                      sorted === 'asc' ? (
                        <ArrowUp aria-hidden="true" className="size-3 shrink-0" />
                      ) : sorted === 'desc' ? (
                        <ArrowDown aria-hidden="true" className="size-3 shrink-0" />
                      ) : null;

                    return (
                      <th
                        key={header.id}
                        scope="col"
                        aria-sort={
                          sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'
                        }
                        className={cn(
                          'px-2 py-2 font-semibold whitespace-nowrap first:pl-0 last:pr-0',
                          alignRight ? 'text-right' : 'text-left',
                        )}
                      >
                        {header.isPlaceholder ? null : (
                          <button
                            type="button"
                            title={serverPagination ? 'Sort this page' : undefined}
                            className="inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground"
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            {alignRight ? sortIcon : null}
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {alignRight ? null : sortIcon}
                          </button>
                        )}
                      </th>
                    );
                  }),
                )}
              </tr>
            </thead>
            <tbody className={cn('transition-opacity', isUpdating && 'opacity-60')}>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="py-6 text-center text-muted-foreground">
                    {isLoading ? 'Loading trades…' : 'No trades in this run.'}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="border-b last:border-b-0">
                    {row.getAllCells().map((cell) => (
                      <td
                        key={cell.id}
                        className={cn(
                          'px-2 py-2 whitespace-nowrap tabular-nums first:pl-0 last:pr-0',
                          LEFT_ALIGNED_COLUMNS.has(cell.column.id) ? 'text-left' : 'text-right',
                        )}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <ul
            className={cn(
              'flex flex-col gap-2 transition-opacity sm:hidden',
              isUpdating && 'opacity-60',
            )}
          >
            {rows.length === 0 ? (
              <li className="py-4 text-center text-sm text-muted-foreground">
                {isLoading ? 'Loading trades…' : 'No trades in this run.'}
              </li>
            ) : (
              rows.map((row) => <MobileCard key={row.id} trade={row.original} />)
            )}
          </ul>
        </div>

        <nav
          aria-label="Trade pages"
          className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm"
        >
          <div className="mr-auto flex items-center gap-2">
            <label htmlFor="backtest-trades-page-size">Rows</label>
            <Select
              disabled={isLoading}
              value={String(pagination.pageSize)}
              onValueChange={(value) => {
                const nextSize = Number(value);

                if (serverPagination) {
                  serverPagination.onChange(1, nextSize);

                  return;
                }
                table.setPageSize(nextSize);
                table.setPageIndex(0);
              }}
            >
              <SelectTrigger
                id="backtest-trades-page-size"
                aria-label="Rows per page"
                className="h-9 w-[76px] tabular-nums"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZES.map((size) => (
                  <SelectItem key={size} value={String(size)} className="tabular-nums">
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Previous page"
            disabled={isLoading || !table.getCanPreviousPage()}
            onClick={() => {
              table.previousPage();
            }}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          {pageItems(pagination.pageIndex + 1, Math.max(1, table.getPageCount())).map(
            (item, position) =>
              item === 'gap' ? (
                <span
                  key={`gap-${String(position)}`}
                  aria-hidden="true"
                  className="px-1 text-muted-foreground"
                >
                  …
                </span>
              ) : (
                <Button
                  key={item}
                  type="button"
                  variant={item === pagination.pageIndex + 1 ? 'default' : 'ghost'}
                  aria-label={`Page ${String(item)}`}
                  aria-current={item === pagination.pageIndex + 1 ? 'page' : undefined}
                  disabled={isLoading}
                  className={cn(
                    'min-w-9 border px-2.5 tabular-nums',
                    item === pagination.pageIndex + 1
                      ? 'border-primary font-semibold'
                      : 'border-transparent',
                  )}
                  onClick={() => {
                    table.setPageIndex(item - 1);
                  }}
                >
                  {item}
                </Button>
              ),
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Next page"
            disabled={isLoading || !table.getCanNextPage()}
            onClick={() => {
              table.nextPage();
            }}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </nav>
      </CardContent>
    </Card>
  );
}

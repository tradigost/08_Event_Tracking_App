# Task T06b: Add UI pagination (50/page) & "Daha fazla bilet yükle (+500)" button to `TicketsManagerView`

## Goal
Paginate the filtered ticket list in `src/components/TicketsManagerView.tsx` (50 per page using `paginateItems` from `../utils/ticketPagination`) and wire `hasMoreTickets` / `onLoadMoreTickets` from `src/App.tsx`.

## Target Files
- `src/components/TicketsManagerView.tsx`
- `src/App.tsx`

## Requirements
1. **`src/components/TicketsManagerView.tsx`**:
   - Add optional props to `TicketsManagerViewProps`:
     - `hasMoreTickets?: boolean;`
     - `onLoadMoreTickets?: () => void;`
   - Import `DEFAULT_TICKET_UI_PAGE_SIZE`, `paginateItems` from `'../utils/ticketPagination'`.
   - Add `const [currentPage, setCurrentPage] = useState(1);`.
   - Reset `currentPage` to `1` in a `useEffect` whenever search query or category/status filter changes.
   - Compute `const paginated = useMemo(() => paginateItems(filtered, currentPage, DEFAULT_TICKET_UI_PAGE_SIZE), [filtered, currentPage]);` (use whatever variable name holds the filtered ticket array in `TicketsManagerView.tsx`).
   - Render `paginated.items` instead of the full unpaginated `filtered` array.
   - Below the ticket list/table, render a clean, responsive pagination bar in Turkish when `paginated.totalItems > 0`:
     - Left text: `Toplam ${paginated.totalItems} bilet (${paginated.startIndex}–${paginated.endIndex} gösteriliyor)`
     - Controls (when `paginated.totalPages > 1`):
       - **Önceki** button (`disabled={paginated.page <= 1}`, calls `setCurrentPage((p) => Math.max(1, p - 1))`)
       - `Sayfa ${paginated.page} / ${paginated.totalPages}`
       - **Sonraki** button (`disabled={paginated.page >= paginated.totalPages}`, calls `setCurrentPage((p) => Math.min(paginated.totalPages, p + 1))`)
     - If `hasMoreTickets && onLoadMoreTickets`, show a clean button: **`Daha fazla bilet yükle (+500)`** wired to `onLoadMoreTickets`.

2. **`src/App.tsx`**:
   - Destructure `hasMoreTickets` and `loadMoreTickets` from `useEventWorkspace(...)`.
   - Pass `hasMoreTickets={hasMoreTickets}` and `onLoadMoreTickets={loadMoreTickets}` to `<TicketsManagerView ... />`.
   - Do NOT touch any other component or behavior.

3. **Verification**: `npm run verify` MUST pass cleanly.

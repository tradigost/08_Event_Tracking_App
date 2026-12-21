# Task T06a: Create `ticketPagination.ts` + tests & scale `subscribeEventTickets` + `useEventWorkspace`

## Goal
Support loading more than 500 tickets safely (without touching `firestore.rules` and without adding `orderBy` to queries that already have `where('ownerId', '==', ownerId)`).

## Target Files
- `src/utils/ticketPagination.ts` (new)
- `src/utils/ticketPagination.test.ts` (new)
- `src/services/firestoreService.ts` (update `subscribeEventTickets` only)
- `src/hooks/useEventWorkspace.ts` (add `ticketFetchLimit`, `hasMoreTickets`, `loadMoreTickets`)

## Requirements
1. **`src/utils/ticketPagination.ts`** (< 90 lines):
   - Export constants:
     - `export const DEFAULT_TICKET_FETCH_LIMIT = 500;`
     - `export const TICKET_FETCH_STEP = 500;`
     - `export const MAX_TICKET_FETCH_LIMIT = 50000;`
     - `export const DEFAULT_TICKET_UI_PAGE_SIZE = 50;`
   - Export `export function clampTicketFetchLimit(rawLimit: number): number` — returns integer clamped between `1` and `MAX_TICKET_FETCH_LIMIT` (defaulting to `DEFAULT_TICKET_FETCH_LIMIT` if non-finite).
   - Export `export function hasMoreTicketsToLoad(loadedCount: number, currentLimit: number): boolean` — returns `loadedCount >= currentLimit && currentLimit < MAX_TICKET_FETCH_LIMIT`.
   - Export `export interface PaginatedResult<T> { items: T[]; page: number; totalPages: number; totalItems: number; startIndex: number; endIndex: number; }`
   - Export `export function paginateItems<T>(items: T[], requestedPage: number, pageSize = DEFAULT_TICKET_UI_PAGE_SIZE): PaginatedResult<T>`:
     - Safe `pageSize = Math.max(1, Math.floor(pageSize))`.
     - `totalItems = items.length`.
     - `totalPages = Math.max(1, Math.ceil(totalItems / pageSize))`.
     - Clamp `page` to `[1, totalPages]`.
     - Slice `[start, end)` and return 1-based `startIndex` (`totalItems === 0 ? 0 : start + 1`) and `endIndex` (`Math.min(end, totalItems)`).

2. **`src/utils/ticketPagination.test.ts`**:
   - Use `node:test` and `node:assert/strict`.
   - Test: `paginateItems` empty list, exact page boundary (100 items / 50 = 2 pages), partial last page, out-of-range page clamping (`0`, `-5`, `999`), `hasMoreTicketsToLoad` (`499 vs 500`, `500 vs 500`, `50000 vs 50000`), and `clampTicketFetchLimit` (`NaN`, `0`, `1200`, `999999`).

3. **`src/services/firestoreService.ts`**:
   - Update `subscribeEventTickets` signature to accept optional 5th parameter `maxLimit = DEFAULT_TICKET_FETCH_LIMIT` (clamped with `clampTicketFetchLimit(maxLimit)`).
   - Do NOT add `orderBy(...)` (preserve composite-index safety!).

4. **`src/hooks/useEventWorkspace.ts`**:
   - Add `const [ticketFetchLimit, setTicketFetchLimit] = useState(DEFAULT_TICKET_FETCH_LIMIT);`.
   - Reset `ticketFetchLimit` back to `DEFAULT_TICKET_FETCH_LIMIT` when `selectedEventId` changes (and inside `resetWorkspace`).
   - Pass `ticketFetchLimit` to `subscribeEventTickets` (and include `ticketFetchLimit` in the subscription effect deps).
   - Compute `const hasMoreTickets = hasMoreTicketsToLoad(tickets.length, ticketFetchLimit);`.
   - Define `const loadMoreTickets = useCallback(() => setTicketFetchLimit((prev) => clampTicketFetchLimit(prev + TICKET_FETCH_STEP)), []);`.
   - Return `ticketFetchLimit`, `hasMoreTickets`, `loadMoreTickets` alongside existing return fields.

5. **Verification**: `npm run verify` MUST pass cleanly.

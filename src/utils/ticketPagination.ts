export const DEFAULT_TICKET_FETCH_LIMIT = 500;
export const TICKET_FETCH_STEP = 500;
export const MAX_TICKET_FETCH_LIMIT = 50000;
export const DEFAULT_TICKET_UI_PAGE_SIZE = 50;

export function clampTicketFetchLimit(rawLimit: number): number {
  if (!Number.isFinite(rawLimit)) {
    return DEFAULT_TICKET_FETCH_LIMIT;
  }
  return Math.max(1, Math.min(MAX_TICKET_FETCH_LIMIT, Math.floor(rawLimit)));
}

export function hasMoreTicketsToLoad(loadedCount: number, currentLimit: number): boolean {
  return loadedCount >= currentLimit && currentLimit < MAX_TICKET_FETCH_LIMIT;
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
}

export function paginateItems<T>(
  items: T[],
  requestedPage: number,
  pageSize = DEFAULT_TICKET_UI_PAGE_SIZE
): PaginatedResult<T> {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  
  let page = Math.max(1, Math.min(requestedPage, totalPages));
  
  const start = (page - 1) * safePageSize;
  const end = start + safePageSize;
  
  const paginatedItems = items.slice(start, end);
  
  return {
    items: paginatedItems,
    page,
    totalPages,
    totalItems,
    startIndex: totalItems === 0 ? 0 : start + 1,
    endIndex: Math.min(end, totalItems),
  };
}

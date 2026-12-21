# Task T05a: Convert `xlsx`, `jspdf`, and `jspdf-autotable` to dynamic imports

## Goal
Remove heavy static top-level imports of `xlsx`, `jspdf`, and `jspdf-autotable` from `src/utils/bulkImport.ts` and `src/utils/exportReports.ts` so they load on demand only when the user imports/exports files.

## Target Files
- `src/utils/bulkImport.ts`
- `src/utils/exportReports.ts`
- `src/components/BulkTicketImportModal.tsx`
- `src/components/ReportsAndDriveView.tsx`

## Requirements
1. **`src/utils/bulkImport.ts`**:
   - Remove top-level `import * as XLSX from 'xlsx';`.
   - Keep `normalizeCategoryInput`, `sanitizeTicketCode`, and `parseTicketRows` **100% synchronous** (do NOT change their signatures — unit tests rely on them).
   - Inside `parseSpreadsheetFile` (already `async`), add `const XLSX = await import('xlsx');` before `XLSX.read(...)`.
   - Change `downloadTicketImportTemplate()` to `export async function downloadTicketImportTemplate(): Promise<void>` and add `const XLSX = await import('xlsx');` before `XLSX.utils.book_new()`.

2. **`src/utils/exportReports.ts`**:
   - Remove top-level imports of `xlsx`, `jspdf`, and `jspdf-autotable`.
   - Change `exportEventReportExcel` to `export async function exportEventReportExcel(...): Promise<void>` and add `const XLSX = await import('xlsx');`.
   - Change `exportEventReportPdf` to `export async function exportEventReportPdf(...): Promise<void>` and add:
     ```ts
     const [{ jsPDF }, { default: autoTable }] = await Promise.all([
       import('jspdf'),
       import('jspdf-autotable'),
     ]);
     ```

3. **Call sites** (`BulkTicketImportModal.tsx` and `ReportsAndDriveView.tsx`):
   - Keep callers safe with `void downloadTicketImportTemplate()`, `void exportEventReportExcel(...)`, `void exportEventReportPdf(...)` (or `await` if inside an async handler). No unhandled promise warnings or TS errors.
   - Do NOT change any Turkish labels or UI behavior.
   - `npm run verify` MUST pass cleanly.

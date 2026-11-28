export interface InvRow { id: string; estado: string; test: string }
export interface TestTitle { file: string; title: string | null; describes: string[]; kind: string; dynamic?: boolean }
export interface RunResult { file?: string; title: string; fullTitle: string; project?: string; passed: boolean; skipped: boolean }
export interface IdEval { estado: string; tests: number; permite: number; rechaza: number; fallidos: string[]; sinEjecutar: (string | null)[] }
export interface Evaluation { errors: string[]; warnings: string[]; byId: Record<string, IdEval>; totals: Record<string, number> }
export const ESTADOS: string[];
export function tables(md: string): { header: string[]; rows: string[][] }[];
export function opIds(md: string): string[];
export function foIds(md: string): string[];
export function inventory(md: string): InvRow[];
export function testTitles(source: string, file: string): TestTitle[];
export function reportResults(report: unknown): RunResult[];
export function mentions(title: string, id: string): boolean;
export function evaluate(
  input: { sourceIds: string[]; inv: InvRow[]; tests: TestTitle[]; results: RunResult[]; hasReport: boolean },
  opts?: { ids?: string[]; strict?: boolean },
): Evaluation;

import type { PaperSummary } from '@/api/tpaper';

export const ALL_SCHOOLS = '全部学校';
export const ALL_SUBJECTS = '全部学科';

export type LibrarySource = 'all' | 'generated' | 'mock' | 'sample';
export type LibrarySort = 'default' | 'progress' | 'questions';
export type PaperProgressCount = { answered: number; wrong: number; lastExamAt?: number; starred?: number };

export function getPaperSchool(paper: Partial<Pick<PaperSummary, 'id' | 'school'>>): string {
  return paper.school?.trim() || (paper.id?.startsWith('njupt-') ? '南京邮电大学' : '通用');
}

export function splitHeroTitle(raw: string): [string, string?] {
  const trimmed = raw.trim();
  const book = /^(《[^》]{1,14}》)\s*(.+)$/.exec(trimmed);
  if (book) return [book[1], book[2]];
  const paren = /^(.{3,12}?[（(][^）)]{1,6}[）)])\s*(.+)$/.exec(trimmed);
  if (paren) return [paren[1], paren[2]];
  if (trimmed.length > 11) {
    const keyword = /^(.{4,11}?)(期中|期末|综合|模拟|强化|真题)(.*)$/.exec(trimmed);
    if (keyword) return [keyword[1], keyword[2] + keyword[3]];
  }
  return [trimmed];
}

export function computeHeroMetrics(
  paper: Pick<PaperSummary, 'id' | 'title'> & Partial<PaperSummary>,
  progress?: PaperProgressCount,
) {
  const total = Math.max(0, paper.questionCount ?? 0);
  const answered = Math.min(Math.max(progress?.answered ?? 0, 0), total);
  const percent = total > 0 ? Math.round((answered / total) * 100) : 0;
  const isContinuing = answered > 0;
  const [line1, line2] = splitHeroTitle(paper.title);
  const hangingIndent = line1.startsWith('《') ? -5 : 0;
  return { total, answered, percent, isContinuing, line1, line2, hangingIndent };
}

export function countActiveLibraryFilters({
  school,
  subject,
  sort,
  wrongOnly,
}: {
  school: string;
  subject: string;
  sort: LibrarySort;
  wrongOnly: boolean;
}): number {
  return Number(school !== ALL_SCHOOLS) + Number(subject !== ALL_SUBJECTS) + Number(sort !== 'default') + Number(wrongOnly);
}

export function filterAndSortLibraryPapers({
  papers,
  progressMap,
  recentOrder,
  school,
  subject,
  source,
  sort,
  wrongOnly,
  query,
}: {
  papers: readonly PaperSummary[];
  progressMap: Readonly<Record<string, PaperProgressCount | undefined>>;
  recentOrder: readonly string[];
  school: string;
  subject: string;
  source: LibrarySource;
  sort: LibrarySort;
  wrongOnly: boolean;
  query: string;
}): PaperSummary[] {
  const keyword = query.trim().toLowerCase();
  const matches = papers.filter((paper) => {
    const paperSchool = getPaperSchool(paper);
    if (school !== ALL_SCHOOLS && school !== paperSchool) return false;
    if (subject !== ALL_SUBJECTS && subject !== paper.subject?.trim()) return false;
    const isMock = paper.generationKind === 'mock-material' || paper.generationKind === 'mock-paper';
    if (source === 'sample' && !paper.isSample) return false;
    if (source === 'generated' && !!paper.isSample) return false;
    if (source === 'mock' && !isMock) return false;
    if (wrongOnly && (progressMap[paper.id]?.wrong ?? 0) <= 0) return false;
    return !keyword || [paper.title, paper.subject, paperSchool, paper.grade].some((value) => value?.toLowerCase().includes(keyword));
  });

  if (sort === 'questions') return matches.sort((a, b) => (b.questionCount ?? 0) - (a.questionCount ?? 0));
  if (sort === 'progress') {
    const recentRanks = new Map(recentOrder.map((id, index) => [id, index]));
    const rank = (paper: PaperSummary) => recentRanks.get(paper.id) ?? recentOrder.length;
    const date = (paper: PaperSummary) => Date.parse(paper.viewedAt ?? '') || 0;
    const hasProgress = (paper: PaperSummary) => Number((progressMap[paper.id]?.answered ?? 0) > 0);
    return matches.sort((a, b) => hasProgress(b) - hasProgress(a) || rank(a) - rank(b) || date(b) - date(a));
  }
  return matches;
}

export function shouldShowSectionBadge(
  section: string | undefined,
  questionType: string,
  questionTypeLabel: string,
): boolean {
  const cleaned = section?.replace(/^\s*[一二三四五六七八九十百\d]+[、.．]\s*/, '').trim() ?? '';
  if (!cleaned || cleaned === '全卷试题') return false;
  const normalized = cleaned.replace(/^单项选择题?$/, '单选题').replace(/^多项选择题?$/, '多选题');
  if (normalized === questionTypeLabel) return false;
  if ((questionType === 'single-choice' || questionType === 'multiple-choice') && /^选择题?$/.test(normalized)) {
    return false;
  }
  return true;
}

export function parseCustomQuestionCount(raw: string): number | undefined | null {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 50 ? parsed : null;
}

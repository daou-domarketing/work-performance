import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  FileText,
  Video,
  Plus,
  Trash2,
  Download,
  Copy,
  Check,
  RefreshCw,
  AlertCircle,
  Clock,
  Zap,
  BarChart2,
  Calendar,
  Save,
  Layers
} from 'lucide-react';

import { DEFAULT_STATE_V6, INITIAL_MONTHLY_ROWS, INITIAL_POSTS_90, HAS_SEED } from './seed';

const API = 'https://script.google.com/macros/s/AKfycbyHAQCuAXyAOLr1A-9Eu1OScIJZenwZ7C0Lryd0Pg3rYQ3V5tPDj3bYCeHj1ogIK4VdHQ/exec';
const DOC = 'work_performance';
function api(body) {
  return fetch(API, { method: 'POST', credentials: 'omit', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
}

const VIDEO_STATUS_LIST = [
  '업로드 완료',
  '촬영 완료 (편집 중)',
  '촬영 완료 (조율/대기)',
  '촬영 예정',
  '업로드 예정'
];

// ============================================================================
// 3. 방어적 유틸리티 & 스키마 병합 함수 (절대 undefined 에러가 나지 않도록 보장)
// ============================================================================
function toNum(val, fallback = 0) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  const cleaned = String(val).replace(/,/g, '').trim();
  const match = cleaned.match(/-?\d+(\.\d+)?/);
  if (!match) return fallback;
  const parsed = parseFloat(match[0]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toNullableNum(val) {
  if (val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!str || str === '-' || str.includes('집계') || str.includes('미집계')) return null;
  const cleaned = str.replace(/,/g, '');
  const match = cleaned.match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  const parsed = parseFloat(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatClock(dateObj) {
  if (!dateObj || !(dateObj instanceof Date)) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}:${pad(dateObj.getSeconds())}`;
}

function safeMergeWorkspaceState(incoming) {
  if (!incoming || typeof incoming !== 'object') {
    return { ...DEFAULT_STATE_V6 };
  }

  return {
    ...DEFAULT_STATE_V6,
    workspaceTitle:
      typeof incoming.workspaceTitle === 'string' && incoming.workspaceTitle.trim()
        ? incoming.workspaceTitle
        : typeof incoming.title === 'string' && incoming.title.trim()
        ? incoming.title
        : DEFAULT_STATE_V6.workspaceTitle,
    warningBanner:
      typeof incoming.warningBanner === 'string'
        ? incoming.warningBanner
        : typeof incoming.cautionNote === 'string'
        ? incoming.cautionNote
        : DEFAULT_STATE_V6.warningBanner,
    showMonthlyViewsCol: Boolean(incoming.showMonthlyViewsCol),
    timeSim: {
      ...DEFAULT_STATE_V6.timeSim,
      ...(incoming.timeSim && typeof incoming.timeSim === 'object' ? incoming.timeSim : {})
    },
    tokenConfig: {
      ...DEFAULT_STATE_V6.tokenConfig,
      ...(incoming.tokenConfig && typeof incoming.tokenConfig === 'object'
        ? incoming.tokenConfig
        : {})
    },
    monthlyRows:
      Array.isArray(incoming.monthlyRows) && incoming.monthlyRows.length > 0
        ? incoming.monthlyRows
        : DEFAULT_STATE_V6.monthlyRows,
    blogMemo:
      typeof incoming.blogMemo === 'string'
        ? incoming.blogMemo
        : typeof incoming.blogSummaryMemo === 'string'
        ? incoming.blogSummaryMemo
        : DEFAULT_STATE_V6.blogMemo,
    postsList:
      Array.isArray(incoming.postsList) && incoming.postsList.length >= 90
        ? incoming.postsList
        : DEFAULT_STATE_V6.postsList,
    weeklyTrends:
      Array.isArray(incoming.weeklyTrends) && incoming.weeklyTrends.length > 0
        ? incoming.weeklyTrends
        : DEFAULT_STATE_V6.weeklyTrends,
    videoItems:
      Array.isArray(incoming.videoItems) && incoming.videoItems.length > 0
        ? incoming.videoItems
        : DEFAULT_STATE_V6.videoItems,
    videoMemo: typeof incoming.videoMemo === 'string' ? incoming.videoMemo : '',
    extraTasks:
      Array.isArray(incoming.extraTasks) && incoming.extraTasks.length > 0
        ? incoming.extraTasks
        : Array.isArray(incoming.customTasks) && incoming.customTasks.length > 0
        ? incoming.customTasks.map((t, idx) => ({
            id: t?.id || `ext-mig-${idx}`,
            taskName: t?.taskName || t?.name || '',
            beforeState: t?.beforeState || t?.beforeMetric || '',
            afterState: t?.afterState || t?.afterMetric || '',
            tokenNote: t?.tokenNote || t?.tokenUsage || '',
            effectNote: t?.effectNote || t?.improvement || ''
          }))
        : DEFAULT_STATE_V6.extraTasks,
    batch10Log: typeof incoming.batch10Log === 'string' ? incoming.batch10Log : '',
    scratchpad: typeof incoming.scratchpad === 'string' ? incoming.scratchpad : ''
  };
}

// 네이버 블로그 '전체보기 글 목록' 복붙 텍스트 파서
function parseNaverBlogText(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const skipSet = new Set([
    '전체보기 글 목록',
    '글 제목',
    '조회수',
    '작성일',
    '글관리 열기',
    '30줄 보기',
    '목록닫기'
  ]);

  const cleaned = lines.filter((line) => {
    if (skipSet.has(line)) return false;
    if (line.startsWith('전체보기 ') && line.includes('개의 글')) return false;
    if (line.startsWith('페이지 이동하기')) return false;
    if (/^\(\d+\)$/.test(line)) return false;
    return true;
  });

  const datePattern = /^(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?$/;
  const results = [];

  for (let i = 0; i < cleaned.length; i++) {
    const m = cleaned[i].match(datePattern);
    if (m && i >= 2) {
      const year = m[1];
      const monthNum = parseInt(m[2], 10);
      const dayNum = parseInt(m[3], 10);
      const viewsStr = cleaned[i - 1].replace(/,/g, '');
      const titleStr = cleaned[i - 2].replace(/\s*\(\d+\)$/, '').trim();
      const views = /^\d+$/.test(viewsStr) ? parseInt(viewsStr, 10) : 0;
      const isoDate = `${year}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      const periodTag = isoDate >= '2026-10-19' ? 'AI 자동화' : '도입 전(수동)';

      results.push({
        id: `p-paste-${isoDate}-${Math.random().toString(36).slice(2, 7)}`,
        date: isoDate,
        month: `${monthNum}월`,
        title: titleStr,
        views,
        periodTag
      });
    }
  }
  return results;
}

// ============================================================================
// 4. 클래스형 ErrorBoundary (예기치 않은 렌더링 오류 시 안전 복구 화면 제공)
// ============================================================================
class WorkspaceErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || '알 수 없는 렌더링 오류가 발생했습니다.'
    };
  }

  componentDidCatch(error, info) {
    console.error('Workspace ErrorBoundary caught:', error, info);
  }

  handleSafeReset = () => {
    if (typeof this.props.onReset === 'function') {
      this.props.onReset();
    }
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-rose-200 shadow-lg p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  화면 표시 중 일시적인 데이터 충돌이 감지되었습니다
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  이전 버전 데이터 형식과의 충돌을 정리하고 안전 모드로 즉시 복구할 수 있습니다.
                </p>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 font-mono break-all">
              {this.state.errorMessage}
            </div>
            <button
              type="button"
              onClick={this.handleSafeReset}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold transition cursor-pointer"
            >
              안전 모드로 복구 (v6 기본 실데이터 재적용)
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ============================================================================
// 5. 순수 SVG 월별 발행량 비교 막대 차트 (외부 차트 라이브러리 무의존)
// ============================================================================
function MonthlyVolumeSvgChart({ rows, baselineAvg }) {
  const [hoverIndex, setHoverIndex] = useState(null);
  const [showDecPace, setShowDecPace] = useState(true);

  const safeRows = Array.isArray(rows) ? rows : [];

  const chartItems = useMemo(() => {
    return safeRows.map((r) => {
      const manual = toNum(r?.manualPosts, 0);
      const ai = toNum(r?.aiPosts, 0);
      const total = manual + ai;
      const days = toNum(r?.days, 30);
      const isDecPartial = String(r?.monthLabel || '').includes('12') && days > 0 && days < 25;
      const pace = isDecPartial ? DEC_PLAN_POSTS : null;
      return {
        id: r?.id || Math.random().toString(),
        label: r?.shortLabel || r?.monthLabel || '-',
        fullLabel: r?.monthLabel || '-',
        manual,
        ai,
        total,
        pace,
        note: r?.note || ''
      };
    });
  }, [safeRows]);

  const maxY = useMemo(() => {
    const vals = chartItems.map((c) => (showDecPace && c.pace ? Math.max(c.total, c.pace) : c.total));
    const highest = Math.max(24, ...vals);
    return Math.ceil(highest / 5) * 5 + 2;
  }, [chartItems, showDecPace]);

  const svgW = 860;
  const svgH = 270;
  const padL = 46;
  const padR = 28;
  const padT = 30;
  const padB = 46;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const slotW = chartItems.length > 0 ? plotW / chartItems.length : plotW;

  const yPos = (val) => padT + plotH - (Math.max(0, val) / maxY) * plotH;
  const barHeight = (val) => (Math.max(0, val) / maxY) * plotH;

  const baseLineY = yPos(baselineAvg || 8.3);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
            <span className="w-3 h-3 rounded-xs bg-slate-300 inline-block" />
            수동 발행 (도입 전)
          </span>
          <span className="inline-flex items-center gap-1.5 text-indigo-700 font-semibold">
            <span className="w-3 h-3 rounded-xs bg-indigo-600 inline-block" />
            AI 자동화 발행 (10/19~)
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-700 font-semibold">
            <span className="w-4 border-t-2 border-dashed border-amber-500 inline-block" />
            도입 전 월평균 ({Number(baselineAvg || 8.3).toFixed(1)}건/월)
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowDecPace((prev) => !prev)}
          className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition cursor-pointer ${
            showDecPace
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
          }`}
        >
          12월 계획 20건(주 4회×5주) 점선: {showDecPace ? '표시 중' : '숨김'}
        </button>
      </div>

      <div className="w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-50/40 p-2">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto min-w-[600px] select-none">
          {/* Y축 가이드 라인 */}
          {[0, 5, 10, 15, 20, 25, 30]
            .filter((tick) => tick <= maxY)
            .map((tick) => {
              const y = yPos(tick);
              return (
                <g key={tick}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={svgW - padR}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray={tick === 0 ? '' : '3 3'}
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px]"
                  >
                    {tick}건
                  </text>
                </g>
              );
            })}

          {/* 원래 월평균 8.3건 기준 점선 */}
          <line
            x1={padL}
            y1={baseLineY}
            x2={svgW - padR}
            y2={baseLineY}
            stroke="#f59e0b"
            strokeWidth="1.8"
            strokeDasharray="6 4"
          />
          <rect
            x={svgW - padR - 134}
            y={baseLineY - 17}
            width={130}
            height={15}
            rx={4}
            fill="#fffbeb"
            stroke="#fde68a"
          />
          <text
            x={svgW - padR - 69}
            y={baseLineY - 6}
            textAnchor="middle"
            className="fill-amber-800 text-[9.5px] font-bold"
          >
            원래 평균 {Number(baselineAvg || 8.3).toFixed(1)}건/월
          </text>

          {/* 막대 렌더링 */}
          {chartItems.map((item, idx) => {
            const cx = padL + slotW * idx + slotW / 2;
            const bw = Math.min(44, slotW * 0.56);
            const x = cx - bw / 2;

            const manualH = barHeight(item.manual);
            const aiH = barHeight(item.ai);
            const totalH = barHeight(item.total);

            const manualTop = padT + plotH - manualH;
            const totalTop = padT + plotH - totalH;
            const isHovered = hoverIndex === idx;

            return (
              <g
                key={item.id}
                onMouseEnter={() => setHoverIndex(idx)}
                onMouseLeave={() => setHoverIndex(null)}
                className="cursor-pointer"
              >
                <rect
                  x={padL + slotW * idx + 2}
                  y={padT - 6}
                  width={Math.max(10, slotW - 4)}
                  height={plotH + 6}
                  rx={6}
                  fill={isHovered ? '#cbd5e1' : 'transparent'}
                  opacity={isHovered ? 0.25 : 0}
                />

                {/* 12월 계획(주 4회×5주) 가이드 막대 */}
                {showDecPace && item.pace && item.pace > item.total && (
                  <g>
                    <rect
                      x={x}
                      y={yPos(item.pace)}
                      width={bw}
                      height={barHeight(item.pace)}
                      rx={5}
                      fill="#ecfdf5"
                      stroke="#10b981"
                      strokeWidth="1.5"
                      strokeDasharray="4 3"
                    />
                    <text
                      x={cx}
                      y={yPos(item.pace) - 5}
                      textAnchor="middle"
                      className="fill-emerald-700 text-[9.5px] font-bold"
                    >
                      계획 {item.pace}건
                    </text>
                  </g>
                )}

                {/* 수동 발행분 (하단 슬레이트 막대) */}
                {item.manual > 0 && (
                  <rect
                    x={x}
                    y={manualTop}
                    width={bw}
                    height={Math.max(2, manualH)}
                    rx={item.ai > 0 ? 0 : 5}
                    fill="#cbd5e1"
                  />
                )}

                {/* AI 발행분 (상단 인디고/에메랄드 막대) */}
                {item.ai > 0 && (
                  <rect
                    x={x}
                    y={totalTop}
                    width={bw}
                    height={Math.max(2, aiH)}
                    rx={5}
                    fill={item.pace ? '#10b981' : '#4f46e5'}
                  />
                )}

                {/* 상단 총 건수 텍스트 */}
                <text
                  x={cx}
                  y={totalTop - 6}
                  textAnchor="middle"
                  className={`text-[11px] font-extrabold ${
                    item.ai > 0
                      ? item.pace
                        ? 'fill-emerald-700'
                        : 'fill-indigo-700'
                      : 'fill-slate-700'
                  }`}
                >
                  {item.total}건
                </text>

                {/* X축 라벨 */}
                <text
                  x={cx}
                  y={padT + plotH + 18}
                  textAnchor="middle"
                  className={`text-[10.5px] ${
                    item.ai > 0 ? 'fill-indigo-950 font-bold' : 'fill-slate-600 font-medium'
                  }`}
                >
                  {item.label}
                </text>

                {item.manual > 0 && item.ai > 0 && (
                  <text
                    x={cx}
                    y={padT + plotH + 31}
                    textAnchor="middle"
                    className="fill-indigo-600 text-[9px] font-semibold"
                  >
                    (수동{item.manual}+AI{item.ai})
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* 호버 툴팁 바 */}
      {hoverIndex !== null && chartItems[hoverIndex] && (
        <div className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong className="text-indigo-300 mr-2">{chartItems[hoverIndex].fullLabel}</strong>
            <span>
              총 {chartItems[hoverIndex].total}건 (수동 {chartItems[hoverIndex].manual}건 / AI{' '}
              {chartItems[hoverIndex].ai}건)
            </span>
            {chartItems[hoverIndex].note && (
              <span className="text-slate-300 ml-2">· {chartItems[hoverIndex].note}</span>
            )}
          </div>
          <span className="text-emerald-300 font-semibold">
            원래 평균({Number(baselineAvg || 8.3).toFixed(1)}건) 대비{' '}
            {((chartItems[hoverIndex].total / Math.max(0.1, baselineAvg || 8.3))).toFixed(2)}배
          </span>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 12월 발행 계획: 주 4회 × 5주. 10편 묶음은 스톡으로 쌓아 두고 주 4회 발행을 유지
const DEC_PLAN_POSTS = 4 * 5;

// 6. 메인 워크스페이스 컴포넌트
// ============================================================================
function WorkspaceContent({ externalResetSeq }) {
  const [state, setState] = useState(DEFAULT_STATE_V6);
  const [user, setUser] = useState(null);
  const [saveStatus, setSaveStatus] = useState('loading'); // 'loading' | 'saving' | 'saved' | 'error'
  const [lastSavedAt, setLastSavedAt] = useState(null);

  // 탭: 'tab1_blog' | 'tab2_posts' | 'tab3_video' | 'tab4_extra'
  const [activeTab, setActiveTab] = useState('tab1_blog');

  // 탭 2 필터/모달 상태
  const [monthFilter, setMonthFilter] = useState('전체');
  const [tagFilter, setTagFilter] = useState('전체');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState('dateDesc'); // 'dateDesc' | 'viewsDesc'
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteRawText, setPasteRawText] = useState('');

  // 탭 3 영상 상태 필터
  const [videoFilter, setVideoFilter] = useState('전체');

  // 복원 확인 모달 & 토스트 메시지
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [toastMsg, setToastMsg] = useState(null);

  const isTypingRef = useRef(false);
  const debounceTimerRef = useRef(null);
  const hasInitializedRef = useRef(false);

  const triggerToast = useCallback((msg) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2700);
  }, []);

  // ErrorBoundary 복구 시 초기화 동기화
  useEffect(() => {
    if (externalResetSeq > 0) {
      window.location.reload();
    }
  }, [externalResetSeq]);

  // --- 구글 시트(개인 계정 Apps Script) 저장 ---
  const verRef = useRef(0);
  const savingRef = useRef(false);
  const pendingRef = useRef(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    api({ action: 'load', doc: DOC })
      .then((r) => {
        if (r.version && r.html) {
          setState(safeMergeWorkspaceState(JSON.parse(r.html)));
          verRef.current = r.version;
          setLastSavedAt(new Date());
          setSaveStatus('saved');
        } else if (HAS_SEED) {
          verRef.current = 0;
          setState({ ...DEFAULT_STATE_V6 });
          persistState({ ...DEFAULT_STATE_V6 });
          api({ action: 'save', doc: DOC + '_seed', html: JSON.stringify(DEFAULT_STATE_V6), baseVersion: 0, force: true });
        } else {
          setSaveStatus('error');
        }
        setLoaded(true);
      })
      .catch(() => { setSaveStatus('error'); setLoaded(true); });
    return () => { if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current); };
  }, []);

  const flush = useCallback(() => {
    if (savingRef.current || !pendingRef.current) return;
    const next = pendingRef.current;
    pendingRef.current = null;
    savingRef.current = true;
    setSaveStatus('saving');
    api({ action: 'save', doc: DOC, html: JSON.stringify({ ...next, updatedAt: new Date().toISOString() }), baseVersion: verRef.current })
      .then((r) => {
        savingRef.current = false;
        if (r.ok) {
          verRef.current = r.version;
          setSaveStatus('saved');
          setLastSavedAt(new Date());
          if (pendingRef.current) flush();
        } else if (r.conflict) {
          if (window.confirm('다른 창에서 먼저 저장한 내용이 있습니다.\n[확인] 내 화면 내용으로 덮어쓰기\n[취소] 최신 내용 불러오기')) {
            verRef.current = r.version;
            pendingRef.current = next;
            flush();
          } else {
            window.location.reload();
          }
        } else {
          setSaveStatus('error');
        }
      })
      .catch(() => { savingRef.current = false; pendingRef.current = pendingRef.current || next; setSaveStatus('error'); });
  }, []);

  const persistState = useCallback((nextState) => {
    pendingRef.current = nextState;
    setSaveStatus('saving');
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(flush, 1000);
  }, [flush]);

  useEffect(() => {
    const h = (e) => { if (pendingRef.current || savingRef.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);

  const updateState = useCallback(
    (updater) => {
      setState((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
        persistState(next);
        return next;
      });
    },
    [persistState]
  );

  // ============================================================================
  // 7. 파생 KPI 및 토큰/시간 효율 자동 계산
  // ============================================================================
  const metrics = useMemo(() => {
    const rows = Array.isArray(state?.monthlyRows) ? state.monthlyRows : INITIAL_MONTHLY_ROWS;
    const tc = state?.tokenConfig || DEFAULT_STATE_V6.tokenConfig;
    const ts = state?.timeSim || DEFAULT_STATE_V6.timeSim;

    const weeklyLimitM = Math.max(1, toNum(tc.weeklyLimitM, 290));
    const tokensPerPostM = Math.max(0, toNum(tc.tokensPerPostM, 5.0));
    const krwPerPost = Math.max(0, toNum(tc.krwPerPost, 3800));
    const weeklyFreq = Math.max(1, toNum(tc.weeklyFreq, 4));
    const bufferFactor = Math.max(1, toNum(tc.bufferFactor, 1.25));

    const beforeH = Math.max(0, toNum(ts.beforeHoursPerPost, 4.0));
    const afterH = Math.max(0, toNum(ts.afterHoursPerPost, 0.8));

    // 4~9월 (도입 전 온전한 6개월) 평균 발행량
    const aprToSepRows = rows.filter((r) => r?.phase === '도입 전');
    const aprToSepCount = Math.max(1, aprToSepRows.length);
    const aprToSepPosts = aprToSepRows.reduce(
      (sum, r) => sum + toNum(r?.manualPosts, 0) + toNum(r?.aiPosts, 0),
      0
    );
    const baselineAvg = aprToSepPosts / aprToSepCount; // 50 / 6 = 8.33건

    // AI 도입 후 발행량 (10/19~12/9 = 13일 + 30일 + 9일 = 52일간 38건)
    const totalAiPosts = rows.reduce((sum, r) => sum + toNum(r?.aiPosts, 0), 0);
    const totalAiDays = rows.reduce((sum, r) => {
      const aiCnt = toNum(r?.aiPosts, 0);
      if (aiCnt <= 0) return sum;
      if (r?.aiDays) return sum + toNum(r.aiDays, 13);
      return sum + toNum(r?.days, 30);
    }, 0);

    const effectiveAiDays = Math.max(1, totalAiDays || 52);
    const aiMonthlyEquiv = (totalAiPosts / effectiveAiDays) * 30; // 21.92건/월
    const volumeMult = baselineAvg > 0 ? aiMonthlyEquiv / baselineAvg : 0;
    const volumeGrowthPct = baselineAvg > 0 ? ((aiMonthlyEquiv - baselineAvg) / baselineAvg) * 100 : 0;

    // 11월 단일 월 & 12월 페이스
    const novRow = rows.find((r) => String(r?.monthLabel || '').includes('2026.11'));
    const novPosts = novRow ? toNum(novRow.manualPosts, 0) + toNum(novRow.aiPosts, 0) : 21;

    const decRow = rows.find((r) => String(r?.monthLabel || '').includes('2026.12'));
    const decPosts = decRow ? toNum(decRow.manualPosts, 0) + toNum(decRow.aiPosts, 0) : 9;
    const decDays = Math.max(1, toNum(decRow?.days, 9));
    const decPace = DEC_PLAN_POSTS;

    // 시간 단축 시뮬레이션
    const timeReductionPct = beforeH > 0 ? ((beforeH - afterH) / beforeH) * 100 : 0;
    const savedHoursPerPost = Math.max(0, beforeH - afterH);
    const totalSavedHours = +(totalAiPosts * savedHoursPerPost).toFixed(1);

    // 주간 토큰 점유율 계산 (주 N회 기준 vs 10편 일괄 스톡)
    const isBatch10Mode = weeklyFreq === 10;
    const weeklyExactM = isBatch10Mode ? 48.0 : +(weeklyFreq * tokensPerPostM).toFixed(1);
    const weeklyExactPct = (weeklyExactM / weeklyLimitM) * 100;
    const weeklyBufferedPct = isBatch10Mode
      ? Math.min(100, (50 / weeklyLimitM) * 100)
      : Math.min(100, weeklyExactPct * bufferFactor);
    const remainingPct = Math.max(0, 100 - weeklyBufferedPct);
    const weeklyKrw = isBatch10Mode ? 39000 : Math.round(weeklyFreq * krwPerPost);

    // 행별 토큰/비용/시간 병합
    const enrichedRows = rows.map((r) => {
      const mPosts = toNum(r?.manualPosts, 0);
      const aPosts = toNum(r?.aiPosts, 0);
      const totalPosts = mPosts + aPosts;
      const estHours = +(mPosts * beforeH + aPosts * afterH).toFixed(1);

      const customM = toNullableNum(r?.customTokensM);
      const tokensM = aPosts > 0 ? (customM !== null ? customM : +(aPosts * tokensPerPostM).toFixed(1)) : 0;

      const customW = toNullableNum(r?.customKrw);
      const krwVal = aPosts > 0 ? (customW !== null ? customW : Math.round(aPosts * krwPerPost)) : 0;

      return {
        ...r,
        mPosts,
        aPosts,
        totalPosts,
        estHours,
        tokensM,
        krwVal
      };
    });

    const cumulativeAiTokensM = +enrichedRows.reduce((s, r) => s + r.tokensM, 0).toFixed(1);
    const cumulativeAiKrw = enrichedRows.reduce((s, r) => s + r.krwVal, 0);

    return {
      aprToSepPosts,
      baselineAvg,
      totalAiPosts,
      effectiveAiDays,
      aiMonthlyEquiv,
      volumeMult,
      volumeGrowthPct,
      novPosts,
      decPosts,
      decDays,
      decPace,
      beforeH,
      afterH,
      timeReductionPct,
      totalSavedHours,
      weeklyLimitM,
      tokensPerPostM,
      krwPerPost,
      weeklyFreq,
      weeklyExactM,
      weeklyExactPct,
      weeklyBufferedPct,
      remainingPct,
      weeklyKrw,
      enrichedRows,
      cumulativeAiTokensM,
      cumulativeAiKrw
    };
  }, [state.monthlyRows, state.tokenConfig, state.timeSim]);

  // --- 탭 2: 포스트 필터링 & 집계 ---
  const postsData = useMemo(() => {
    const list = Array.isArray(state?.postsList) ? state.postsList : INITIAL_POSTS_90;
    const aiCount = list.filter((p) => p?.periodTag === 'AI 자동화' || String(p?.date) >= '2026-10-19').length;
    const manualCount = list.length - aiCount;

    const monthCounts = {};
    list.forEach((p) => {
      const m = p?.month || '기타';
      monthCounts[m] = (monthCounts[m] || 0) + 1;
    });

    const orderedMonths = ['12월', '11월', '10월', '9월', '8월', '7월', '6월', '5월', '4월', '3월', '2월', '1월'].filter(
      (m) => monthCounts[m] > 0
    );

    const filtered = list
      .filter((p) => {
        if (monthFilter !== '전체' && p?.month !== monthFilter) return false;
        if (tagFilter !== '전체' && p?.periodTag !== tagFilter) return false;
        if (
          searchQuery.trim() &&
          !String(p?.title || '')
            .toLowerCase()
            .includes(searchQuery.trim().toLowerCase())
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortOrder === 'viewsDesc') {
          return toNum(b?.views, 0) - toNum(a?.views, 0);
        }
        return String(b?.date || '').localeCompare(String(a?.date || ''));
      });

    return {
      total: list.length,
      aiCount,
      manualCount,
      monthCounts,
      orderedMonths,
      filtered
    };
  }, [state.postsList, monthFilter, tagFilter, searchQuery, sortOrder]);

  // --- 탭 3: 관리자교육 가이드 영상 집계 ---
  const videoStats = useMemo(() => {
    const list = Array.isArray(state?.videoItems) ? state.videoItems : [];
    const total = list.length;
    const done = list.filter((v) => v?.status === '업로드 완료').length;
    const inProgress = list.filter(
      (v) => v?.status === '촬영 완료 (편집 중)' || v?.status === '촬영 완료 (조율/대기)'
    ).length;
    const planned = list.filter((v) => v?.status === '촬영 예정' || v?.status === '업로드 예정').length;

    const editVals = list.map((v) => toNullableNum(v?.editHours)).filter((v) => v !== null);
    const coordVals = list.map((v) => toNullableNum(v?.coordHours)).filter((v) => v !== null);

    const avgEdit =
      editVals.length > 0 ? (editVals.reduce((a, b) => a + b, 0) / editVals.length).toFixed(1) : null;
    const avgCoord =
      coordVals.length > 0 ? (coordVals.reduce((a, b) => a + b, 0) / coordVals.length).toFixed(1) : null;

    const filtered = list.filter((v) => {
      if (videoFilter === '전체') return true;
      if (videoFilter === '업로드 완료') return v?.status === '업로드 완료';
      if (videoFilter === '촬영 완료(편집·조율 중)') {
        return v?.status === '촬영 완료 (편집 중)' || v?.status === '촬영 완료 (조율/대기)';
      }
      if (videoFilter === '촬영·업로드 예정') {
        return v?.status === '촬영 예정' || v?.status === '업로드 예정';
      }
      return true;
    });

    return { total, done, inProgress, planned, avgEdit, avgCoord, filtered };
  }, [state.videoItems, videoFilter]);

  // ============================================================================
  // 8. 이벤트 핸들러 모음
  // ============================================================================
  const handleMonthlyCellChange = (id, field, val) => {
    updateState((prev) => ({
      ...prev,
      monthlyRows: (prev.monthlyRows || []).map((row) =>
        row.id === id ? { ...row, [field]: val } : row
      )
    }));
  };

  const handleAddMonthlyRow = () => {
    updateState((prev) => ({
      ...prev,
      monthlyRows: [
        ...(prev.monthlyRows || []),
        {
          id: `m-${Date.now()}`,
          monthLabel: '2026.12 (추가)',
          shortLabel: '추가',
          phase: 'AI 가동중',
          days: 30,
          manualPosts: 0,
          aiPosts: 0,
          monthlyViews: '-',
          customTokensM: '',
          customKrw: '',
          note: ''
        }
      ]
    }));
  };

  const handleDeleteMonthlyRow = (id) => {
    updateState((prev) => ({
      ...prev,
      monthlyRows: (prev.monthlyRows || []).filter((r) => r.id !== id)
    }));
  };

  const handlePastePostsImport = () => {
    const parsed = parseNaverBlogText(pasteRawText);
    if (parsed.length === 0) {
      triggerToast('인식된 글 목록이 없습니다. 네이버 블로그 전체보기 목록을 그대로 붙여넣어 주세요.');
      return;
    }

    let added = 0;
    updateState((prev) => {
      const existing = Array.isArray(prev.postsList) ? prev.postsList : [];
      const seen = new Set(existing.map((p) => `${p.date}::${String(p.title).trim()}`));
      const fresh = parsed.filter((item) => {
        const key = `${item.date}::${item.title}`;
        if (seen.has(key)) return false;
        seen.add(key);
        added += 1;
        return true;
      });
      const merged = [...existing, ...fresh].sort((a, b) =>
        String(b.date).localeCompare(String(a.date))
      );
      return { ...prev, postsList: merged };
    });

    setPasteRawText('');
    setShowPasteModal(false);
    triggerToast(`중복 제외 신규 포스트 ${added}건이 자동 추가되었습니다.`);
  };

  const handlePostChange = (id, field, val) => {
    updateState((prev) => ({
      ...prev,
      postsList: (prev.postsList || []).map((p) => {
        if (p.id !== id) return p;
        const next = { ...p, [field]: val };
        if (field === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
          next.month = `${parseInt(val.slice(5, 7), 10)}월`;
          next.periodTag = val >= '2026-10-19' ? 'AI 자동화' : '도입 전(수동)';
        }
        return next;
      })
    }));
  };

  const handleAddPost = () => {
    updateState((prev) => ({
      ...prev,
      postsList: [
        {
          id: `p-${Date.now()}`,
          date: '2026-12-15',
          month: '12월',
          title: '새 블로그 발행 글 제목 입력',
          views: 0,
          periodTag: 'AI 자동화'
        },
        ...(prev.postsList || [])
      ]
    }));
  };

  const handleDeletePost = (id) => {
    updateState((prev) => ({
      ...prev,
      postsList: (prev.postsList || []).filter((p) => p.id !== id)
    }));
  };

  const handleWeeklyChange = (id, field, val) => {
    updateState((prev) => ({
      ...prev,
      weeklyTrends: (prev.weeklyTrends || []).map((w) =>
        w.id === id ? { ...w, [field]: val } : w
      )
    }));
  };

  const handleVideoChange = (id, field, val) => {
    updateState((prev) => ({
      ...prev,
      videoItems: (prev.videoItems || []).map((v) =>
        v.id === id ? { ...v, [field]: val } : v
      )
    }));
  };

  const handleAddVideo = () => {
    updateState((prev) => ({
      ...prev,
      videoItems: [
        ...(prev.videoItems || []),
        {
          id: `vid-${Date.now()}`,
          status: '촬영 예정',
          title: '',
          shootDate: '',
          uploadDate: '',
          editHours: '',
          coordHours: '',
          note: '',
          placeholder: '새 관리자교육 가이드 영상 편명 입력'
        }
      ]
    }));
  };

  const handleDeleteVideo = (id) => {
    updateState((prev) => ({
      ...prev,
      videoItems: (prev.videoItems || []).filter((v) => v.id !== id)
    }));
  };

  const handleExtraTaskChange = (id, field, val) => {
    updateState((prev) => ({
      ...prev,
      extraTasks: (prev.extraTasks || []).map((t) =>
        t.id === id ? { ...t, [field]: val } : t
      )
    }));
  };

  const handleAddExtraTask = () => {
    updateState((prev) => ({
      ...prev,
      extraTasks: [
        ...(prev.extraTasks || []),
        {
          id: `ext-${Date.now()}`,
          taskName: '',
          beforeState: '',
          afterState: '',
          tokenNote: '',
          effectNote: ''
        }
      ]
    }));
  };

  const handleDeleteExtraTask = (id) => {
    updateState((prev) => ({
      ...prev,
      extraTasks: (prev.extraTasks || []).filter((t) => t.id !== id)
    }));
  };

  const handleResetAll = async () => {
    if (!HAS_SEED) {
      const r = await api({ action: 'load', doc: DOC + '_seed' });
      if (!r.html) { triggerToast('기본 데이터 사본을 찾지 못했습니다.'); return; }
      updateState(safeMergeWorkspaceState(JSON.parse(r.html)));
      setShowResetConfirm(false);
      triggerToast('처음 기본 데이터로 복구되었습니다.');
      return;
    }
    updateState({ ...DEFAULT_STATE_V6 });
    setShowResetConfirm(false);
    triggerToast('v6 기본 실데이터(90건 포스트 및 확정 토큰 모델)로 복구되었습니다.');
  };

  // --- 마크다운 보고서 복사 ---
  const handleCopyMarkdown = () => {
    const md = [];
    md.push(`# ${state.workspaceTitle}`);
    md.push(`> 기준일: ${new Date().toLocaleDateString('ko-KR')} | AI 자동화 본격 가동일: 2026.10.19`);
    md.push('');
    md.push(`## 1. 네이버 '다우오피스HR' 블로그 AI 자동화 성과 요약`);
    md.push(`> ${state.warningBanner}`);
    md.push('');
    md.push(`- **도입 전 원래 월평균 발행량 (4~9월, 6개월 ${metrics.aprToSepPosts}건):** **${metrics.baselineAvg.toFixed(1)}건/월** (수동 상한 월 10건)`);
    md.push(`- **AI 도입 후 월평균 환산 (10/19~12/9, ${metrics.effectiveAiDays}일간 ${metrics.totalAiPosts}건):** **${metrics.aiMonthlyEquiv.toFixed(1)}건/월** (기존 대비 **${metrics.volumeMult.toFixed(2)}배 / +${metrics.volumeGrowthPct.toFixed(0)}%** 증가, 11월 단일 월 **${metrics.novPosts}건**, 12월 9일간 **${metrics.decPosts}건** = 월 ${metrics.decPace}건 페이스)`);
    md.push(`- **건당 작업 시간 단축:** 건당 **${metrics.beforeH}시간 → ${metrics.afterH}시간 (${metrics.timeReductionPct.toFixed(0)}% 단축)** / AI 발행 ${metrics.totalAiPosts}편 기준 총 **${metrics.totalSavedHours}시간 절감**`);
    md.push(`- **주간 토큰 점유율 및 누적 비용 가치:** 1편당 약 **${metrics.tokensPerPostM}M 토큰 (${metrics.krwPerPost.toLocaleString()}원)**. 주 4회 발행 시 주간 전체 한도(${metrics.weeklyLimitM}M)의 **약 8~10%**만 소모(나머지 90% 타 업무 활용). 52일간 ${metrics.totalAiPosts}편 누적 **${metrics.cumulativeAiTokensM}M (${metrics.cumulativeAiKrw.toLocaleString()}원 가치)** 소모.`);
    md.push('');
    md.push(`### 월별 발행량 · 투입시간 · 토큰 비교 (4월~12월)`);
    md.push(`| 기간 | 단계 | 총 발행(건) | 수동/AI | 월 투입시간(h) | AI 토큰(M) | 환산 가치(원) | 비고 |`);
    md.push(`| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |`);
    metrics.enrichedRows.forEach((r) => {
      md.push(
        `| ${r.monthLabel} | ${r.phase} | **${r.totalPosts}건** | 수동 ${r.mPosts} / AI ${r.aPosts} | ${r.estHours}h | ${
          r.tokensM > 0 ? `${r.tokensM}M` : '-'
        } | ${r.krwVal > 0 ? `${r.krwVal.toLocaleString()}원` : '-'} | ${r.note || '-'} |`
      );
    });
    md.push('');
    if (state.blogMemo?.trim()) {
      md.push(`### 핵심 성과 코멘트`);
      md.push(state.blogMemo.trim());
      md.push('');
    }
    md.push(`## 2. 관리자교육 가이드 영상 제작 일정 현황`);
    md.push(
      `- 총 ${videoStats.total}편 (업로드 완료 ${videoStats.done}편 / 촬영 완료·편집·조율 중 ${videoStats.inProgress}편 / 예정 ${videoStats.planned}편)`
    );
    md.push(
      `- 평균 편집 소요: **${videoStats.avgEdit ?? '-'}시간** | 평균 조율 소요: **${videoStats.avgCoord ?? '-'}시간**`
    );
    md.push('');
    md.push(`| 상태 | 편명 / 영상 주제 | 촬영일 | 업로드(예정)일 | 편집(h) | 조율(h) | 비고 |`);
    md.push(`| :--- | :--- | :---: | :---: | :---: | :---: | :--- |`);
    (state.videoItems || []).forEach((v) => {
      md.push(
        `| ${v.status} | ${v.title || '(미입력)'} | ${v.shootDate || '-'} | ${v.uploadDate || '-'} | ${
          v.editHours || '-'
        } | ${v.coordHours || '-'} | ${v.note || '-'} |`
      );
    });

    const ta = document.createElement('textarea');
    ta.value = md.join('\n');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      triggerToast('마크다운 보고서가 클립보드에 복사되었습니다.');
    } catch (e) {
      triggerToast('복사 중 오류가 발생했습니다.');
    } finally {
      document.body.removeChild(ta);
    }
  };

  // --- CSV 내보내기 ---
  const handleExportCSV = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [];

    lines.push(['[1] 다우오피스HR 블로그 월별 성과 (4월~12월)']);
    lines.push(['기간', '단계', '총 발행(건)', '수동(건)', 'AI(건)', '추정 투입시간(h)', 'AI 토큰(M)', '환산가치(원)', '참고 월간조회수', '비고']);
    metrics.enrichedRows.forEach((r) => {
      lines.push([
        r.monthLabel,
        r.phase,
        r.totalPosts,
        r.mPosts,
        r.aPosts,
        r.estHours,
        r.tokensM > 0 ? `${r.tokensM}M` : '-',
        r.krwVal > 0 ? r.krwVal : '-',
        r.monthlyViews,
        r.note
      ]);
    });
    lines.push([]);
    lines.push([`[2] 전체 발행 글 목록 (${(state.postsList || []).length}건)`]);
    lines.push(['발행일', '월', '구분', '참고 누적조회수', '제목']);
    (state.postsList || []).forEach((p) => {
      lines.push([p.date, p.month, p.periodTag, p.views, p.title]);
    });
    lines.push([]);
    lines.push(['[3] 관리자교육 가이드 영상 제작 일정']);
    lines.push(['상태', '편명/주제', '촬영일', '업로드(예정)일', '편집 소요(h)', '조율 소요(h)', '비고']);
    (state.videoItems || []).forEach((v) => {
      lines.push([v.status, v.title, v.shootDate, v.uploadDate, v.editHours, v.coordHours, v.note]);
    });

    const blob = new Blob(['\uFEFF' + lines.map((row) => row.map(esc).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.setAttribute('download', `다우오피스HR_업무성과_일정_v6_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    triggerToast('CSV 파일이 다운로드되었습니다.');
  };

  if (!loaded) {
    return <div className="min-h-screen flex items-center justify-center text-slate-500 text-sm">불러오는 중…</div>;
  }
  if (!HAS_SEED && verRef.current === 0) {
    return <div className="min-h-screen flex items-center justify-center text-rose-600 text-sm">저장된 데이터를 불러오지 못했습니다. 새로고침해 주세요.</div>;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      {/* 상단 고정 헤더 */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 shadow-2xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Zap className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  value={state.workspaceTitle}
                  onChange={(e) => updateState({ workspaceTitle: e.target.value })}
                  className="w-full text-base sm:text-lg font-bold text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-indigo-400 focus:bg-white rounded-lg px-2 py-0.5 -ml-2 outline-none truncate"
                />
                <p className="text-xs text-slate-500 truncate">
                  v6 안정화 버전 · 4~12월 90건 실데이터 & 토큰 점유율(~8~10%) 반영 · 모든 입력 즉시 자동 저장
                </p>
              </div>
            </div>

            {/* 자동 저장 상태 표시 & 상단 액션 버튼 */}
            <div className="flex flex-wrap items-center gap-2">
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                  saveStatus === 'saving' || saveStatus === 'loading'
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : saveStatus === 'error'
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}
              >
                {saveStatus === 'saving' || saveStatus === 'loading' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>자동 저장 중...</span>
                  </>
                ) : saveStatus === 'error' ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>저장 연결 확인</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5 text-emerald-600" />
                    <span>자동 저장됨{lastSavedAt ? ` · ${formatClock(lastSavedAt)}` : ''}</span>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>마크다운 보고서 복사</span>
              </button>

              <button
                type="button"
                onClick={handleExportCSV}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV 내보내기</span>
              </button>

              <button
                type="button"
                onClick={() => setShowResetConfirm(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white text-slate-600 border border-slate-200 hover:bg-slate-100 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>기본값 복구</span>
              </button>
            </div>
          </div>

          {/* 4개 메인 탭 */}
          <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto">
            {[
              {
                id: 'tab1_blog',
                label: '블로그 자동화 성과 (발행량·시간·토큰)',
                badge: '핵심 요약',
                icon: BarChart2
              },
              {
                id: 'tab2_posts',
                label: '전체 발행 글 90건 & 주간 추이',
                badge: `${postsData.total}건`,
                icon: FileText
              },
              {
                id: 'tab3_video',
                label: '관리자교육 가이드 영상 일정',
                badge: `${videoStats.total}편`,
                icon: Video
              },
              {
                id: 'tab4_extra',
                label: '추가 업무 & 빠른 메모장',
                badge: null,
                icon: Layers
              }
            ].map((t) => {
              const IconComp = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <IconComp className="w-4 h-4" />
                  <span>{t.label}</span>
                  {t.badge && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                        active ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {t.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* 기본값 복구 확인 모달 */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">기본 데이터로 복구하시겠습니까?</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  4~12월 90건 실제 포스트와 토큰 효율 설정(편당 5.0M · 3,800원, 주간 한도 290M) 초기 상태로 재적용됩니다.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleResetAll}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
              >
                기본값 복구 실행
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 블로그 글 목록 복붙 추가 모달 */}
      {showPasteModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  네이버 블로그 글 목록 복붙 자동집계
                </h3>
                <p className="text-xs text-slate-500">
                  네이버 블로그 '전체보기 목록' 텍스트를 그대로 붙여넣으면 중복 없이 제목·조회수·작성일을 추출합니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                닫기
              </button>
            </div>
            <textarea
              rows={9}
              value={pasteRawText}
              onChange={(e) => setPasteRawText(e.target.value)}
              placeholder={`예시:\n출퇴근기록부, 법적 보존 의무와 효율적인 관리 방법 총정리\n166\n2026. 4. 6.`}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white p-3 text-xs font-mono outline-none focus:border-indigo-400"
            />
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500">
                인식된 글 수: <strong className="text-indigo-700">{parseNaverBlogText(pasteRawText).length}건</strong>
              </span>
              <button
                type="button"
                onClick={handlePastePostsImport}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
              >
                중복 제외 추가하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 하단 토스트 알림 */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-xl bg-slate-900 text-white text-xs sm:text-sm shadow-lg">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* 메인 컨텐츠 */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* ===================================================================== */}
        {/* [TAB 1] 블로그 자동화 성과 (발행량 · 작업 시간 · 토큰 효율)              */}
        {/* ===================================================================== */}
        {activeTab === 'tab1_blog' && (
          <div className="space-y-6">
            {/* 조회수 착시 주의 배너 (클릭 수정 가능) */}
            <div className="rounded-2xl border border-amber-300 bg-amber-50/80 p-4 shadow-2xs">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-1" />
                <div className="flex-1">
                  <div className="text-xs font-bold text-amber-900 mb-1">
                    성과 평가 기준 메모 (클릭하여 직접 편집 가능)
                  </div>
                  <textarea
                    rows={2}
                    value={state.warningBanner}
                    onChange={(e) => updateState({ warningBanner: e.target.value })}
                    className="w-full rounded-xl border border-amber-200 bg-white/90 focus:bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 leading-relaxed outline-none focus:border-amber-400 resize-y"
                  />
                </div>
              </div>
            </div>

            {/* 핵심 KPI 카드 4종 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* 1. 원래 월평균 발행량 */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-2">
                  <span>원래 월평균 발행량 (4~9월)</span>
                  <FileText className="w-4 h-4 text-slate-400" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold text-slate-900">
                    {metrics.baselineAvg.toFixed(1)}건 / 월
                  </span>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    6개월 {metrics.aprToSepPosts}건
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-2">
                  수동 운영 물리적 상한 <strong>월 10건</strong> · 9월 업무 병목 시 <strong>4건</strong>으로 급감
                </p>
              </div>

              {/* 2. AI 도입 후 월평균 환산 */}
              <div className="bg-white rounded-2xl border border-indigo-200 p-4 sm:p-5 shadow-2xs bg-gradient-to-br from-white to-indigo-50/40">
                <div className="flex items-center justify-between text-xs font-semibold text-indigo-900 mb-2">
                  <span>AI 도입 후 월평균 환산 (10/19~)</span>
                  <BarChart2 className="w-4 h-4 text-indigo-600" />
                </div>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="text-2xl font-extrabold text-indigo-600">
                    {metrics.aiMonthlyEquiv.toFixed(1)}건 / 월
                  </span>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-600 text-white">
                    {metrics.volumeMult.toFixed(2)}배 (+{metrics.volumeGrowthPct.toFixed(0)}%)
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-2">
                  11월 단일 월 <strong className="text-indigo-700">{metrics.novPosts}건</strong> 확정 · 12월 9일간{' '}
                  <strong className="text-emerald-700">{metrics.decPosts}건</strong> (계획 주 4회×5주 = {metrics.decPace}건 · 10편은 스톡)
                </p>
              </div>

              {/* 3. 건당 작업 시간 단축 시뮬레이터 */}
              <div className="bg-white rounded-2xl border border-amber-200 p-4 sm:p-5 shadow-2xs bg-gradient-to-br from-white to-amber-50/35">
                <div className="flex items-center justify-between text-xs font-semibold text-amber-900 mb-1.5">
                  <span>건당 작업 시간 단축</span>
                  <Clock className="w-4 h-4 text-amber-600" />
                </div>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="text-2xl font-extrabold text-slate-900">
                    {metrics.timeReductionPct.toFixed(0)}% 단축
                  </span>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-500 text-white">
                    총 {metrics.totalSavedHours}h 절감
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-xs">
                  <label className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                    <span className="text-[11px] text-slate-500">전(h)</span>
                    <input
                      type="number"
                      step="0.1"
                      value={state.timeSim?.beforeHoursPerPost ?? 4.0}
                      onChange={(e) =>
                        updateState((prev) => ({
                          ...prev,
                          timeSim: { ...prev.timeSim, beforeHoursPerPost: e.target.value }
                        }))
                      }
                      className="w-12 text-right font-bold text-slate-800 bg-transparent outline-none"
                    />
                  </label>
                  <label className="flex items-center justify-between bg-indigo-50/70 border border-indigo-200 rounded-lg px-2 py-1">
                    <span className="text-[11px] text-indigo-700">후(h)</span>
                    <input
                      type="number"
                      step="0.1"
                      value={state.timeSim?.afterHoursPerPost ?? 0.8}
                      onChange={(e) =>
                        updateState((prev) => ({
                          ...prev,
                          timeSim: { ...prev.timeSim, afterHoursPerPost: e.target.value }
                        }))
                      }
                      className="w-12 text-right font-bold text-indigo-700 bg-transparent outline-none"
                    />
                  </label>
                </div>
              </div>

              {/* 4. 주간 토큰 한도 점유율 */}
              <div className="bg-white rounded-2xl border border-emerald-200 p-4 sm:p-5 shadow-2xs bg-gradient-to-br from-white to-emerald-50/40">
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-900 mb-2">
                  <span>주 4회 발행 시 주간 토큰 비중</span>
                  <Zap className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="text-2xl font-extrabold text-emerald-700">약 8 ~ 10%</span>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    편당 {metrics.tokensPerPostM}M · {metrics.krwPerPost.toLocaleString()}원
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-2">
                  52일간 {metrics.totalAiPosts}편 누적 <strong>{metrics.cumulativeAiTokensM}M</strong> ({metrics.cumulativeAiKrw.toLocaleString()}원 가치 = 1주 한도 미만)
                </p>
              </div>
            </div>

            {/* 인터랙티브 토큰 효율 계산기 & 주간 한도 점유율 프로그레스 바 */}
            <div className="bg-white rounded-2xl border border-indigo-200/90 p-5 sm:p-6 shadow-2xs space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">
                    주간 AI 토큰 사용량 점유율 & 스톡 배치 효율 시뮬레이터
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    주 발행 빈도별 주간 한도 점유율 추정입니다. 실제 10편 묶음 작업에 든 양은 아래 <strong>「10편 묶음 실측 기록」</strong>을 기준으로 봅니다.
                  </p>
                </div>

                {/* 주간 발행 빈도 선택 버튼 */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: '주 3회', val: 3 },
                    { label: '주 4회 (현재 기준)', val: 4 },
                    { label: '주 5회', val: 5 },
                    { label: '10편 일괄 스톡', val: 10 }
                  ].map((opt) => {
                    const active = Number(metrics.weeklyFreq) === opt.val;
                    return (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() =>
                          updateState((prev) => ({
                            ...prev,
                            tokenConfig: { ...prev.tokenConfig, weeklyFreq: opt.val }
                          }))
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 스택형 가로 프로그레스 바 */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800">
                    선택 시나리오 ({metrics.weeklyFreq === 10 ? '원고 10편 한 번에 스톡' : `주 ${metrics.weeklyFreq}회 발행`}): 약{' '}
                    <span className="text-indigo-700">{metrics.weeklyExactM}M 토큰</span> (환산 약{' '}
                    {metrics.weeklyKrw.toLocaleString()}원)
                  </span>
                  <span className="font-bold text-emerald-700">
                    타 업무 활용 가능 잔여 한도: 약 {Math.round(metrics.remainingPct)}%
                  </span>
                </div>

                <div className="w-full h-8 rounded-xl bg-slate-200/80 border border-slate-300/80 overflow-hidden flex">
                  <div
                    style={{ width: `${Math.min(100, metrics.weeklyExactPct)}%` }}
                    className="h-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center whitespace-nowrap overflow-hidden transition-all duration-300"
                  >
                    {metrics.weeklyExactPct >= 5 ? `${metrics.weeklyExactPct.toFixed(1)}%` : ''}
                  </div>
                  <div
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(100 - metrics.weeklyExactPct, metrics.weeklyBufferedPct - metrics.weeklyExactPct)
                      )}%`
                    }}
                    className="h-full bg-emerald-400 border-r-2 border-emerald-600 transition-all duration-300"
                    title="재생성/SKIP 여유 버퍼"
                  />
                  <div className="flex-1 h-full flex items-center justify-end pr-3 text-[11px] font-semibold text-slate-600">
                    잔여 한도 약 {Math.round(metrics.remainingPct)}% 여유
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>
                    • 정밀 비중: <strong>{metrics.weeklyExactPct.toFixed(1)}%</strong> / 버퍼 포함 실체감:{' '}
                    <strong className="text-indigo-700">약 {metrics.weeklyBufferedPct.toFixed(1)}%</strong>
                  </span>
                  <span>
                    • 주간 전체 한도 기준: <strong>{metrics.weeklyLimitM}M</strong> (실측 280M~292M, 약{' '}
                    {state.tokenConfig?.weeklyLimitKrwMan ?? 18.5}만 원/주)
                  </span>
                </div>
              </div>

              {/* 실측 기준 3단 요약 & 단가 수정 입력칸 */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1.5">
                  <div className="font-bold text-slate-700">주간 전체 사용량 한도 (약 97% 기준)</div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">기준(M):</span>
                    <input
                      type="number"
                      value={state.tokenConfig?.weeklyLimitM ?? 290}
                      onChange={(e) =>
                        updateState((prev) => ({
                          ...prev,
                          tokenConfig: { ...prev.tokenConfig, weeklyLimitM: e.target.value }
                        }))
                      }
                      className="w-20 px-2 py-1 rounded border border-slate-200 font-bold text-slate-900 outline-none focus:border-indigo-400"
                    />
                    <span className="text-slate-400">(280M~292M)</span>
                  </div>
                  <div className="text-slate-500">환산 가치: 약 18~19만 원 (일주일 치 전체)</div>
                </div>

                <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/30 space-y-1.5">
                  <div className="font-bold text-indigo-900">블로그 원고 1편 완성 (단가 수정 가능)</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="0.1"
                      value={state.tokenConfig?.tokensPerPostM ?? 5.0}
                      onChange={(e) =>
                        updateState((prev) => ({
                          ...prev,
                          tokenConfig: { ...prev.tokenConfig, tokensPerPostM: e.target.value }
                        }))
                      }
                      className="w-16 px-2 py-1 rounded border border-indigo-200 bg-white font-bold text-indigo-700 outline-none"
                    />
                    <span className="font-semibold text-slate-700">M 토큰</span>
                    <input
                      type="number"
                      step="100"
                      value={state.tokenConfig?.krwPerPost ?? 3800}
                      onChange={(e) =>
                        updateState((prev) => ({
                          ...prev,
                          tokenConfig: { ...prev.tokenConfig, krwPerPost: e.target.value }
                        }))
                      }
                      className="w-20 px-2 py-1 rounded border border-indigo-200 bg-white font-bold text-indigo-700 outline-none"
                    />
                    <span className="font-semibold text-slate-700">원</span>
                  </div>
                  <div className="text-indigo-800">약 $2.89 · 주간 한도 대비 약 2%</div>
                </div>

                <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/35 space-y-1.5">
                  <div className="font-bold text-emerald-900">원고 10편 한 번에 스톡 (9완성+1 SKIP) · 사전 추정</div>
                  <div className="text-sm font-extrabold text-emerald-800">
                    약 46M ~ 50M · 3.8~4만 원 (약 $30)
                  </div>
                  <div className="text-emerald-800">
                    주간 한도의 <strong>약 17~20% (1/5)</strong> · 5시간 세션 한도 내 충분
                  </div>
                </div>
              </div>
            </div>

            {/* 10편 묶음 실측 기록 (내용은 저장 시트에서 불러옴) */}
            <div className="bg-white rounded-2xl border border-emerald-300 p-5 sm:p-6 shadow-2xs space-y-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">10편 묶음 실측 기록 (토큰 사용량)</h2>
                <p className="text-xs text-slate-500 mt-0.5">사용량 화면을 작업 앞뒤로 찍어 잰 실제 값입니다. 클릭해서 바로 고칠 수 있고 자동 저장됩니다.</p>
              </div>
              <textarea
                value={state.batch10Log || ''}
                onChange={(e) => updateState((prev) => ({ ...prev, batch10Log: e.target.value }))}
                rows={14}
                placeholder="예: 날짜 · 모델/노력 수준 · 주간 한도 % 변화 · 5시간 한도 % · 비고"
                className="w-full p-3 rounded-xl border border-emerald-200 bg-emerald-50/30 text-sm leading-relaxed outline-none focus:border-emerald-400 whitespace-pre-wrap"
              />
            </div>

            {/* 월별 발행량 추이 순수 SVG 차트 */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-2xs">
              <div className="mb-3">
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  4월~12월 월별 발행량 비교 차트 (수동 vs AI 자동화)
                </h2>
                <p className="text-xs text-slate-500">
                  막대 위에 마우스를 올리면 각 월의 수동/AI 발행 건수와 원래 평균(8.3건) 대비 배수를 확인할 수 있습니다.
                </p>
              </div>
              <MonthlyVolumeSvgChart rows={state.monthlyRows} baselineAvg={metrics.baselineAvg} />
            </div>

            {/* 4월~12월 월별 비교 편집 테이블 */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    4월~12월 월별 발행량 · 작업시간 · 토큰 비교표 (모든 셀 클릭 편집)
                  </h2>
                  <p className="text-xs text-slate-500">
                    수동/AI 발행 건수를 수정하면 투입 시간과 토큰(M), 환산 금액(원)이 실시간으로 재계산됩니다.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateState((prev) => ({
                        ...prev,
                        showMonthlyViewsCol: !prev.showMonthlyViewsCol
                      }))
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                      state.showMonthlyViewsCol
                        ? 'bg-amber-50 text-amber-900 border-amber-300'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    참고 월간조회수 열: {state.showMonthlyViewsCol ? '표시 중' : '숨김'}
                  </button>
                  <button
                    type="button"
                    onClick={handleAddMonthlyRow}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>행 추가</span>
                  </button>
                </div>
              </div>

              <div className="p-4 sm:p-6 pt-3 overflow-x-auto">
                <table className="w-full text-sm border-collapse min-w-[980px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 border-b border-slate-200 text-xs font-semibold">
                      <th className="py-2.5 px-3 text-left w-40 border-r border-slate-200">기간</th>
                      <th className="py-2.5 px-2 text-center w-24 border-r border-slate-200">단계</th>
                      <th className="py-2.5 px-2 text-center w-20 border-r border-slate-200">수동(건)</th>
                      <th className="py-2.5 px-2 text-center w-20 border-r border-slate-200 bg-indigo-50/50">
                        AI(건)
                      </th>
                      <th className="py-2.5 px-2 text-center w-24 border-r border-slate-200 bg-slate-200/50">
                        총 발행
                      </th>
                      <th className="py-2.5 px-2 text-center w-24 border-r border-slate-200">
                        투입시간(h)
                      </th>
                      <th className="py-2.5 px-2 text-center w-24 border-r border-slate-200 bg-emerald-50/50">
                        AI 토큰(M)
                      </th>
                      <th className="py-2.5 px-2 text-center w-28 border-r border-slate-200 bg-emerald-50/50">
                        환산 가치
                      </th>
                      {state.showMonthlyViewsCol && (
                        <th className="py-2.5 px-2 text-center w-28 border-r border-slate-200 bg-amber-50">
                          참고 조회수
                        </th>
                      )}
                      <th className="py-2.5 px-3 text-left">비고</th>
                      <th className="py-2.5 px-2 w-9"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {metrics.enrichedRows.map((r) => {
                      const hasAI = r.aPosts > 0;
                      return (
                        <tr
                          key={r.id}
                          className={`group ${
                            hasAI ? 'bg-indigo-50/20 hover:bg-indigo-50/40' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="p-1.5 border-r border-slate-200">
                            <input
                              type="text"
                              value={r.monthLabel}
                              onChange={(e) =>
                                handleMonthlyCellChange(r.id, 'monthLabel', e.target.value)
                              }
                              className="w-full px-2 py-1 text-xs font-bold text-slate-800 bg-transparent rounded focus:bg-white outline-none"
                            />
                          </td>
                          <td className="p-1.5 border-r border-slate-200">
                            <input
                              type="text"
                              value={r.phase}
                              onChange={(e) =>
                                handleMonthlyCellChange(r.id, 'phase', e.target.value)
                              }
                              className={`w-full px-1.5 py-1 text-center text-[11px] font-bold rounded outline-none ${
                                hasAI
                                  ? 'bg-indigo-100/80 text-indigo-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            />
                          </td>
                          <td className="p-1.5 border-r border-slate-200">
                            <input
                              type="number"
                              value={r.manualPosts}
                              onChange={(e) =>
                                handleMonthlyCellChange(r.id, 'manualPosts', e.target.value)
                              }
                              className="w-full px-1.5 py-1 text-center text-xs font-semibold text-slate-700 bg-transparent rounded focus:bg-white outline-none"
                            />
                          </td>
                          <td className="p-1.5 border-r border-slate-200 bg-indigo-50/30">
                            <input
                              type="number"
                              value={r.aiPosts}
                              onChange={(e) =>
                                handleMonthlyCellChange(r.id, 'aiPosts', e.target.value)
                              }
                              className="w-full px-1.5 py-1 text-center text-xs font-extrabold text-indigo-700 bg-transparent rounded focus:bg-white outline-none"
                            />
                          </td>
                          <td className="p-1.5 border-r border-slate-200 text-center font-extrabold text-xs text-slate-900">
                            {r.totalPosts}건
                          </td>
                          <td className="p-1.5 border-r border-slate-200 text-center text-xs font-semibold text-amber-800">
                            {r.estHours}h
                          </td>
                          <td className="p-1.5 border-r border-slate-200 text-center text-xs font-bold text-emerald-800">
                            {r.tokensM > 0 ? `${r.tokensM}M` : '-'}
                          </td>
                          <td className="p-1.5 border-r border-slate-200 text-center text-xs font-bold text-emerald-800">
                            {r.krwVal > 0 ? `${r.krwVal.toLocaleString()}원` : '-'}
                          </td>
                          {state.showMonthlyViewsCol && (
                            <td className="p-1.5 border-r border-slate-200 bg-amber-50/40">
                              <input
                                type="text"
                                value={r.monthlyViews}
                                onChange={(e) =>
                                  handleMonthlyCellChange(r.id, 'monthlyViews', e.target.value)
                                }
                                className="w-full px-1.5 py-1 text-center text-xs text-amber-900 bg-transparent rounded focus:bg-white outline-none"
                              />
                            </td>
                          )}
                          <td className="p-1.5">
                            <input
                              type="text"
                              value={r.note}
                              onChange={(e) =>
                                handleMonthlyCellChange(r.id, 'note', e.target.value)
                              }
                              className="w-full px-2 py-1 text-xs text-slate-700 bg-transparent rounded focus:bg-white outline-none"
                            />
                          </td>
                          <td className="p-1 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteMonthlyRow(r.id)}
                              className="p-1 text-slate-300 hover:text-rose-600 opacity-0 group-hover:opacity-100 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 블로그 자동화 보고서 요약 메모 */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
              <h3 className="text-sm font-bold text-slate-900 mb-1">
                블로그 AI 자동화 핵심 요약 메모 (보고서 자동 포함)
              </h3>
              <textarea
                rows={4}
                value={state.blogMemo}
                onChange={(e) => updateState({ blogMemo: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white p-3 text-xs sm:text-sm text-slate-800 leading-relaxed outline-none focus:border-indigo-400 resize-y"
              />
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* [TAB 2] 전체 발행 글 90건 목록 & 주간 추이 (8월 말~12월 초)               */}
        {/* ===================================================================== */}
        {activeTab === 'tab2_posts' && (
          <div className="space-y-6">
            {/* 주간 추이 서브 테이블 (15주 실측) */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    10/19 자동화 전환 전후 주간 조회수·발행량 추이 (08.24 ~ 12.06)
                  </h2>
                  <p className="text-xs text-slate-500">
                    10월 초 수동 공백기 최저 273회까지 하락했던 주간 조회수가 10/19 주 4회+ 자동화 가동 이후 1,227회로 4.5배 반등했습니다.
                  </p>
                </div>
              </div>
              <div className="p-4 overflow-x-auto">
                <table className="w-full text-xs sm:text-sm border-collapse min-w-[680px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 border-b border-slate-200 text-xs font-semibold">
                      <th className="py-2 px-3 text-left w-40 border-r border-slate-200">주간 기간</th>
                      <th className="py-2 px-2 text-center w-28 border-r border-slate-200">구분</th>
                      <th className="py-2 px-2 text-center w-24 border-r border-slate-200">주간 발행(건)</th>
                      <th className="py-2 px-2 text-center w-28 border-r border-slate-200">주간 조회수</th>
                      <th className="py-2 px-3 text-left">비고</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(state.weeklyTrends || []).map((w) => {
                      const isAI = w.phase === 'AI 자동화';
                      return (
                        <tr
                          key={w.id}
                          className={
                            w.period.startsWith('10.19')
                              ? 'bg-indigo-50/70 border-t-2 border-t-indigo-500'
                              : isAI
                              ? 'bg-indigo-50/20'
                              : 'hover:bg-slate-50'
                          }
                        >
                          <td className="p-1.5 border-r border-slate-200 font-semibold text-slate-800 px-3">
                            {w.period}
                          </td>
                          <td className="p-1.5 border-r border-slate-200 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                isAI ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {w.phase}
                            </span>
                          </td>
                          <td className="p-1.5 border-r border-slate-200">
                            <input
                              type="number"
                              value={w.posts}
                              onChange={(e) => handleWeeklyChange(w.id, 'posts', e.target.value)}
                              className="w-full text-center font-bold text-slate-800 bg-transparent outline-none"
                            />
                          </td>
                          <td className="p-1.5 border-r border-slate-200">
                            <input
                              type="number"
                              value={w.views}
                              onChange={(e) => handleWeeklyChange(w.id, 'views', e.target.value)}
                              className="w-full text-center font-bold text-indigo-700 bg-transparent outline-none"
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="text"
                              value={w.note}
                              onChange={(e) => handleWeeklyChange(w.id, 'note', e.target.value)}
                              className="w-full px-2 text-xs text-slate-600 bg-transparent outline-none"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 전체 발행 글 90건 목록 */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    전체 발행 글 목록 ({postsData.filtered.length} / 총 {postsData.total}건)
                  </h2>
                  <p className="text-xs text-slate-500">
                    AI 자동화(10/19~) <strong>{postsData.aiCount}건</strong> · 도입 전(수동, ~10/18){' '}
                    <strong>{postsData.manualCount}건</strong>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPasteModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>글 목록 복붙 자동집계</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddPost}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>1건 직접 추가</span>
                  </button>
                </div>
              </div>

              {/* 월별 & 구분 필터 바 */}
              <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMonthFilter('전체')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                        monthFilter === '전체'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      전체({postsData.total})
                    </button>
                    {postsData.orderedMonths.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMonthFilter(m)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                          monthFilter === m
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {m}({postsData.monthCounts[m]})
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={tagFilter}
                      onChange={(e) => setTagFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200"
                    >
                      <option value="전체">시기 전체</option>
                      <option value="AI 자동화">AI 자동화 (10/19~)</option>
                      <option value="도입 전(수동)">도입 전(수동)</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setSortOrder((prev) => (prev === 'dateDesc' ? 'viewsDesc' : 'dateDesc'))
                      }
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 cursor-pointer"
                    >
                      정렬: {sortOrder === 'viewsDesc' ? '조회수 높은 순' : '최신 작성일 순'}
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="포스트 제목 키워드 검색 (예: 연차, 교대, 병가, 주 52시간...)"
                  className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm outline-none focus:border-indigo-400"
                />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm border-collapse min-w-[740px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 border-b border-slate-200 text-xs font-semibold">
                      <th className="py-2.5 px-3 text-center w-28 border-r border-slate-200">작성일</th>
                      <th className="py-2.5 px-2 text-center w-28 border-r border-slate-200">시기 구분</th>
                      <th className="py-2.5 px-3 text-left border-r border-slate-200">글 제목</th>
                      <th className="py-2.5 px-3 text-right w-28 border-r border-slate-200">누적 조회수</th>
                      <th className="py-2.5 px-2 w-9"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {postsData.filtered.map((p) => {
                      const isAI = p.periodTag === 'AI 자동화';
                      const isCarryover = p.date === '2026-06-29' && toNum(p.views, 0) >= 4000;
                      return (
                        <tr
                          key={p.id}
                          className={`group ${
                            isCarryover ? 'bg-amber-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="p-1.5 border-r border-slate-200">
                            <input
                              type="text"
                              value={p.date}
                              onChange={(e) => handlePostChange(p.id, 'date', e.target.value)}
                              className="w-full text-center text-xs font-medium text-slate-600 bg-transparent outline-none"
                            />
                          </td>
                          <td className="p-1.5 border-r border-slate-200 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                isAI
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {p.periodTag}
                            </span>
                          </td>
                          <td className="p-1.5 border-r border-slate-200">
                            <div className="flex items-center gap-1.5">
                              {isCarryover && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200 text-amber-950 shrink-0">
                                  7~9월 이월 유입 주의
                                </span>
                              )}
                              <input
                                type="text"
                                value={p.title}
                                onChange={(e) => handlePostChange(p.id, 'title', e.target.value)}
                                className="w-full text-xs sm:text-sm font-medium text-slate-800 bg-transparent outline-none"
                              />
                            </div>
                          </td>
                          <td className="p-1.5 border-r border-slate-200">
                            <input
                              type="number"
                              value={p.views}
                              onChange={(e) =>
                                handlePostChange(p.id, 'views', toNum(e.target.value, 0))
                              }
                              className="w-full text-right text-xs font-bold text-slate-700 bg-transparent outline-none px-2"
                            />
                          </td>
                          <td className="p-1 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeletePost(p.id)}
                              className="p-1 text-slate-300 hover:text-rose-600 opacity-0 group-hover:opacity-100 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* [TAB 3] 관리자교육 가이드 영상 제작 일정                                 */}
        {/* ===================================================================== */}
        {activeTab === 'tab3_video' && (
          <div className="space-y-5">
            {/* 상단 요약 카드 4종 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                <div className="text-xs font-semibold text-slate-500">전체 등록 영상</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">{videoStats.total}편</div>
                <div className="text-xs text-slate-500 mt-1">
                  완료 {videoStats.done} · 편집/조율 {videoStats.inProgress} · 예정 {videoStats.planned}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-2xs">
                <div className="text-xs font-semibold text-emerald-800">업로드 완료 / 촬영 완료</div>
                <div className="text-2xl font-extrabold text-emerald-700 mt-1">
                  완료 {videoStats.done}편 / 대기 {videoStats.inProgress}편
                </div>
                <div className="text-xs text-slate-500 mt-1">촬영·업로드 예정: {videoStats.planned}편</div>
              </div>
              <div className="bg-white rounded-2xl border border-blue-200 p-4 shadow-2xs">
                <div className="text-xs font-semibold text-blue-800">편당 평균 편집 소요 시간</div>
                <div className="text-2xl font-extrabold text-blue-700 mt-1">
                  {videoStats.avgEdit !== null ? `${videoStats.avgEdit}시간` : '입력 대기'}
                </div>
                <div className="text-xs text-slate-500 mt-1">아래 표에 편집 시간(h) 입력 시 자동 산출</div>
              </div>
              <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-2xs">
                <div className="text-xs font-semibold text-amber-800">편당 평균 조율 소요 시간</div>
                <div className="text-2xl font-extrabold text-amber-700 mt-1">
                  {videoStats.avgCoord !== null ? `${videoStats.avgCoord}시간` : '입력 대기'}
                </div>
                <div className="text-xs text-slate-500 mt-1">검수·일정 조율 커뮤니케이션 소요 시간</div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {['전체', '업로드 완료', '촬영 완료(편집·조율 중)', '촬영·업로드 예정'].map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setVideoFilter(f)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                        videoFilter === f
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleAddVideo}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>영상 일정 추가</span>
                </button>
              </div>

              <div className="p-4 sm:p-6 pt-3 overflow-x-auto">
                <table className="w-full text-sm border-collapse min-w-[900px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 border-b border-slate-200 text-xs font-semibold">
                      <th className="py-2.5 px-3 text-left w-44 border-r border-slate-200">진행 상태</th>
                      <th className="py-2.5 px-3 text-left min-w-[220px] border-r border-slate-200">
                        편명 / 영상 주제
                      </th>
                      <th className="py-2.5 px-2 text-center w-28 border-r border-slate-200">촬영일</th>
                      <th className="py-2.5 px-2 text-center w-32 border-r border-slate-200">
                        업로드(예정)일
                      </th>
                      <th className="py-2.5 px-2 text-center w-28 border-r border-slate-200 bg-blue-50/40">
                        편집 시간(h)
                      </th>
                      <th className="py-2.5 px-2 text-center w-28 border-r border-slate-200 bg-amber-50/40">
                        조율 시간(h)
                      </th>
                      <th className="py-2.5 px-3 text-left">비고 / 병목 메모</th>
                      <th className="py-2.5 px-2 w-9"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {videoStats.filtered.map((v) => (
                      <tr key={v.id} className="group hover:bg-slate-50">
                        <td className="p-2 border-r border-slate-200">
                          <select
                            value={v.status}
                            onChange={(e) => handleVideoChange(v.id, 'status', e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg text-xs font-bold border border-slate-200 bg-white outline-none cursor-pointer"
                          >
                            {VIDEO_STATUS_LIST.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-1.5 border-r border-slate-200">
                          <input
                            type="text"
                            value={v.title}
                            placeholder={v.placeholder || '영상 제목 입력'}
                            onChange={(e) => handleVideoChange(v.id, 'title', e.target.value)}
                            className="w-full px-2 py-1.5 text-xs sm:text-sm font-medium text-slate-800 bg-transparent rounded focus:bg-white outline-none placeholder:text-slate-300"
                          />
                        </td>
                        <td className="p-1.5 border-r border-slate-200">
                          <input
                            type="text"
                            value={v.shootDate}
                            placeholder="예: 11/20"
                            onChange={(e) => handleVideoChange(v.id, 'shootDate', e.target.value)}
                            className="w-full px-2 py-1.5 text-center text-xs bg-transparent rounded focus:bg-white outline-none placeholder:text-slate-300"
                          />
                        </td>
                        <td className="p-1.5 border-r border-slate-200">
                          <input
                            type="text"
                            value={v.uploadDate}
                            placeholder="예: 12/22 예정"
                            onChange={(e) => handleVideoChange(v.id, 'uploadDate', e.target.value)}
                            className="w-full px-2 py-1.5 text-center text-xs bg-transparent rounded focus:bg-white outline-none placeholder:text-slate-300"
                          />
                        </td>
                        <td className="p-1.5 border-r border-slate-200 bg-blue-50/15">
                          <input
                            type="text"
                            value={v.editHours}
                            placeholder="예: 3.5"
                            onChange={(e) => handleVideoChange(v.id, 'editHours', e.target.value)}
                            className="w-full px-2 py-1.5 text-center text-xs font-bold text-blue-700 bg-transparent rounded focus:bg-white outline-none placeholder:text-slate-300"
                          />
                        </td>
                        <td className="p-1.5 border-r border-slate-200 bg-amber-50/15">
                          <input
                            type="text"
                            value={v.coordHours}
                            placeholder="예: 2.0"
                            onChange={(e) => handleVideoChange(v.id, 'coordHours', e.target.value)}
                            className="w-full px-2 py-1.5 text-center text-xs font-bold text-amber-700 bg-transparent rounded focus:bg-white outline-none placeholder:text-slate-300"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={v.note}
                            placeholder="피드백 대기, 자막 검수 등"
                            onChange={(e) => handleVideoChange(v.id, 'note', e.target.value)}
                            className="w-full px-2 py-1.5 text-xs text-slate-700 bg-transparent rounded focus:bg-white outline-none placeholder:text-slate-300"
                          />
                        </td>
                        <td className="p-1 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteVideo(v.id)}
                            className="p-1 text-slate-300 hover:text-rose-600 opacity-0 group-hover:opacity-100 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="mt-4">
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    관리자교육 가이드 영상 전체 일정·조율 병목 메모
                  </label>
                  <textarea
                    rows={3}
                    value={state.videoMemo}
                    onChange={(e) => updateState({ videoMemo: e.target.value })}
                    placeholder="현재까지 찍은 영상/올린 영상/앞으로 찍고 올릴 일정 및 조율 과정에서 걸리는 시간 메모..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white p-3 text-xs sm:text-sm outline-none focus:border-emerald-400 resize-y"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* [TAB 4] 추가 업무 AI 전후 비교 & 빠른 메모장                             */}
        {/* ===================================================================== */}
        {activeTab === 'tab4_extra' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* 빠른 메모장 */}
            <div className="lg:col-span-5 bg-amber-50/70 rounded-2xl border border-amber-200 p-5 shadow-2xs space-y-2.5">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-amber-700" />
                <h2 className="text-sm sm:text-base font-bold text-amber-950">
                  두서없이 적어두는 빠른 메모장 (즉시 자동 저장)
                </h2>
              </div>
              <p className="text-xs text-amber-800">
                기억나는 수치나 촬영 날짜, 업무 메모를 자유롭게 적어두시면 사라지지 않고 자동 보관됩니다.
              </p>
              <textarea
                rows={14}
                value={state.scratchpad}
                onChange={(e) => updateState({ scratchpad: e.target.value })}
                placeholder={`예시:\n- 관리자교육 1~3편 지난주 촬영 완료, 편집 각 3시간, 유관부서 확인에 이틀 소요\n- 12월 말까지 가이드 영상 2편 추가 업로드 목표\n- 뉴스레터/세미나 초안에도 AI 도입해서 시간 절반 단축...`}
                className="w-full rounded-xl border border-amber-200 bg-white p-3.5 text-sm text-slate-800 leading-relaxed outline-none focus:border-amber-400 resize-y"
              />
            </div>

            {/* 추가 업무 AI 도입 전/후 카드 */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    추가 업무 AI 도입 전 vs 도입 후 비교 카드
                  </h2>
                  <p className="text-xs text-slate-500">
                    블로그·영상 외에 정리해야 할 다른 업무 성과를 카드로 추가해 관리하세요.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddExtraTask}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>업무 카드 추가</span>
                </button>
              </div>

              <div className="p-5 space-y-4">
                {(state.extraTasks || []).map((task, index) => (
                  <div
                    key={task.id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3"
                  >
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-xs font-bold shrink-0">
                        업무 #{index + 1}
                      </span>
                      <input
                        type="text"
                        value={task.taskName}
                        onChange={(e) =>
                          handleExtraTaskChange(task.id, 'taskName', e.target.value)
                        }
                        placeholder="업무명 (예: 세미나 홍보 페이지 작성, 고객 FAQ 정리 등)"
                        className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-sm font-bold outline-none focus:border-indigo-400"
                      />
                      <button
                        type="button"
                        onClick={() => handleDeleteExtraTask(task.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={task.beforeState}
                        onChange={(e) =>
                          handleExtraTaskChange(task.id, 'beforeState', e.target.value)
                        }
                        placeholder="AI 도입 전 (예: 건당 3시간)"
                        className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs outline-none focus:border-indigo-400"
                      />
                      <input
                        type="text"
                        value={task.afterState}
                        onChange={(e) =>
                          handleExtraTaskChange(task.id, 'afterState', e.target.value)
                        }
                        placeholder="AI 도입 후 (예: 건당 30분)"
                        className="px-3 py-2 rounded-lg bg-white border border-indigo-200 text-xs outline-none focus:border-indigo-400"
                      />
                      <input
                        type="text"
                        value={task.tokenNote}
                        onChange={(e) =>
                          handleExtraTaskChange(task.id, 'tokenNote', e.target.value)
                        }
                        placeholder="소모 토큰량 / 비중"
                        className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs outline-none focus:border-indigo-400"
                      />
                    </div>

                    <input
                      type="text"
                      value={task.effectNote}
                      onChange={(e) =>
                        handleExtraTaskChange(task.id, 'effectNote', e.target.value)
                      }
                      placeholder="개선 효과 요약 (예: 초안 작성 병목 해소, 주간 발행량 2배 확대)"
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs outline-none focus:border-indigo-400"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default function App() {
  const [resetSeq, setResetSeq] = useState(0);

  return (
    <WorkspaceErrorBoundary onReset={() => setResetSeq((s) => s + 1)}>
      <WorkspaceContent externalResetSeq={resetSeq} />
    </WorkspaceErrorBoundary>
  );
}
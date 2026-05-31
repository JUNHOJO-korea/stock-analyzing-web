import { createContext, useContext, useState, useEffect, type ReactNode } from "react";

export type Lang = "en" | "ko";

type Dict = Record<string, string>;

const en: Dict = {
  "app.title": "AI EQUITY TERMINAL",
  "app.tagline": "Institutional-grade equity research, in seconds.",
  "search.placeholder": "Search by company name or ticker (e.g. Samsung, Apple, AAPL)...",
  "search.analyze": "Analyze",
  "search.searching": "Searching…",
  "search.noResults": "No matches. Press Enter to analyze as a ticker.",
  "picks.title": "AI Monthly Picks · Top 10",
  "picks.subtitle": "Quant screen ranking the universe by trend, momentum and forward valuation.",
  "picks.tab.all": "All",
  "picks.tab.kospi": "KOSPI",
  "picks.tab.kosdaq": "KOSDAQ",
  "picks.tab.us": "US",
  "picks.loading": "Scoring universe…",
  "picks.empty": "No picks available right now.",
  "picks.disclaimer": "Quantitative screen — not investment advice.",
  "picks.updated": "{n}m ago",
  "history.title": "Session History",
  "history.empty": "No recent tickers",
  "welcome.heading": "Welcome to AI Equity Terminal",
  "welcome.body": "Enter a ticker symbol above to pull real-time financial metrics, run a quantitative DCF valuation, and generate an institutional-grade research note.",
  "error.heading": "Error retrieving data for",
  "error.body": "The ticker may not exist or the data source rate limit was reached.",
  "loading.financials": "Fetching financials...",
  "loading.news": "Gathering news headlines...",
  "loading.analysis": "Generating AI analysis...",
  "loading.starting": "Starting...",

  "hero.price": "Current Price",
  "hero.fairValue": "Base-Case Fair Value",
  "hero.upside": "Upside / Downside",
  "hero.impliedGrowth": "Market-Implied FCF Growth",
  "hero.wacc": "WACC",
  "hero.risk": "Risk Score",

  "section.keyMetrics": "Key Metrics",
  "section.valuation": "Valuation Engine — DCF Scenarios",
  "section.assumptions": "Key Assumptions",
  "section.dataQuality": "Data Quality Checklist",
  "section.fundamentals": "Fundamentals",
  "section.peers": "Peers",
  "section.earnings": "Recent Earnings",
  "section.news": "Latest Headlines (30d)",
  "section.research": "Research Note",
  "section.verdict": "Recommendation",
  "section.priceChart": "Price History & 6-Month Forecast",
  "section.priceExplorer": "Price Chart",
  "priceChart.rangeLabel": "Time range",
  "chart.actualPrice": "Actual Price",
  "chart.bullForecast": "Bull (6mo)",
  "chart.baseForecast": "Base (6mo)",
  "chart.bearForecast": "Bear (6mo)",
  "chart.today": "Today",
  "chart.empty": "No price history available for this ticker.",
  "chart.legendNote": "Solid line = trailing 6-month actual closes. Dashed lines = projected 6-month price under each DCF scenario, derived from the implied annualized return toward each scenario's fair value.",

  "metric.peRatio": "P/E (TTM)",
  "metric.forwardPE": "Forward P/E",
  "metric.peg": "PEG",
  "metric.beta": "Beta",
  "metric.revGrowth": "Revenue Growth (YoY)",
  "metric.eps": "EPS",
  "metric.grossMargin": "Gross Margin",
  "metric.opMargin": "Operating Margin",
  "metric.netMargin": "Net Margin",
  "metric.fcf": "Free Cash Flow",
  "metric.de": "Debt / Equity",
  "metric.roe": "Return on Equity",
  "metric.divYield": "Dividend Yield",
  "metric.52wHigh": "52W High",
  "metric.52wLow": "52W Low",
  "metric.shortRatio": "Short Ratio",

  "scenario.bull": "Bull",
  "scenario.base": "Base",
  "scenario.bear": "Bear",
  "scenario.fairValue": "Fair Value",
  "scenario.upside": "Upside",
  "scenario.growth": "FCF Growth",
  "scenario.terminal": "Terminal Growth",
  "scenario.wacc": "WACC",
  "scenario.empty": "DCF cannot be computed (insufficient FCF or shares data). Falling back to multiples-only analysis.",

  "assumptions.field": "Assumption",
  "assumptions.value": "Value",
  "assumptions.source": "Source",
  "assumptions.fcfBase": "Base FCF",
  "assumptions.growthBase": "Base growth rate",
  "assumptions.forecastYears": "Forecast horizon",
  "assumptions.terminalGrowth": "Terminal growth",
  "assumptions.riskFree": "Risk-free rate",
  "assumptions.erp": "Equity risk premium",
  "assumptions.taxRate": "Tax rate",
  "assumptions.netDebt": "Net debt",

  "dataQuality.field": "Item",
  "dataQuality.status": "Status",
  "dataQuality.note": "Note",

  "source.actual": "Actual",
  "source.calculated": "Calculated",
  "source.estimated": "Estimated",
  "source.mock": "Mock",
  "source.user": "User assumption",

  "verdict.title": "AI Verdict",
  "verdict.priceTarget": "Price Target",

  "table.date": "Date",
  "table.estimate": "Est.",
  "table.actual": "Act.",
  "table.surprise": "Surprise",
  "table.ticker": "Ticker",
  "table.name": "Name",
  "table.pe": "P/E",

  "lang.toggle": "한국어",
  "common.copy": "Copy",
  "common.copied": "Copied",
  "common.synthesizing": "synthesizing",
  "common.dash": "—",

  "movers.title": "Today's Market",
  "movers.subtitle": "Live top movers — tap any name for instant AI research.",
  "movers.kospi": "KOSPI",
  "movers.kosdaq": "KOSDAQ",
  "movers.us": "US",
  "movers.topGainers": "Top Gainers",
  "movers.topLosers": "Top Losers",
  "movers.error": "Could not load market data.",

  "watchlist.title": "Watchlist",
  "watchlist.empty": "Tap the star on any stock to add it here.",
  "watchlist.remove": "Remove",
  "watchlist.add": "Add to watchlist",
  "watchlist.added": "In watchlist",

  "news.summary": "AI Summary",
  "news.summaryLoading": "Summarizing today's news...",

  "tooltip.pe": "Price-to-Earnings: how many dollars investors pay per dollar of annual profit. Lower can mean cheaper, but a low P/E for a struggling company is not value — it's a warning.",
  "tooltip.forwardPE": "Same as P/E, but using next year's expected profit. Useful when current earnings are unusually low or high.",
  "tooltip.peg": "P/E divided by growth rate. Below 1.0 is often considered undervalued — but only if the growth rate is realistic.",
  "tooltip.beta": "How much the stock moves relative to the market. β=1 moves with the market, β=1.5 moves 50% more.",
  "tooltip.fcf": "Free Cash Flow: cash left after the company pays for operations and capex. The truest measure of how much a business actually generates for its owners.",
  "tooltip.opMargin": "Operating profit divided by revenue. The clearest read on how efficiently the core business runs.",
  "tooltip.wacc": "Weighted Average Cost of Capital: the blended required return for the company's debt and equity holders. The discount rate we use to value future cash flows.",
  "tooltip.fairValue": "What the stock is worth today based on the present value of its expected future cash flows (Forward DCF).",
  "tooltip.upside": "How far the current price is from our base-case fair value. Positive means undervalued, negative means overvalued.",
  "tooltip.impliedGrowth": "The FCF growth rate the current price requires the company to deliver over the next decade. If this is implausibly high, the stock is expensive.",
  "tooltip.terminalGrowth": "The perpetual growth rate assumed after the explicit forecast period. Should be near long-run GDP growth (~2.5%).",
  "tooltip.risk": "A 0–100 composite of beta, leverage, FCF quality, and growth trajectory. Higher = more risk.",
};

const ko: Dict = {
  "app.title": "AI 주식 리서치 터미널",
  "app.tagline": "기관투자자 수준의 주식 리서치를 단 몇 초 만에.",
  "search.placeholder": "회사 이름 또는 종목 코드로 검색 (예: 삼성, 카카오, AAPL)...",
  "search.analyze": "분석",
  "search.searching": "검색 중…",
  "search.noResults": "검색 결과가 없습니다. Enter를 눌러 그대로 분석합니다.",
  "picks.title": "AI 이달의 픽 · Top 10",
  "picks.subtitle": "추세 · 모멘텀 · 선행 밸류에이션을 종합해 후보군을 정량 스크리닝합니다.",
  "picks.tab.all": "전체",
  "picks.tab.kospi": "코스피",
  "picks.tab.kosdaq": "코스닥",
  "picks.tab.us": "미국",
  "picks.loading": "후보군 점수 계산 중…",
  "picks.empty": "지금은 표시할 픽이 없습니다.",
  "picks.disclaimer": "정량 스크리닝 결과 — 투자 자문이 아닙니다.",
  "picks.updated": "{n}분 전 갱신",
  "history.title": "조회 내역",
  "history.empty": "최근 조회한 종목이 없습니다",
  "welcome.heading": "AI 주식 리서치 터미널에 오신 것을 환영합니다",
  "welcome.body": "위에 종목 코드를 입력하면 실시간 재무 데이터를 가져와 정량적 DCF 밸류에이션을 수행하고 기관투자자 수준의 리서치 보고서를 생성합니다.",
  "error.heading": "데이터 조회 실패:",
  "error.body": "존재하지 않는 종목이거나 데이터 소스의 호출 한도에 도달했습니다.",
  "loading.financials": "재무 데이터를 불러오는 중...",
  "loading.news": "뉴스 헤드라인을 수집하는 중...",
  "loading.analysis": "AI 분석 보고서를 생성하는 중...",
  "loading.starting": "시작하는 중...",

  "hero.price": "현재가",
  "hero.fairValue": "기준 시나리오 적정가치",
  "hero.upside": "상승 여력 / 하락 위험",
  "hero.impliedGrowth": "시장 내재 FCF 성장률",
  "hero.wacc": "가중평균자본비용 (WACC)",
  "hero.risk": "리스크 점수",

  "section.keyMetrics": "주요 지표",
  "section.valuation": "밸류에이션 엔진 — DCF 시나리오",
  "section.assumptions": "주요 가정",
  "section.dataQuality": "데이터 품질 체크리스트",
  "section.fundamentals": "펀더멘털",
  "section.peers": "동종 업계",
  "section.earnings": "최근 실적",
  "section.news": "최근 30일 헤드라인",
  "section.research": "리서치 보고서",
  "section.verdict": "투자 의견",
  "section.priceChart": "주가 추이 및 6개월 예측",
  "section.priceExplorer": "주가 차트",
  "priceChart.rangeLabel": "기간",
  "chart.actualPrice": "실제 주가",
  "chart.bullForecast": "낙관 (6개월)",
  "chart.baseForecast": "기준 (6개월)",
  "chart.bearForecast": "비관 (6개월)",
  "chart.today": "오늘",
  "chart.empty": "해당 종목의 주가 이력 데이터가 없습니다.",
  "chart.legendNote": "실선은 지난 6개월간의 실제 종가입니다. 점선은 각 DCF 시나리오의 적정가치까지 내재 연환산 수익률로 환산하여 산출한 향후 6개월 예상 주가입니다.",

  "metric.peRatio": "PER (후행)",
  "metric.forwardPE": "선행 PER",
  "metric.peg": "PEG",
  "metric.beta": "베타",
  "metric.revGrowth": "매출 성장률 (전년 동기 대비)",
  "metric.eps": "주당순이익",
  "metric.grossMargin": "매출총이익률",
  "metric.opMargin": "영업이익률",
  "metric.netMargin": "순이익률",
  "metric.fcf": "잉여현금흐름",
  "metric.de": "부채 / 자본",
  "metric.roe": "자기자본이익률",
  "metric.divYield": "배당수익률",
  "metric.52wHigh": "52주 최고가",
  "metric.52wLow": "52주 최저가",
  "metric.shortRatio": "공매도 비율",

  "scenario.bull": "낙관",
  "scenario.base": "기준",
  "scenario.bear": "비관",
  "scenario.fairValue": "적정가치",
  "scenario.upside": "상승여력",
  "scenario.growth": "FCF 성장률",
  "scenario.terminal": "영구성장률",
  "scenario.wacc": "WACC",
  "scenario.empty": "DCF를 산출할 수 없습니다 (FCF 또는 발행주식수 데이터 부족). 멀티플 기반 분석으로 대체합니다.",

  "assumptions.field": "항목",
  "assumptions.value": "값",
  "assumptions.source": "출처",
  "assumptions.fcfBase": "기준 FCF",
  "assumptions.growthBase": "기준 성장률",
  "assumptions.forecastYears": "예측 기간",
  "assumptions.terminalGrowth": "영구성장률",
  "assumptions.riskFree": "무위험수익률",
  "assumptions.erp": "주식위험프리미엄",
  "assumptions.taxRate": "세율",
  "assumptions.netDebt": "순부채",

  "dataQuality.field": "항목",
  "dataQuality.status": "상태",
  "dataQuality.note": "비고",

  "source.actual": "실측",
  "source.calculated": "산출",
  "source.estimated": "추정",
  "source.mock": "임의값",
  "source.user": "가정",

  "verdict.title": "AI 투자 의견",
  "verdict.priceTarget": "목표주가",

  "table.date": "일자",
  "table.estimate": "예상치",
  "table.actual": "실적치",
  "table.surprise": "서프라이즈",
  "table.ticker": "종목",
  "table.name": "회사명",
  "table.pe": "PER",

  "lang.toggle": "English",
  "common.copy": "복사",
  "common.copied": "복사됨",
  "common.synthesizing": "분석 중",
  "common.dash": "—",

  "movers.title": "오늘의 시장",
  "movers.subtitle": "실시간 등락률 TOP — 종목명을 누르면 즉시 AI 리서치가 시작됩니다.",
  "movers.kospi": "코스피",
  "movers.kosdaq": "코스닥",
  "movers.us": "미국",
  "movers.topGainers": "상승률 TOP",
  "movers.topLosers": "하락률 TOP",
  "movers.error": "시세 데이터를 불러올 수 없습니다.",

  "watchlist.title": "관심 종목",
  "watchlist.empty": "종목 화면의 별 아이콘을 눌러 관심 종목으로 추가하세요.",
  "watchlist.remove": "삭제",
  "watchlist.add": "관심 종목 추가",
  "watchlist.added": "관심 종목 등록됨",

  "news.summary": "AI 한 줄 요약",
  "news.summaryLoading": "오늘의 뉴스를 요약하는 중...",

  "tooltip.pe": "주가수익비율: 연간 순이익 1달러당 투자자가 지불하는 금액. 낮을수록 저평가일 수 있지만, 부진한 기업의 낮은 PER은 가치주가 아니라 경고 신호일 수 있습니다.",
  "tooltip.forwardPE": "PER과 동일하나 내년 예상 순이익을 사용합니다. 현재 이익이 비정상적으로 낮거나 높을 때 유용합니다.",
  "tooltip.peg": "PER을 성장률로 나눈 값. 1.0 미만이면 저평가로 간주되지만, 성장률 가정이 현실적인 경우에 한합니다.",
  "tooltip.beta": "시장 대비 주가 변동성. β=1이면 시장과 동일하게, β=1.5이면 시장보다 50% 더 크게 움직입니다.",
  "tooltip.fcf": "잉여현금흐름: 영업활동과 자본적 지출을 모두 충당하고 남은 현금. 기업이 실제로 주주를 위해 창출하는 가치의 가장 정확한 척도입니다.",
  "tooltip.opMargin": "영업이익을 매출로 나눈 비율. 핵심 사업의 효율성을 가장 명확하게 보여주는 지표입니다.",
  "tooltip.wacc": "가중평균자본비용: 부채와 자본 보유자가 요구하는 기대수익률의 가중평균. 미래 현금흐름을 할인할 때 사용하는 할인율입니다.",
  "tooltip.fairValue": "예상 미래 현금흐름의 현재가치 합계로 산정한 오늘의 주식 가치 (Forward DCF).",
  "tooltip.upside": "현재가가 기준 시나리오 적정가치 대비 얼마나 떨어져 있는지를 나타냅니다. 양수면 저평가, 음수면 고평가입니다.",
  "tooltip.impliedGrowth": "현재 주가가 정당화되려면 향후 10년간 기업이 달성해야 하는 FCF 성장률. 비현실적으로 높다면 주식이 비싸다는 의미입니다.",
  "tooltip.terminalGrowth": "예측 기간 이후 영구적으로 가정하는 성장률. 장기 GDP 성장률 (약 2.5%) 수준이 적절합니다.",
  "tooltip.risk": "베타, 부채 수준, FCF 품질, 성장 추이를 종합한 0-100 점수. 높을수록 위험이 큽니다.",
};

const dicts: Record<Lang, Dict> = { en, ko };

interface I18nContextValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const stored = typeof localStorage !== "undefined" ? localStorage.getItem("lang") : null;
    return stored === "ko" || stored === "en" ? stored : "en";
  });

  useEffect(() => {
    if (typeof localStorage !== "undefined") localStorage.setItem("lang", lang);
    if (typeof document !== "undefined") document.documentElement.lang = lang;
  }, [lang]);

  const setLang = (l: Lang) => setLangState(l);
  const t = (key: string): string => dicts[lang][key] ?? key;

  return <I18nContext.Provider value={{ lang, setLang, t }}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}

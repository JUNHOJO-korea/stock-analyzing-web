/**
 * DCF (Discounted Cash Flow) valuation engine.
 *
 * Implements:
 * - WACC (Weighted Average Cost of Capital) via CAPM
 * - Forward DCF (project FCF, discount, add terminal value via Gordon Growth)
 * - Reverse DCF (solve for the FCF growth rate implied by current price)
 * - Bull / Base / Bear scenarios
 *
 * All inputs/outputs are plain numbers in the stock's reporting currency.
 */

export interface WACCInputs {
  riskFreeRate: number;
  equityRiskPremium: number;
  beta: number;
  costOfDebtPretax: number;
  taxRate: number;
  marketCap: number;
  totalDebt: number;
}

export function computeWACC(inputs: WACCInputs): number {
  const { riskFreeRate, equityRiskPremium, beta, costOfDebtPretax, taxRate, marketCap, totalDebt } = inputs;
  const ke = riskFreeRate + beta * equityRiskPremium;
  const kdAfterTax = costOfDebtPretax * (1 - taxRate);
  const v = marketCap + totalDebt;
  if (v <= 0) return ke;
  const we = marketCap / v;
  const wd = totalDebt / v;
  return we * ke + wd * kdAfterTax;
}

export interface ForwardDCFInputs {
  baseFCF: number;
  growthRate: number;
  forecastYears: number;
  terminalGrowth: number;
  wacc: number;
  netDebt: number;
  sharesOutstanding: number;
  growthDecay?: number;
}

export interface ForwardDCFResult {
  fairValuePerShare: number;
  enterpriseValue: number;
  equityValue: number;
  pvOfForecast: number;
  pvOfTerminal: number;
  terminalValue: number;
  yearlyFCF: Array<{ year: number; fcf: number; pv: number }>;
}

export function forwardDCF(inputs: ForwardDCFInputs): ForwardDCFResult {
  const {
    baseFCF, growthRate, forecastYears, terminalGrowth, wacc,
    netDebt, sharesOutstanding, growthDecay = 0,
  } = inputs;

  if (wacc <= terminalGrowth) {
    throw new Error("WACC must exceed terminal growth rate");
  }
  if (sharesOutstanding <= 0) {
    throw new Error("Shares outstanding must be positive");
  }

  const yearlyFCF: Array<{ year: number; fcf: number; pv: number }> = [];
  let fcf = baseFCF;
  let g = growthRate;
  let pvForecast = 0;

  for (let year = 1; year <= forecastYears; year++) {
    fcf = fcf * (1 + g);
    const pv = fcf / Math.pow(1 + wacc, year);
    pvForecast += pv;
    yearlyFCF.push({ year, fcf, pv });
    g = Math.max(terminalGrowth, g - growthDecay);
  }

  const terminalFCF = fcf * (1 + terminalGrowth);
  const terminalValue = terminalFCF / (wacc - terminalGrowth);
  const pvTerminal = terminalValue / Math.pow(1 + wacc, forecastYears);

  const enterpriseValue = pvForecast + pvTerminal;
  const equityValue = enterpriseValue - netDebt;
  const fairValuePerShare = equityValue / sharesOutstanding;

  return {
    fairValuePerShare,
    enterpriseValue,
    equityValue,
    pvOfForecast: pvForecast,
    pvOfTerminal: pvTerminal,
    terminalValue,
    yearlyFCF,
  };
}

export interface ReverseDCFInputs {
  currentPrice: number;
  baseFCF: number;
  forecastYears: number;
  terminalGrowth: number;
  wacc: number;
  netDebt: number;
  sharesOutstanding: number;
}

/**
 * Solves for the FCF growth rate that the current market price implies.
 * Uses bisection over [-20%, +60%] with 60 iterations (~1e-18 precision).
 */
export function reverseDCF(inputs: ReverseDCFInputs): number {
  const { currentPrice, baseFCF, forecastYears, terminalGrowth, wacc, netDebt, sharesOutstanding } = inputs;

  const priceAt = (g: number): number => {
    try {
      return forwardDCF({
        baseFCF, growthRate: g, forecastYears, terminalGrowth, wacc, netDebt, sharesOutstanding,
      }).fairValuePerShare;
    } catch {
      return NaN;
    }
  };

  let lo = -0.2;
  let hi = 0.6;
  let pLo = priceAt(lo);
  let pHi = priceAt(hi);

  if (!isFinite(pLo) || !isFinite(pHi)) return NaN;
  if ((pLo - currentPrice) * (pHi - currentPrice) > 0) {
    return pHi < currentPrice ? hi : lo;
  }

  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const pMid = priceAt(mid);
    if ((pLo - currentPrice) * (pMid - currentPrice) <= 0) {
      hi = mid;
      pHi = pMid;
    } else {
      lo = mid;
      pLo = pMid;
    }
  }
  return (lo + hi) / 2;
}

export interface ScenarioInputs {
  baseFCF: number;
  baseGrowthRate: number;
  forecastYears: number;
  terminalGrowth: number;
  wacc: number;
  netDebt: number;
  sharesOutstanding: number;
  currentPrice: number;
}

export interface Scenario {
  name: "bull" | "base" | "bear";
  growthRate: number;
  terminalGrowth: number;
  wacc: number;
  fairValuePerShare: number;
  upsidePct: number;
}

export interface ScenarioBundle {
  scenarios: Scenario[];
  impliedGrowthRate: number;
  currentPrice: number;
  baseFairValue: number;
  baseUpsidePct: number;
}

export function buildScenarios(inputs: ScenarioInputs): ScenarioBundle {
  const { baseFCF, baseGrowthRate, forecastYears, terminalGrowth, wacc, netDebt, sharesOutstanding, currentPrice } = inputs;

  const scenarioConfig: Array<{ name: "bull" | "base" | "bear"; gShift: number; tgShift: number; waccShift: number }> = [
    { name: "bull", gShift: +0.04, tgShift: +0.005, waccShift: -0.005 },
    { name: "base", gShift: 0, tgShift: 0, waccShift: 0 },
    { name: "bear", gShift: -0.04, tgShift: -0.005, waccShift: +0.01 },
  ];

  const scenarios: Scenario[] = scenarioConfig.map((cfg) => {
    const g = baseGrowthRate + cfg.gShift;
    const tg = Math.max(0.005, terminalGrowth + cfg.tgShift);
    const w = Math.max(tg + 0.01, wacc + cfg.waccShift);
    let fair = NaN;
    try {
      fair = forwardDCF({
        baseFCF, growthRate: g, forecastYears, terminalGrowth: tg, wacc: w, netDebt, sharesOutstanding,
      }).fairValuePerShare;
    } catch {
      fair = NaN;
    }
    const upside = isFinite(fair) && currentPrice > 0 ? (fair - currentPrice) / currentPrice : NaN;
    return {
      name: cfg.name,
      growthRate: g,
      terminalGrowth: tg,
      wacc: w,
      fairValuePerShare: fair,
      upsidePct: upside,
    };
  });

  const impliedGrowthRate = reverseDCF({
    currentPrice, baseFCF, forecastYears, terminalGrowth, wacc, netDebt, sharesOutstanding,
  });

  const base = scenarios.find((s) => s.name === "base")!;

  return {
    scenarios,
    impliedGrowthRate,
    currentPrice,
    baseFairValue: base.fairValuePerShare,
    baseUpsidePct: base.upsidePct,
  };
}

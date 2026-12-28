/** Money, loan and the monthly/yearly accounts (GDD 6.2 and 6.3). */
import economy from '../data/economy.json' with { type: 'json' };

export const LEDGER_KEYS = ['income', 'power', 'contracts', 'running', 'maintenance', 'construction', 'purchases', 'interest', 'fines'] as const;
export type LedgerKey = (typeof LEDGER_KEYS)[number];
export type Ledger = Record<LedgerKey, number>;

export const LEDGER_LABELS: Record<LedgerKey, string> = {
  income: 'Deliveries',
  power: 'Electricity sold',
  contracts: 'Contract bonuses',
  running: 'Vehicle running costs',
  maintenance: 'Upkeep of what you built',
  construction: 'Construction',
  purchases: 'New vehicles',
  interest: 'Loan interest',
  fines: 'Contract fines',
};

const emptyLedger = (): Ledger => ({
  income: 0,
  power: 0,
  contracts: 0,
  running: 0,
  maintenance: 0,
  construction: 0,
  purchases: 0,
  interest: 0,
  fines: 0,
});

/** What brings money in; everything else costs. */
export const EARNINGS: readonly LedgerKey[] = ['income', 'power', 'contracts'];

/** Profit of a ledger: income minus everything else. */
export function ledgerTotal(l: Ledger): number {
  return LEDGER_KEYS.reduce((sum, k) => sum + (EARNINGS.includes(k) ? l[k] : -l[k]), 0);
}

/** Money and loan terms; they depend on the difficulty. */
export interface FinanceTerms {
  startMoney: number;
  maxLoan: number;
  interestRate: number;
}

/** What came in and went out in one year. */
export interface YearResult {
  year: number;
  earned: number;
  spent: number;
}

const resultOf = (year: number, l: Ledger): YearResult => {
  const earned = EARNINGS.reduce((sum, k) => sum + l[k], 0);
  return { year, earned, spent: earned - ledgerTotal(l) };
};

export class Finance {
  money: number;
  loan = 0;
  readonly maxLoan: number;
  readonly interestRate: number;
  readonly loanStep: number = economy.loanStep;
  /** Income minus all costs since the start of the game (the goal in GDD 7). */
  totalProfit = 0;
  thisMonth: Ledger = emptyLedger();
  lastMonth: Ledger = emptyLedger();
  thisYear: Ledger = emptyLedger();
  lastYear: Ledger = emptyLedger();
  /** The years that are over, oldest first. */
  readonly years: YearResult[] = [];

  constructor(terms: FinanceTerms = { startMoney: economy.startMoney, maxLoan: economy.maxLoan, interestRate: economy.interestRate }) {
    this.money = terms.startMoney;
    this.maxLoan = terms.maxLoan;
    this.interestRate = terms.interestRate;
  }

  canAfford(cost: number): boolean {
    return cost <= this.money;
  }

  /** Records a cost (a negative amount records a refund). */
  spend(key: Exclude<LedgerKey, 'income' | 'power' | 'contracts'>, amount: number): void {
    this.money -= amount;
    this.totalProfit -= amount;
    this.thisMonth[key] += amount;
    this.thisYear[key] += amount;
  }

  earn(amount: number, key: 'income' | 'power' | 'contracts' = 'income'): void {
    this.money += amount;
    this.totalProfit += amount;
    this.thisMonth[key] += amount;
    this.thisYear[key] += amount;
  }

  borrow(): boolean {
    if (this.loan + this.loanStep > this.maxLoan) return false;
    this.loan += this.loanStep;
    this.money += this.loanStep;
    return true;
  }

  repay(): boolean {
    if (this.loan < this.loanStep || this.money < this.loanStep) return false;
    this.loan -= this.loanStep;
    this.money -= this.loanStep;
    return true;
  }

  /** Monthly interest on the loan. */
  chargeInterest(): void {
    if (this.loan > 0) this.spend('interest', Math.round((this.loan * this.interestRate) / 12));
  }

  /** All years with the running one last. */
  results(year: number): YearResult[] {
    return [...this.years, resultOf(year, this.thisYear)];
  }

  /** Starts a new month (and a new year when `newYear`; `year` is the one that is over). */
  rollMonth(newYear: boolean, year = 0): void {
    this.lastMonth = this.thisMonth;
    this.thisMonth = emptyLedger();
    if (newYear) {
      this.years.push(resultOf(year, this.thisYear));
      this.lastYear = this.thisYear;
      this.thisYear = emptyLedger();
    }
  }
}

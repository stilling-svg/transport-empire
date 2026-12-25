/** Money, loan and the monthly/yearly accounts (GDD 6.2 and 6.3). */
import economy from '../data/economy.json' with { type: 'json' };

export const LEDGER_KEYS = ['income', 'power', 'running', 'maintenance', 'construction', 'purchases', 'interest'] as const;
export type LedgerKey = (typeof LEDGER_KEYS)[number];
export type Ledger = Record<LedgerKey, number>;

export const LEDGER_LABELS: Record<LedgerKey, string> = {
  income: 'Deliveries',
  power: 'Electricity sold',
  running: 'Vehicle running costs',
  maintenance: 'Upkeep of what you built',
  construction: 'Construction',
  purchases: 'New vehicles',
  interest: 'Loan interest',
};

const emptyLedger = (): Ledger => ({
  income: 0,
  power: 0,
  running: 0,
  maintenance: 0,
  construction: 0,
  purchases: 0,
  interest: 0,
});

/** What brings money in; everything else costs. */
export const EARNINGS: readonly LedgerKey[] = ['income', 'power'];

/** Profit of a ledger: income minus everything else. */
export function ledgerTotal(l: Ledger): number {
  return l.income + l.power - l.running - l.maintenance - l.construction - l.purchases - l.interest;
}

/** Money and loan terms; they depend on the difficulty. */
export interface FinanceTerms {
  startMoney: number;
  maxLoan: number;
  interestRate: number;
}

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

  constructor(terms: FinanceTerms = { startMoney: economy.startMoney, maxLoan: economy.maxLoan, interestRate: economy.interestRate }) {
    this.money = terms.startMoney;
    this.maxLoan = terms.maxLoan;
    this.interestRate = terms.interestRate;
  }

  canAfford(cost: number): boolean {
    return cost <= this.money;
  }

  /** Records a cost (a negative amount records a refund). */
  spend(key: Exclude<LedgerKey, 'income' | 'power'>, amount: number): void {
    this.money -= amount;
    this.totalProfit -= amount;
    this.thisMonth[key] += amount;
    this.thisYear[key] += amount;
  }

  earn(amount: number, key: 'income' | 'power' = 'income'): void {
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

  /** Starts a new month (and a new year when `newYear`). */
  rollMonth(newYear: boolean): void {
    this.lastMonth = this.thisMonth;
    this.thisMonth = emptyLedger();
    if (newYear) {
      this.lastYear = this.thisYear;
      this.thisYear = emptyLedger();
    }
  }
}

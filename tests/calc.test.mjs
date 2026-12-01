// Position sizing for the three calculator modes: CFD lots, futures contracts
// and perpetual-swap size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, calculateFutures, calculatePerps, FUTURES_CONTRACTS } from '../js/calc.js';

const account = { balance: 10000, dailyPct: 5, maxlossPct: 10, targetPct: 8, riskPct: 1, rr: 2, tradesPerDay: 1 };
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-6, `${message}: ${actual} != ${expected}`);

test('CFD: lot size, take profit and the daily lot ceiling are unchanged', () => {
  const r = calculate({ balance: 2000, dailyPct: 5, maxlossPct: 10, targetPct: 8, riskPct: 1, slPips: 20, rr: 2, tradesPerDay: 1 });
  near(r.riskDollar, 20, 'risk');
  near(r.lotSize, 0.1, 'lot size');
  assert.equal(r.tpPips, 40);
  near(r.profit, 40, 'profit');
  near(r.maxLot, 0.5, 'max lot');
  near(r.dailyLimit, 100, 'daily limit');
  near(r.maxLoss, 200, 'max loss');
  near(r.target, 160, 'target');
});

test('futures: whole contracts, rounded down, with the real risk after rounding', () => {
  const r = calculateFutures({ ...account, futContract: 'MGC', futStopTicks: 30 });
  near(r.riskDollar, 100, 'risk budget');
  near(r.riskPerContract, 30, 'risk per contract');
  assert.equal(r.contracts, 3);
  near(r.actualRisk, 90, 'actual risk');
  assert.equal(r.tpTicks, 60);
  near(r.profit, 180, 'profit');
  near(r.stopPoints, 3, 'stop in points');
  near(r.tpPoints, 6, 'target in points');
  assert.equal(r.maxContracts, 16);
});

test('futures: a risk budget below one contract sizes to zero', () => {
  const r = calculateFutures({ ...account, futContract: 'ES', futStopTicks: 40 });
  near(r.riskPerContract, 500, 'risk per contract');
  assert.equal(r.contracts, 0);
  assert.equal(r.actualRisk, 0);
  assert.equal(r.profit, 0);
});

test('futures: an exact multiple is not lost to floating-point rounding', () => {
  const r = calculateFutures({ ...account, balance: 30, riskPct: 1, futContract: 'custom', futTickSize: 1, futTickValue: 0.1, futStopTicks: 1 });
  assert.equal(r.contracts, 3);
});

test('futures: a custom contract uses its own tick size and value', () => {
  const r = calculateFutures({ ...account, futContract: 'custom', futTickSize: 0.5, futTickValue: 2.5, futStopTicks: 8 });
  near(r.riskPerContract, 20, 'risk per contract');
  assert.equal(r.contracts, 5);
  near(r.stopPoints, 4, 'stop in points');
});

test('futures: more trades per day lower the daily contract ceiling', () => {
  const r = calculateFutures({ ...account, tradesPerDay: 3, futContract: 'MGC', futStopTicks: 30 });
  assert.equal(r.maxContracts, 5);
});

test('futures: the presets carry the exchange tick values', () => {
  assert.deepEqual([FUTURES_CONTRACTS.GC.tickSize, FUTURES_CONTRACTS.GC.tickValue], [0.1, 10]);
  assert.deepEqual([FUTURES_CONTRACTS.MGC.tickSize, FUTURES_CONTRACTS.MGC.tickValue], [0.1, 1]);
  assert.deepEqual([FUTURES_CONTRACTS.ES.tickSize, FUTURES_CONTRACTS.ES.tickValue], [0.25, 12.5]);
  assert.deepEqual([FUTURES_CONTRACTS.MES.tickSize, FUTURES_CONTRACTS.MES.tickValue], [0.25, 1.25]);
  assert.deepEqual([FUTURES_CONTRACTS.NQ.tickSize, FUTURES_CONTRACTS.NQ.tickValue], [0.25, 5]);
  assert.deepEqual([FUTURES_CONTRACTS.MNQ.tickSize, FUTURES_CONTRACTS.MNQ.tickValue], [0.25, 0.5]);
  assert.deepEqual([FUTURES_CONTRACTS.CL.tickSize, FUTURES_CONTRACTS.CL.tickValue], [0.01, 10]);
  assert.deepEqual([FUTURES_CONTRACTS.MCL.tickSize, FUTURES_CONTRACTS.MCL.tickValue], [0.01, 1]);
});

test('perps: a long is sized from the distance between entry and stop', () => {
  const r = calculatePerps({ ...account, perpEntry: 100, perpStop: 95, perpLeverage: 10, perpFeePct: 0 });
  assert.equal(r.valid, true);
  assert.equal(r.side, 'long');
  near(r.size, 20, 'size');
  near(r.notional, 2000, 'notional');
  near(r.margin, 200, 'margin');
  near(r.stopPct, 5, 'stop distance');
  near(r.tpPrice, 110, 'take profit');
  near(r.profit, 200, 'profit');
  near(r.fees, 0, 'fees');
  near(r.liqPrice, 90.5, 'liquidation');
  assert.equal(r.stopBeyondLiq, false);
  assert.equal(r.marginExceedsBalance, false);
  near(r.maxSize, 100, 'daily size ceiling');
});

test('perps: a stop above the entry is a short', () => {
  const r = calculatePerps({ ...account, perpEntry: 100, perpStop: 105, perpLeverage: 10, perpFeePct: 0 });
  assert.equal(r.side, 'short');
  near(r.size, 20, 'size');
  near(r.tpPrice, 90, 'take profit');
  near(r.liqPrice, 109.5, 'liquidation');
  assert.equal(r.stopBeyondLiq, false);
});

test('perps: fees are part of the risk, so the loss at the stop equals the budget', () => {
  const r = calculatePerps({ ...account, perpEntry: 100, perpStop: 95, perpLeverage: 10, perpFeePct: 0.05 });
  near(r.size, 100 / (5 + 195 * 0.0005), 'size');
  near(r.size * 5 + r.fees, 100, 'price loss plus fees');
  assert.ok(r.profit < 2 * 100, 'fees come off the profit too');
});

test('perps: too much leverage puts the stop beyond liquidation', () => {
  const r = calculatePerps({ ...account, perpEntry: 100, perpStop: 95, perpLeverage: 50, perpFeePct: 0 });
  near(r.liqPrice, 98.5, 'liquidation');
  assert.equal(r.stopBeyondLiq, true);
});

test('perps: margin above the balance is flagged', () => {
  const r = calculatePerps({ ...account, riskPct: 3, perpEntry: 100, perpStop: 99.9, perpLeverage: 1, perpFeePct: 0 });
  near(r.margin, 300000, 'margin');
  assert.equal(r.marginExceedsBalance, true);
});

test('perps: missing or equal prices give no position', () => {
  for (const prices of [{ perpEntry: 100, perpStop: 100 }, { perpEntry: 0, perpStop: 95 }, { perpEntry: 100, perpStop: NaN }]) {
    const r = calculatePerps({ ...account, ...prices, perpLeverage: 10, perpFeePct: 0 });
    assert.equal(r.valid, false);
    assert.equal(r.size, 0);
    assert.equal(r.notional, 0);
    assert.equal(r.profit, 0);
  }
});

test('perps: a short whose target would fall to zero or below has no take-profit price', () => {
  const r = calculatePerps({ ...account, rr: 5, perpEntry: 100, perpStop: 130, perpLeverage: 2, perpFeePct: 0 });
  assert.equal(r.side, 'short');
  assert.equal(r.tpPrice, null);
  assert.equal(r.profit, 0);
});

// Position sizing for the three calculator modes: CFD lots, futures contracts
// and perpetual-swap size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, calculateFutures, calculatePerps, challengeRisk, FUTURES_CONTRACTS } from '../js/calc.js';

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

// Perps: one unit gains or loses $1 per point, so the stop in points and the
// risk fix the units, and the entry price turns them into the USD order size.
const perp = (extra) => calculatePerps({ ...account, perpSide: 'long', perpLeverage: 10, perpFeePct: 0, ...extra });

test('perps: order size in USD = risk × entry ÷ stop points', () => {
  const r = perp({ perpEntry: 25000, perpStopPts: 50 });
  assert.equal(r.valid, true);
  assert.equal(r.side, 'long');
  near(r.units, 2, 'units');
  near(r.orderSize, 100 * 25000 / 50, 'order size');
  near(r.margin, 5000, 'margin at 10x');
  near(r.stopPrice, 24950, 'stop price');
  near(r.stopPct, 0.2, 'stop distance');
  near(r.tpPoints, 100, 'target in points');
  near(r.tpPrice, 25100, 'take profit');
  near(r.profit, 200, 'profit');
  near(r.fees, 0, 'fees');
  near(r.liqPrice, 25000 * (1 - 0.1 + 0.005), 'liquidation');
  assert.equal(r.stopBeyondLiq, false);
  assert.equal(r.marginExceedsBalance, false);
  near(r.maxUnits, 10, 'daily unit ceiling');
  near(r.maxOrderSize, 250000, 'daily order ceiling');
});

test('perps: a short puts the stop above the entry and the target below', () => {
  const r = perp({ perpSide: 'short', perpEntry: 4000, perpStopPts: 10 });
  assert.equal(r.side, 'short');
  near(r.units, 10, 'units');
  near(r.orderSize, 40000, 'order size');
  near(r.stopPrice, 4010, 'stop price');
  near(r.tpPrice, 3980, 'take profit');
  near(r.liqPrice, 4000 * (1 + 0.1 - 0.005), 'liquidation');
  assert.equal(r.stopBeyondLiq, false);
});

test('perps: anything but short is a long', () => {
  assert.equal(perp({ perpSide: undefined, perpEntry: 6800, perpStopPts: 10 }).side, 'long');
});

test('perps: fees are part of the risk, so the loss at the stop equals the budget', () => {
  const r = perp({ perpEntry: 4000, perpStopPts: 10, perpFeePct: 0.05 });
  near(r.units, 100 / (10 + (4000 + 3990) * 0.0005), 'units');
  near(r.units * 10 + r.fees, 100, 'price loss plus fees');
  near(r.orderSize, r.units * 4000, 'order size follows the units');
  assert.ok(r.profit < 200, 'fees come off the profit too');
});

test('perps: too much leverage puts the stop beyond liquidation', () => {
  const r = perp({ perpEntry: 25000, perpStopPts: 200, perpLeverage: 100 });
  near(r.liqPrice, 24875, 'liquidation');
  assert.equal(r.stopBeyondLiq, true);
});

test('perps: margin above the balance is flagged', () => {
  const r = perp({ riskPct: 3, perpEntry: 6800, perpStopPts: 1, perpLeverage: 1 });
  near(r.orderSize, 2040000, 'order size');
  assert.equal(r.marginExceedsBalance, true);
});

test('perps: a missing price, a missing stop or a stop at or below zero gives no position', () => {
  for (const extra of [{ perpEntry: 0, perpStopPts: 10 }, { perpEntry: 4000, perpStopPts: 0 }, { perpEntry: 4000, perpStopPts: NaN }, { perpEntry: 10, perpStopPts: 10 }]) {
    const r = perp(extra);
    assert.equal(r.valid, false, JSON.stringify(extra));
    assert.equal(r.units, 0);
    assert.equal(r.orderSize, 0);
    assert.equal(r.profit, 0);
  }
});

test('perps: a short whose target would fall to zero or below has no take-profit price', () => {
  const r = perp({ perpSide: 'short', rr: 5, perpEntry: 100, perpStopPts: 30 });
  assert.equal(r.tpPrice, null);
  assert.equal(r.profit, 0);
});

const vest = (extra) => challengeRisk({ balance: 1000, startBalance: 1000, maxlossPct: 6, targetPct: 10, rr: 2, lossesToFail: 6, ...extra });

test('challenge: a fresh $1,000 account risks a sixth of the $60 room', () => {
  const r = vest();
  near(r.floor, 940, 'floor');
  near(r.room, 60, 'room');
  near(r.targetBalance, 1100, 'target balance');
  near(r.toGo, 100, 'to go');
  assert.equal(r.losses, 6);
  near(r.risk, 10, 'risk');
  near(r.riskPct, 1, 'risk pct');
  assert.equal(r.capped, false);
  assert.equal(r.status, 'ok');
});

test('challenge: a loss shrinks the risk, rounded down to the cent', () => {
  const r = vest({ balance: 990 });
  near(r.room, 50, 'room');
  near(r.risk, 8.33, 'risk');
  near(r.riskPct, 8.33 / 990 * 100, 'risk pct');
});

test('challenge: profit grows the room because the fail line is static', () => {
  const r = vest({ balance: 1050 });
  near(r.floor, 940, 'floor');
  near(r.room, 110, 'room');
  near(r.risk, 18.33, 'risk');
  assert.equal(r.capped, false);
});

test('challenge: near the target the risk is what one win at the chosen R:R needs', () => {
  const a = vest({ balance: 1070 });
  near(a.risk, 15, 'risk at 2R');
  assert.equal(a.capped, true);
  near(vest({ balance: 1070, rr: 3 }).risk, 10, 'risk at 3R');
});

test('challenge: at or below the fail line there is no risk', () => {
  const at = vest({ balance: 940 });
  assert.equal(at.status, 'breached');
  assert.equal(at.risk, 0);
  assert.equal(at.riskPct, 0);
  const below = vest({ balance: 930 });
  assert.equal(below.status, 'breached');
  assert.equal(below.risk, 0);
  assert.equal(below.riskPct, 0);
  assert.equal(below.room, 0);
});

test('challenge: at or above the target there is no risk', () => {
  for (const balance of [1100, 1120]) {
    const r = vest({ balance });
    assert.equal(r.status, 'reached', String(balance));
    assert.equal(r.risk, 0);
    assert.equal(r.toGo, 0);
  }
});

test('challenge: losses to fail is a whole number of at least 1, else 6', () => {
  const cases = [[4, 4], [4.7, 4], [0, 6], [-2, 6], ['', 6], [NaN, 6], [undefined, 6]];
  for (const [input, expected] of cases) {
    assert.equal(vest({ lossesToFail: input }).losses, expected, String(input));
  }
  near(vest({ lossesToFail: 4 }).risk, 15, 'risk at 4 losses');
});

test('challenge: missing start balance uses the balance', () => {
  near(vest({ startBalance: undefined }).floor, 940, 'undefined start');
  near(vest({ startBalance: 0 }).floor, 940, 'zero start');
});

test('challenge: the risk never crosses the fail line or overshoots the target', () => {
  for (let balance = 941; balance <= 1099; balance++) {
    for (let rr = 2; rr <= 5; rr++) {
      for (let losses = 1; losses <= 8; losses++) {
        const r = vest({ balance, rr, lossesToFail: losses });
        const where = `balance ${balance}, rr ${rr}, losses ${losses}`;
        assert.ok(r.risk >= 0, `${where}: negative risk`);
        assert.ok(r.risk <= r.room + 1e-9, `${where}: risk ${r.risk} crosses the fail line`);
        assert.ok(r.risk * losses <= r.room + 1e-9, `${where}: ${losses} losses of ${r.risk} cross the fail line`);
        assert.ok(r.risk <= r.toGo / rr + 1e-9, `${where}: risk ${r.risk} overshoots the target`);
      }
    }
  }
});

test('challenge: the risk is floored, not rounded', () => {
  near(vest({ balance: 980 }).risk, 6.66, 'risk');
});

test('challenge: the exact boundaries are decided on cents, not float noise', () => {
  assert.equal(challengeRisk({ balance: 110, startBalance: 100, maxlossPct: 6, targetPct: 10, rr: 2, lossesToFail: 6 }).status, 'reached');
  assert.equal(challengeRisk({ balance: 95.95, startBalance: 101, maxlossPct: 5, targetPct: 10, rr: 2, lossesToFail: 6 }).status, 'breached');
});

test('CFD: the lot rounded down to 0.01 and what it really risks', () => {
  const base = { dailyPct: 5, maxlossPct: 10, targetPct: 8, rr: 2, tradesPerDay: 1 };
  const r = calculate({ ...base, balance: 960, riskPct: 20 / 960 * 100, slPips: 30 });
  near(r.lotFloor, 0.06, 'lot floor');
  near(r.lotFloorRisk, 18, 'lot floor risk');
  const fixed = calculate({ ...base, balance: 2000, riskPct: 1, slPips: 20 });
  near(fixed.lotSize, 0.1, 'lot size');
  near(fixed.lotFloor, 0.1, 'lot floor');
  assert.equal(calculate({ ...base, balance: 960, riskPct: 0.1, slPips: 30 }).lotFloor, 0);
});

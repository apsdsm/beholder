import { test } from "node:test";
import assert from "node:assert/strict";
import { TimeAxis, GAP_THRESHOLD_MS } from "../src/client/views/swimlane/axis.ts";

const T0 = 1_700_000_000_000;

function axisWithGap(): TimeAxis {
  const axis = new TimeAxis();
  axis.width = 1000;
  // 100s gap from T0+10s to T0+110s (well over threshold)
  axis.setGaps([{ start: T0 + 10_000, end: T0 + 110_000 }]);
  return axis;
}

test("toVirtual is identity before the first gap", () => {
  const axis = axisWithGap();
  assert.equal(axis.toVirtual(T0), T0);
  assert.equal(axis.toVirtual(T0 + 10_000), T0 + 10_000);
});

test("a 100s gap compresses to 4s of virtual time", () => {
  const axis = axisWithGap();
  const before = axis.toVirtual(T0 + 10_000);
  const after = axis.toVirtual(T0 + 110_000);
  assert.equal(after - before, 4_000);
});

test("time after the gap is shifted by the compressed amount", () => {
  const axis = axisWithGap();
  // 96s removed (100s → 4s)
  assert.equal(axis.toVirtual(T0 + 120_000), T0 + 120_000 - 96_000);
});

test("fromVirtual is the inverse of toVirtual", () => {
  const axis = axisWithGap();
  for (const t of [T0, T0 + 5_000, T0 + 10_000, T0 + 60_000, T0 + 110_000, T0 + 500_000]) {
    assert.ok(Math.abs(axis.fromVirtual(axis.toVirtual(t)) - t) < 1, `roundtrip failed for ${t}`);
  }
});

test("compress=false disables the mapping", () => {
  const axis = axisWithGap();
  axis.compress = false;
  assert.equal(axis.toVirtual(T0 + 120_000), T0 + 120_000);
  assert.equal(axis.fromVirtual(T0 + 120_000), T0 + 120_000);
});

test("multiple gaps accumulate offsets", () => {
  const axis = new TimeAxis();
  axis.setGaps([
    { start: T0 + 10_000, end: T0 + 110_000 }, // -96s
    { start: T0 + 200_000, end: T0 + 260_000 }, // -56s
  ]);
  assert.equal(axis.toVirtual(T0 + 300_000), T0 + 300_000 - 96_000 - 56_000);
  assert.ok(Math.abs(axis.fromVirtual(axis.toVirtual(T0 + 300_000)) - (T0 + 300_000)) < 1);
});

test("x() and timeAt() are consistent through gaps", () => {
  const axis = axisWithGap();
  axis.follow = false;
  const now = T0 + 200_000;
  const t = T0 + 150_000;
  const x = axis.x(t, now);
  assert.ok(Math.abs(axis.timeAt(x, now) - t) < 1);
});

test("gap threshold constant is exported for the view", () => {
  assert.equal(GAP_THRESHOLD_MS, 30_000);
});

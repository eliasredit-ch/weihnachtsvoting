const test = require("node:test");
const assert = require("node:assert/strict");
const { names, admin, categories, authenticate, transition, publicState, publicResults } = require("./voting");

const entries = (score, comment) => categories.map(() => ({ score, comment }));
const start = (target = "Tim") => transition(undefined, admin, { action: "start", target, version: 0 });
const vote = (event, name, input) => transition(event, name, { action: "vote", roundId: 1, entries: input });
const reveal = (event, phase, actor = admin) => transition(event, actor, { action: "reveal", roundId: 1, phase });

test("accepts one code for all participants but requires a separate admin code", () => {
  const groupCode = "a".repeat(32);
  const adminCode = "b".repeat(32);
  const secret = JSON.stringify({ Gruppe: groupCode, Admin: adminCode });
  for (const name of names) authenticate(name, groupCode, secret);
  authenticate(admin, adminCode, secret);
  assert.throws(() => authenticate(admin, groupCode, secret), { status: 401 });
  assert.throws(() => authenticate("Elias", adminCode, secret), { status: 401 });
  assert.throws(() => authenticate("Unknown", groupCode, secret), { status: 401 });
  assert.throws(() => authenticate(admin, groupCode, JSON.stringify({ Gruppe: groupCode, Admin: groupCode })), /distinct/);
});

test("does not return individual ballots to participants and reveals self before the group without counting self", () => {
  let event = start();
  for (const [index, name] of names.entries()) event = vote(event, name, entries(name === "Tim" ? 6 : index % 2 + 1, `${name} text`));
  const closed = publicState(event, "Elias").round;
  assert.equal(closed.received, 8);
  assert.equal(closed.hasVoted, true);
  assert.equal(closed.ownBallot, undefined);
  assert.equal(closed.self, undefined);
  assert.equal(closed.group, undefined);
  assert.equal(JSON.stringify(closed).includes(" text"), false);
  assert.equal(publicState(event, admin).round.ownBallot, undefined);
  assert.equal(publicState(event, admin).round.self, undefined);
  event = reveal(event, "voting");
  const self = publicState(event, admin).round;
  assert.equal(self.self[0].score, 6);
  assert.equal(self.self[0].comment, "Tim text");
  assert.equal(self.group, undefined);
  event = reveal(event, "self");
  assert.equal(publicState(event, "Elias").round.group, undefined);
  const group = publicState(event, admin).round.group[0];
  assert.equal(group.score, 10 / 7);
  assert.equal(group.comments.length, 7);
  assert.equal(group.comments.includes("Tim text"), false);
});

test("exports completed rounds in order with visualisation data and anonymous comments for admins only", () => {
  let event = start();
  for (const name of names) event = vote(event, name, entries(name === "Tim" ? 6 : 2, `${name} text`));
  event = reveal(reveal(event, "voting"), "self");
  const results = publicResults([{ ...event.round, id: 2 }, event.round], admin);
  assert.deepEqual(results.map(({ id }) => id), [1, 2]);
  assert.equal(results[0].target, "Tim");
  assert.equal(results[0].self[0].comment, "Tim text");
  assert.equal(results[0].group[0].score, 2);
  assert.equal(results[0].group[0].comments.length, 7);
  assert.equal(results[0].group[0].comments.includes("Tim text"), false);
  assert.throws(() => publicResults([event.round], "Elias"), { status: 403 });
  assert.deepEqual(publicResults([{ ...event.round, phase: "self" }], admin), []);
});

test("blocks unauthorized, incomplete, duplicate and stale state transitions", () => {
  let event = start("Elias");
  assert.throws(() => transition(undefined, "Elias", { action: "start", target: "Elias", version: 0 }), { status: 403 });
  assert.throws(() => reveal(event, "voting", "Elias"), { status: 403 });
  assert.throws(() => vote(event, admin, entries(4, "Kein Stimmzettel")), { status: 403 });
  assert.throws(() => reveal(event, "voting"), { status: 409 });
  assert.throws(() => vote(event, "Elias", entries(7, "Oops")), { status: 400 });
  assert.throws(() => vote(event, "Elias", entries(2, " ")), { status: 400 });
  for (const name of names) event = vote(event, name, entries(2, "Original"));
  event = vote(event, "Elias", entries(4, "Korrektur"));
  assert.equal(publicState(event, "Fabio").round.received, 8);
  event = reveal(event, "voting");
  assert.equal(publicState(event, admin).round.self[0].score, 4);
  assert.throws(() => reveal(event, "voting"), { status: 409 });
  assert.throws(() => vote(event, "Elias", entries(3, "Zu spät")), { status: 409 });
  event = reveal(event, "self");
  const next = transition(event, admin, { action: "start", target: "Fabio", version: 1 });
  assert.equal(publicState(next, "Fabio").round.hasVoted, false);
  assert.throws(() => vote(next, "Fabio", entries(3, "Alte Runde")), { status: 409 });
  assert.throws(() => transition(next, admin, { action: "start", target: "Tim", version: 1 }), { status: 409 });
});

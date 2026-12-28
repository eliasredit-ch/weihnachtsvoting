const test = require("node:test");
const assert = require("node:assert/strict");
const { names, admin, categories, authenticate, transition, publicState, completedRounds } = require("./voting");

const entries = (score, comment) => categories.map(() => ({ score, comment }));
const start = (target = "Tim") => transition(undefined, admin, { action: "start", target, version: 0 });
const vote = (event, name, input) => transition(event, name, { action: "vote", roundId: 1, entries: input });
const reveal = (event, phase, actor = admin) => transition(event, actor, { action: "reveal", roundId: 1, phase });

test("accepts one code for all participants but requires a separate admin code", () => {
  const groupCode = "123456";
  const adminCode = "654321";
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
  assert.deepEqual(group.comments, names.filter((name) => name !== "Tim").map((name) => `${name}: ${name} text`));
});

test("counts scores without comments and only shows non-empty comments", () => {
  let event = vote(start(), "Tim", categories.map(() => ({ score: 6 })));
  for (const name of names.filter((name) => name !== "Tim")) {
    event = vote(event, name, name === "Sebi" ? entries(4, " Super ") : entries(2, "  "));
  }
  event = reveal(event, "voting");
  assert.deepEqual(publicState(event, admin).round.self[0], { score: 6, comment: "" });
  event = reveal(event, "self");
  assert.deepEqual(publicState(event, admin).round.group[0], { score: 16 / 7, comments: ["Sebi: Super"] });
});

test("a single vote of either kind produces a final result that can be reopened", () => {
  const close = { action: "reveal", phase: "voting", roundId: 1, early: true };
  assert.throws(() => transition(start(), admin, close), { status: 409 });
  for (const voter of ["Tim", "Sebi"]) {
    const active = vote(start(), voter, entries(5, "Gut"));
    const closed = transition(active, admin, close);
    const round = publicState(closed, admin).round;
    assert.equal(round.phase, "group");
    assert.equal(round.received, 1);
    assert.deepEqual(round.self?.[0], voter === "Tim" ? { score: 5, comment: "Gut" } : undefined);
    assert.deepEqual(round.group?.[0], voter === "Sebi" ? { score: 5, comments: ["Sebi: Gut"] } : undefined);
    const next = transition(closed, admin, { action: "start", target: "Elias", version: closed.version });
    assert.deepEqual(completedRounds(next, [closed.round]), [round]);
  }
});

test("early closing requires admin confirmation and averages only submitted peer votes", () => {
  const close = { action: "reveal", phase: "voting", roundId: 1, early: true };
  const active = vote(vote(start(), "Tim", entries(6, "Selbst")), "Sebi", entries(2, "Gut"));
  assert.throws(() => transition(active, "Tim", close), { status: 403 });
  assert.throws(() => reveal(active, "voting"), { status: 409 });
  const self = transition(active, admin, close);
  assert.equal(publicState(self, admin).round.self[0].score, 6);
  assert.equal(publicState(self, admin).round.group, undefined);
  assert.throws(() => vote(self, "Elias", entries(4, "")), { status: 409 });
  const result = reveal(self, "self");
  assert.deepEqual(publicState(result, admin).round.group[0], { score: 2, comments: ["Sebi: Gut"] });
  const three = transition(vote(active, "Elias", entries(4, "")), admin, close);
  assert.equal(completedRounds(reveal(three, "self"), [])[0].group[0].score, 3);
});

test("history includes the latest released result per person without exposing ballots", () => {
  let event = start();
  for (const name of names) event = vote(event, name, entries(5, "Gut"));
  event = reveal(reveal(event, "voting"), "self");
  const archive = [event.round, { ...event.round, id: 2, target: "Fabio" }];
  const current = { version: 3, round: { ...event.round, id: 3 } };
  const results = completedRounds(current, archive);
  assert.deepEqual(results.map((round) => round.id).sort(), [2, 3]);
  assert.equal(results.find((round) => round.target === "Tim").group[0].comments[0], "Elias: Gut");
  assert.equal(results[0].votes, undefined);
  current.round.phase = "self";
  assert.deepEqual(completedRounds(current, archive).map((round) => round.id), [1, 2]);
});

test("only the admin can cancel the current live round; a restart rejects old ballots", () => {
  const cancel = { action: "cancel", roundId: 1 };
  const active = vote(start(), "Elias", entries(5, "Test"));
  assert.throws(() => transition(active, "Elias", cancel), { status: 403 });
  const cleared = transition(active, admin, cancel);
  assert.equal(cleared.round, null);
  const restarted = transition(cleared, admin, { action: "start", target: "Tim", version: cleared.version });
  assert.equal(publicState(restarted, admin).round.received, 0);
  assert.throws(() => transition(restarted, admin, cancel), { status: 409 });
  assert.throws(() => vote(restarted, "Elias", entries(5, "Veraltet")), { status: 409 });

  let full = active;
  for (const name of names) full = vote(full, name, entries(4, ""));
  const revealed = reveal(full, "voting");
  assert.throws(() => transition(revealed, admin, cancel), { status: 409 });
  const previous = reveal(revealed, "self");
  const next = transition(previous, admin, { action: "start", target: "Fabio", version: previous.version });
  const after = transition(next, admin, { action: "cancel", roundId: next.round.id });
  assert.deepEqual(completedRounds(after, [previous.round]), [publicState(previous, admin).round]);
});

test("blocks unauthorized, incomplete, duplicate and stale state transitions", () => {
  let event = start("Elias");
  assert.throws(() => transition(undefined, "Elias", { action: "start", target: "Elias", version: 0 }), { status: 403 });
  assert.throws(() => reveal(event, "voting", "Elias"), { status: 403 });
  assert.throws(() => vote(event, admin, entries(4, "Kein Stimmzettel")), { status: 403 });
  assert.throws(() => reveal(event, "voting"), { status: 409 });
  assert.throws(() => vote(event, "Elias", entries(7, "Oops")), { status: 400 });
  assert.throws(() => vote(event, "Elias", entries(2, "x".repeat(301))), { status: 400 });
  assert.throws(() => vote(event, "Elias", entries(2, 42)), { status: 400 });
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

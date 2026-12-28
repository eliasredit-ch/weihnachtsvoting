const test = require("node:test");
const assert = require("node:assert/strict");
const { names, admin, categories, transition, publicState } = require("./voting");

const entries = (score, comment) => categories.map(() => ({ score, comment }));
const start = (target = "Tim") => transition(undefined, admin, { action: "start", target, version: 0 });
const vote = (event, name, input) => transition(event, name, { action: "vote", roundId: 1, entries: input });
const reveal = (event, phase, actor = admin) => transition(event, actor, { action: "reveal", roundId: 1, phase });

test("keeps other ballots hidden and reveals self before the group without counting self", () => {
  let event = start();
  for (const [index, name] of names.entries()) event = vote(event, name, entries(name === "Tim" ? 6 : index % 2 + 1, `${name} text`));
  const closed = publicState(event, "Elias").round;
  assert.equal(closed.received, 8);
  assert.equal(closed.ownBallot[0].comment, "Elias text");
  assert.equal(closed.self, undefined);
  assert.equal(closed.group, undefined);
  assert.equal(JSON.stringify(closed).includes("Tim text"), false);
  assert.equal(publicState(event, admin).round.ownBallot, null);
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
  assert.equal(publicState(next, "Fabio").round.ownBallot, null);
  assert.throws(() => vote(next, "Fabio", entries(3, "Alte Runde")), { status: 409 });
  assert.throws(() => transition(next, admin, { action: "start", target: "Tim", version: 1 }), { status: 409 });
});

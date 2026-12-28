const { timingSafeEqual } = require("node:crypto");

const names = ["Elias", "Fabio", "Gianni", "Jonas", "Michi", "Noah", "Sebi", "Tim"];
const categories = ["Dating", "Sidequests", "Karriere", "Selbstentwicklung", "Fits", "Lacher"];
const admin = "Admin";
const isCode = (value) => typeof value === "string" && /^\d{6}$/.test(value);

class VoteError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function authenticate(actor, code, secret) {
  const denied = "Name oder Zugangscode stimmt nicht.";
  if ((actor !== admin && !names.includes(actor)) || !isCode(code)) {
    throw new VoteError(401, denied);
  }
  const codes = JSON.parse(secret);
  if (!isCode(codes?.Gruppe) || !isCode(codes?.[admin]) || codes.Gruppe === codes[admin]) {
    throw new Error("VOTING_INVITES must contain distinct 6-digit codes for Gruppe and Admin.");
  }
  const expected = actor === admin ? codes[admin] : codes.Gruppe;
  if (!timingSafeEqual(Buffer.from(code), Buffer.from(expected))) {
    throw new VoteError(401, denied);
  }
}

function ballot(entries) {
  if (!Array.isArray(entries) || entries.length !== categories.length) {
    throw new VoteError(400, "Bitte fülle alle Kategorien aus.");
  }
  return entries.map((entry) => {
    if (!entry || !Number.isInteger(entry.score) || entry.score < 1 || entry.score > 6) {
      throw new VoteError(400, "Die Noten müssen zwischen 1 und 6 liegen.");
    }
    const { comment = "" } = entry;
    if (typeof comment !== "string" || comment.length > 300) {
      throw new VoteError(400, "Kommentare dürfen maximal 300 Zeichen lang sein.");
    }
    return { score: entry.score, comment: comment.trim() };
  });
}

function transition(event, actor, input) {
  const { action, target, roundId, version } = input;
  const round = event?.round;
  if (action === "start") {
    if (actor !== admin) throw new VoteError(403, "Nur die Spielleitung kann eine Runde starten.");
    if (!names.includes(target)) throw new VoteError(400, "Unbekannte Person.");
    if (version !== (event?.version ?? 0)) throw new VoteError(409, "Die Runde wurde bereits geändert.");
    if (round && round.phase !== "group") throw new VoteError(409, "Die aktuelle Runde läuft noch.");
    const nextVersion = version + 1;
    return { version: nextVersion, round: { id: nextVersion, target, phase: "voting", votes: {} } };
  }
  if (!round || round.id !== roundId) throw new VoteError(409, "Diese Runde ist nicht mehr aktuell.");

  if (action === "cancel") {
    if (actor !== admin) throw new VoteError(403, "Nur die Spielleitung kann die Abstimmung abbrechen.");
    if (round.phase !== "voting") throw new VoteError(409, "Die Abstimmung ist bereits geschlossen.");
    return { version: event.version + 1, round: null };
  }

  if (action === "vote") {
    if (!names.includes(actor)) throw new VoteError(403, "Die Spielleitung stimmt nicht ab.");
    if (round.phase !== "voting") throw new VoteError(409, "Die Abstimmung ist geschlossen.");
    return { ...event, round: { ...round, votes: { ...round.votes, [actor]: ballot(input.entries) } } };
  }
  if (action === "reveal") {
    if (actor !== admin) throw new VoteError(403, "Nur die Spielleitung kann die Auflösung starten.");
    if (input.phase !== round.phase) throw new VoteError(409, "Diese Ansicht ist nicht mehr aktuell.");
    if (round.phase === "voting") {
      const received = Object.keys(round.votes).length;
      if (!received) throw new VoteError(409, "Mindestens eine Stimme ist nötig.");
      if (input.early !== true && received < names.length) {
        throw new VoteError(409, "Bitte bestätige den vorzeitigen Abschluss.");
      }
      const phase = received > 1 && Object.hasOwn(round.votes, round.target) ? "self" : "group";
      return { ...event, round: { ...round, phase } };
    }
    if (round.phase === "self") return { ...event, round: { ...round, phase: "group" } };
  }
  throw new VoteError(400, "Diese Aktion ist gerade nicht möglich.");
}

function publicState(event, actor) {
  const state = { version: event?.version ?? 0, round: null };
  if (!event?.round) return state;
  const { id, target, phase, votes } = event.round;
  const round = {
    id, target, phase, received: Object.keys(votes).length, total: names.length,
    hasVoted: Object.hasOwn(votes, actor),
  };
  if (actor === admin && (phase === "self" || phase === "group") && votes[target]) round.self = votes[target];
  if (actor === admin && phase === "group") {
    const group = names.filter((name) => name !== target && Object.hasOwn(votes, name));
    if (group.length) round.group = categories.map((_, index) => {
      const entries = group.map((name) => votes[name][index]);
      return {
        score: entries.reduce((sum, entry) => sum + entry.score, 0) / entries.length,
        comments: entries.flatMap(({ comment }, i) => comment ? [`${group[i]}: ${comment}`] : []),
      };
    });
  }
  state.round = round;
  return state;
}

function completedRounds(current, archive) {
  if (!current) return [];
  const latest = new Map();
  for (const round of [...archive, current?.round]) {
    if (round?.phase !== "group" || !names.includes(round.target) || round.id > current.version) continue;
    if ((latest.get(round.target)?.id ?? 0) < round.id) latest.set(round.target, round);
  }
  return Array.from(latest.values(), (round) => publicState({ round }, admin).round);
}

module.exports = { names, admin, categories, VoteError, authenticate, transition, publicState, completedRounds };

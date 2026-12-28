const { timingSafeEqual } = require("node:crypto");

const names = ["Elias", "Fabio", "Gianluca", "Jonas", "Michi", "Noah", "Sebastian", "Tim"];
const categories = ["Dating", "Sidequests", "Karriere", "Selbstentwicklung", "Fits", "Lacher"];
const admin = "Admin";
const isCode = (value) => typeof value === "string" && /^[a-f0-9]{32}$/.test(value);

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
    throw new Error("VOTING_INVITES must contain distinct 32-character hex codes for Gruppe and Admin.");
  }
  const expected = actor === admin ? codes[admin] : codes.Gruppe;
  if (!timingSafeEqual(Buffer.from(code, "hex"), Buffer.from(expected, "hex"))) {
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
    if (typeof entry.comment !== "string" || !entry.comment.trim() || entry.comment.length > 300) {
      throw new VoteError(400, "Pro Kategorie ist ein Kommentar mit maximal 300 Zeichen nötig.");
    }
    return { score: entry.score, comment: entry.comment.trim() };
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

  if (action === "vote") {
    if (!names.includes(actor)) throw new VoteError(403, "Die Spielleitung stimmt nicht ab.");
    if (round.phase !== "voting") throw new VoteError(409, "Die Abstimmung ist geschlossen.");
    return { ...event, round: { ...round, votes: { ...round.votes, [actor]: ballot(input.entries) } } };
  }
  if (action === "reveal") {
    if (actor !== admin) throw new VoteError(403, "Nur die Spielleitung kann die Auflösung starten.");
    if (input.phase !== round.phase) throw new VoteError(409, "Diese Ansicht ist nicht mehr aktuell.");
    if (round.phase === "voting") {
      if (!names.every((name) => Object.hasOwn(round.votes, name))) {
        throw new VoteError(409, "Es fehlen noch Bewertungen.");
      }
      return { ...event, round: { ...round, phase: "self" } };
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
  if (actor === admin && (phase === "self" || phase === "group")) round.self = votes[target];
  if (actor === admin && phase === "group") {
    const group = names.filter((name) => name !== target).map((name) => votes[name]);
    round.group = categories.map((_, index) => {
      const entries = group.map((entries) => entries[index]);
      return {
        score: entries.reduce((sum, entry) => sum + entry.score, 0) / entries.length,
        comments: entries.map((entry) => entry.comment).sort((a, b) => a.localeCompare(b, "de")),
      };
    });
  }
  state.round = round;
  return state;
}

function publicResults(rounds, actor) {
  if (actor !== admin) throw new VoteError(403, "Nur die Spielleitung kann Ergebnisse exportieren.");
  return rounds.filter((round) => round?.phase === "group").map((round) => {
    const others = names.filter((name) => name !== round.target).map((name) => round.votes[name]);
    return {
      id: round.id,
      target: round.target,
      self: round.votes[round.target],
      group: categories.map((_, index) => {
        const entries = others.map((entries) => entries[index]);
        return {
          score: entries.reduce((sum, entry) => sum + entry.score, 0) / entries.length,
          comments: entries.map((entry) => entry.comment).sort((a, b) => a.localeCompare(b, "de")),
        };
      }),
    };
  }).sort((a, b) => a.id - b.id);
}

module.exports = { names, admin, categories, VoteError, authenticate, transition, publicState, publicResults };

const { timingSafeEqual } = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { defineSecret } = require("firebase-functions/params");
const { onRequest } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const { names, admin, VoteError, transition, publicState } = require("./voting");

initializeApp();
const invites = defineSecret("VOTING_INVITES");
const db = getFirestore();
const event = db.collection("voting").doc("current");
const actions = new Set(["state", "start", "vote", "reveal"]);
const actors = [...names, admin];

function authenticate(actor, code) {
  if (!actors.includes(actor) || typeof code !== "string" || !/^[a-f0-9]{32}$/.test(code)) {
    throw new VoteError(401, "Name oder Zugangscode stimmt nicht.");
  }
  const codes = JSON.parse(invites.value());
  if (new Set(actors.map((name) => codes?.[name])).size !== actors.length ||
      !actors.every((name) => typeof codes?.[name] === "string" && /^[a-f0-9]{32}$/.test(codes[name]))) {
    throw new Error("VOTING_INVITES must contain nine distinct 32-character hex codes.");
  }
  if (!timingSafeEqual(Buffer.from(code, "hex"), Buffer.from(codes[actor], "hex"))) {
    throw new VoteError(401, "Name oder Zugangscode stimmt nicht.");
  }
}

exports.voting = onRequest({ region: "europe-west1", cors: true, secrets: [invites], maxInstances: 3 }, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.set("Allow", "POST").status(405).json({ error: "Nur POST wird unterstützt." });
    return;
  }
  try {
    const input = req.body;
    if (!input || !actions.has(input.action)) throw new VoteError(400, "Unbekannte Aktion.");
    authenticate(input.actor, req.get("Authorization")?.replace(/^Bearer /, ""));
    if (input.action === "state") {
      res.json(publicState((await event.get()).data(), input.actor));
      return;
    }
    const state = await db.runTransaction(async (tx) => {
      const previous = (await tx.get(event)).data();
      const next = transition(previous, input.actor, input);
      if (previous?.round?.phase === "group" && input.action === "start") {
        tx.set(event.collection("archive").doc(String(previous.round.id)), previous.round);
      }
      tx.set(event, next);
      return publicState(next, input.actor);
    });
    res.json(state);
  } catch (error) {
    if (error instanceof VoteError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    logger.error("Voting request failed", { type: error?.name, code: error?.code });
    res.status(500).json({ error: "Das Voting ist gerade nicht erreichbar." });
  }
});

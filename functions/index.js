const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { defineSecret } = require("firebase-functions/params");
const { onRequest } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const { VoteError, admin, authenticate, transition, publicState, completedRounds } = require("./voting");

initializeApp();
const invites = defineSecret("VOTING_INVITES");
const db = getFirestore();
const event = db.collection("voting").doc("current");
const actions = new Set(["state", "history", "start", "vote", "reveal", "cancel"]);

exports.voting = onRequest({ region: "europe-west1", cors: true, secrets: [invites], maxInstances: 3 }, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.set("Allow", "POST").status(405).json({ error: "Nur POST wird unterstützt." });
    return;
  }
  try {
    const input = req.body;
    if (!input || !actions.has(input.action)) throw new VoteError(400, "Unbekannte Aktion.");
    authenticate(input.actor, req.get("Authorization")?.replace(/^Bearer /, ""), invites.value());
    if (input.action === "history") {
      if (input.actor !== admin) throw new VoteError(403, "Nur die Spielleitung kann Ergebnisse öffnen.");
      const current = (await event.get()).data();
      const archive = await event.collection("archive").get();
      res.json({
        ...publicState(current, admin),
        completed: completedRounds(current, archive.docs.map((doc) => doc.data())),
      });
      return;
    }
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

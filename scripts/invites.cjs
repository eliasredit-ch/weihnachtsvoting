const { writeFileSync } = require("node:fs");
const { randomInt } = require("node:crypto");
const { admin } = require("../functions/voting");

const createCode = () => randomInt(0, 1_000_000).toString().padStart(6, "0");
const groupCode = createCode();
let adminCode = createCode();
while (adminCode === groupCode) adminCode = createCode();

writeFileSync("invites.local.json", `${JSON.stringify(Object.fromEntries(
  [["Gruppe", groupCode], [admin, adminCode]]
), null, 2)}\n`, { flag: process.argv.includes("--force") ? "w" : "wx", mode: 0o600 });
console.log("Codes in invites.local.json erstellt. Teile Gruppe mit allen und behalte Admin für die Regie.");

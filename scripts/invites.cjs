const { writeFileSync } = require("node:fs");
const { randomBytes } = require("node:crypto");
const { names, admin } = require("../functions/voting");

writeFileSync("invites.local.json", `${JSON.stringify(Object.fromEntries(
  [...names, admin].map((name) => [name, randomBytes(16).toString("hex")])
), null, 2)}\n`, { flag: "wx", mode: 0o600 });
console.log("Codes in invites.local.json erstellt. Gib jeder Person nur ihren eigenen Code.");

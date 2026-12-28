import { radar } from "./chart.js";

const people = [
  { name: "Elias", image: "./people/elias.jpg" },
  { name: "Fabio", image: "./people/fabio.jpg" },
  { name: "Gianni", image: "./people/gianni.jpg" },
  { name: "Jonas", image: "./people/jonas.jpg" },
  { name: "Michi", image: "./people/michi.jpg" },
  { name: "Noah", image: "./people/noah.jpg" },
  { name: "Sebi", image: "./people/sebi.jpg" },
  { name: "Tim", image: "./people/tim.jpg" },
];
const categories = ["Dating", "Sidequests", "Karriere", "Selbstentwicklung", "Fits", "Lacher"];
const admin = document.body.hasAttribute("data-admin");
const screen = document.querySelector("#screen");
const notice = document.querySelector("#notice");
const logout = document.querySelector("#logout");
const dialog = document.querySelector("#comments");
const storageKey = admin ? "weihnachtsvoting-admin" : "weihnachtsvoting-player";
const config = await fetch("./config.json", { cache: "no-cache" }).then((response) => {
  if (!response.ok) throw new Error("Konfiguration fehlt.");
  return response.json();
}).catch((error) => {
  console.error("Voting-Konfiguration nicht verfügbar:", error);
  return null;
});

let identity = null;
let state = null;
let busy = false;
let polling = false;
let connectionLost = false;
let renderedRound = "";
let mutation = 0;

function message(text = "", error = false) {
  notice.textContent = text;
  notice.hidden = !text;
  notice.classList.toggle("error", error);
}

function personPicker(field, prompt) {
  return `<fieldset class="person-picker" aria-label="${prompt}">
    ${field === "target" ? `<legend>${prompt}</legend>` : ""}<div class="person-grid">
    ${people.map(({ name, image }) => `<label class="person-option">
      <input type="radio" name="${field}" value="${name}" required>
      <img src="${image}" alt="" width="160" height="160">
      <span>${name}</span>
    </label>`).join("")}
  </div></fieldset>`;
}

function portrait(name) {
  const person = people.find((entry) => entry.name === name);
  return person ? `<figure class="result-portrait"><img src="${person.image}" alt="${person.name}"><figcaption>${person.name}</figcaption></figure>` : "";
}

function hero(label, title, copy) {
  return `<div class="hero"><p class="eyebrow">${label}</p><h1>${title}</h1><p class="lead">${copy}</p></div>`;
}

function login() {
  logout.hidden = true;
  screen.innerHTML = `${admin ? hero("SPIELLEITUNG · PROJEKTOR", "Die grosse Auflösung.",
    "Starte die Runden und zeige die Ergebnisse auf dem grossen Bildschirm.") : ""}
    <form class="panel login">
      ${admin ? "" : personPicker("actor", "Wer bist du?")}
      <label for="code">${admin ? "Admin-Code" : "Gemeinsamer Gruppencode"}</label>
      <input id="code" name="code" type="password" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" spellcheck="false" autocapitalize="off" autocomplete="off" required>
      <button class="primary" ${config?.apiUrl ? "" : "disabled"}>${admin ? "Regie öffnen" : "Einsteigen"}</button>
    </form>`;
  if (!config?.apiUrl) message("Das Firebase-Backend ist noch nicht verbunden.", true);
  screen.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const candidate = { actor: admin ? "Admin" : form.get("actor"), code: form.get("code").trim().toLowerCase() };
    void signIn(candidate);
  });
}

async function request(action, payload = {}, candidate = identity) {
  if (!config?.apiUrl) throw new Error("Das Firebase-Backend ist noch nicht verbunden.");
  let response;
  try {
    response = await fetch(config.apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${candidate.code}` },
      body: JSON.stringify({ ...payload, action, actor: candidate.actor }),
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw new Error("Keine Verbindung zum Voting. Bitte versuche es erneut.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || !Number.isInteger(data.version) || !Object.hasOwn(data, "round")) {
    const error = new Error(data?.error ?? "Das Voting ist gerade nicht erreichbar.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function signOut() {
  if (dialog?.open) dialog.close();
  sessionStorage.removeItem(storageKey);
  identity = null;
  state = null;
  renderedRound = "";
  connectionLost = false;
  message();
  login();
}

function setBusy(value) {
  busy = value;
  const button = screen.querySelector("button.primary");
  if (button) button.disabled = value || button.dataset.ready === "false" || !config?.apiUrl;
  logout.disabled = value;
}

async function signIn(candidate) {
  if (busy) return;
  setBusy(true);
  try {
    state = await request("state", {}, candidate);
    identity = candidate;
    sessionStorage.setItem(storageKey, JSON.stringify(candidate));
    logout.hidden = false;
    message();
    render();
  } catch (error) {
    sessionStorage.removeItem(storageKey);
    message(error.message, true);
  } finally {
    setBusy(false);
  }
}

async function sync() {
  if (busy || polling || !identity || document.hidden) return;
  const active = identity;
  const revision = mutation;
  polling = true;
  try {
    const next = await request("state", {}, active);
    if (identity !== active || busy || revision !== mutation) return;
    if (next.round?.id !== state.round?.id || next.round?.phase !== state.round?.phase) message();
    state = next;
    if (connectionLost) message();
    connectionLost = false;
    render();
  } catch (error) {
    if (identity !== active || busy || revision !== mutation) return;
    if (error.status === 401) signOut();
    else connectionLost = true;
    message(error.message, true);
  } finally {
    polling = false;
  }
}

async function mutate(action, payload) {
  if (busy) return;
  mutation++;
  setBusy(true);
  try {
    state = await request(action, payload);
    renderedRound = "";
    connectionLost = false;
    render();
    message();
  } catch (error) {
    if (error.status === 401) signOut();
    message(error.message, true);
  } finally {
    setBusy(false);
  }
}

function votingForm() {
  const fields = categories.map((name, index) => {
    const ratings = Array.from({ length: 6 }, (_, i) => {
      const score = i + 1;
      return `<label class="rating"><input type="radio" name="score-${index}" value="${score}" required><span>${score}</span></label>`;
    }).join("");
    return `<fieldset class="panel category"><legend><span>0${index + 1}</span> ${name}</legend>
      <div class="ratings">${ratings}</div>
      <label for="comment-${index}">Kommentar (optional)</label>
      <textarea id="comment-${index}" name="comment-${index}" rows="2" maxlength="300" placeholder="Ein Satz dazu …"></textarea>
    </fieldset>`;
  }).join("");
  return `<form id="ballot">${fields}<div class="submit">
    <button class="primary">Bewertung abschicken</button>
  </div></form>`;
}

function player(round) {
  if (!round) {
    screen.innerHTML = hero("BEREIT FÜRS VOTING", `Hoi ${identity.actor}.`, "Warte, bis die Spielleitung die erste Runde startet.");
    return;
  }
  if (round.hasVoted) {
    screen.innerHTML = hero("BEWERTUNG GESPEICHERT", `Danke, ${identity.actor}!`,
      "Warte auf die nächste Runde. Sobald die Spielleitung sie startet, erscheint hier automatisch dein neuer Stimmzettel.");
    return;
  }
  if (round.phase !== "voting") {
    screen.innerHTML = hero("ABSTIMMUNG GESCHLOSSEN", `${round.target} ist dran.`, "Schau auf den grossen Bildschirm. Die Auflösung läuft dort.");
    return;
  }
  const self = round.target === identity.actor;
  screen.innerHTML = hero(self ? "SELBSTBEWERTUNG" : "DEIN STIMMZETTEL", self ? "Jetzt bist du dran." : `Bewerte ${round.target}.`,
    "1 ist die tiefste Note, 6 die höchste. Bei der Auflösung erscheinen deine Kommentare mit deinem gewählten Namen.") + votingForm();
  screen.querySelector("#ballot").addEventListener("submit", (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const entries = categories.map((_, i) => ({ score: Number(values.get(`score-${i}`)), comment: values.get(`comment-${i}`).trim() }));
    void mutate("vote", { roundId: round.id, entries });
  });
}

function showComments(round) {
  const body = document.querySelector("#comments-body");
  const sections = categories.map((name, i) => {
    const { comment, score } = round.self[i];
    const group = round.group?.[i];
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    heading.textContent = name;
    const ownScore = document.createElement("span");
    ownScore.textContent = `Selbst: ${score}`;
    heading.append(ownScore);
    if (group) {
      const average = document.createElement("span");
      average.textContent = `Gruppe Ø: ${group.score.toLocaleString("de-CH", { maximumFractionDigits: 2 })}`;
      heading.append(average);
    }
    section.append(heading);
    if (comment) {
      const self = document.createElement("p");
      self.textContent = `${round.target} (Selbstbewertung): ${comment}`;
      section.append(self);
    }
    if (group?.comments.length) {
      const label = document.createElement("p");
      label.textContent = "Kommentare aus der Runde";
      const list = document.createElement("ul");
      for (const comment of group.comments) {
        const item = document.createElement("li");
        item.textContent = comment;
        list.append(item);
      }
      section.append(label, list);
    }
    return section;
  });
  body.replaceChildren(...sections);
  dialog.showModal();
}

function startForm() {
  return `<form id="start" class="start-form">${personPicker("target", "Wer ist als Nächstes dran?")}
    <button class="primary">Voting starten</button></form>`;
}

function projector(round) {
  if (!round) {
    screen.innerHTML = hero("SPIELLEITUNG · PROJEKTOR", "Bühne frei.", "Die Jungs stimmen auf ihren Handys ab. Die Auflösung erscheint hier.") + startForm();
  } else if (round.phase === "voting") {
    const ready = round.received === round.total;
    screen.innerHTML = `<div class="live-vote">
      <div class="live-status">
        ${hero("LIVE · ABSTIMMUNG", round.target, "Die Runde stimmt ab. Bis zur Auflösung bleiben die Bewertungen geheim.")}
        <div class="panel progress"><strong>${round.received} / ${round.total}</strong><p>Bewertungen eingegangen</p>
          <progress value="${round.received}" max="${round.total}" aria-label="Eingegangene Bewertungen"></progress></div>
        <div class="controls"><button id="reveal" class="primary" data-ready="${ready}" ${ready ? "" : "disabled"}>Selbstbewertung zeigen</button></div>
      </div>
      ${portrait(round.target)}
    </div>`;
  } else {
    screen.innerHTML = `<div class="results">
      ${portrait(round.target)}
      <div class="result-meta">${hero(round.group ? "02 / 02 · GRUPPE" : "01 / 02 · SELBST", round.target,
        round.group ? "So sieht dich die Runde." : "So siehst du dich selbst.")}
        <ul class="legend"><li><span></span>Selbstbewertung</li>${round.group ? "<li><span></span>Gruppenschnitt</li>" : ""}</ul>
        <button id="open-comments" class="quiet">Kommentare öffnen</button>
        <div class="controls">${round.group
          ? '<button id="back" class="primary">Zurück zur Admin-Startseite</button>'
          : '<button id="reveal" class="primary">Gruppenschnitt zeigen</button>'}</div>
      </div>
      <div class="panel chart">${radar(categories, round.self, round.group)}</div></div>`;
    screen.querySelector("#open-comments").addEventListener("click", () => showComments(round));
    screen.querySelector("#back")?.addEventListener("click", () => projector(null));
  }
  screen.querySelector("#start")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const target = new FormData(event.currentTarget).get("target");
    void mutate("start", { target, version: state.version });
  });
  screen.querySelector("#reveal")?.addEventListener("click", () => {
    void mutate("reveal", { roundId: round.id, phase: round.phase });
  });
}

function render() {
  const round = state.round;
  const key = `${round?.id}:${round?.phase}:${admin ? round?.received : round?.hasVoted}`;
  if (renderedRound === key) return;
  renderedRound = key;
  if (admin) projector(round);
  else {
    player(round);
    window.scrollTo(0, 0);
  }
}

logout.addEventListener("click", signOut);
login();
const stored = sessionStorage.getItem(storageKey);
if (stored && config?.apiUrl) await signIn(JSON.parse(stored));
setInterval(sync, 3000);
document.addEventListener("visibilitychange", sync);

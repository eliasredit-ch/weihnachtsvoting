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
const exportButton = document.querySelector("#export");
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

function personPicker(field, prompt, completed = []) {
  return `<fieldset class="person-picker" aria-label="${prompt}">
    ${field === "target" ? `<legend>${prompt}</legend>` : ""}<div class="person-grid">
    ${people.map(({ name, image }) => {
      const card = `<img src="${image}" alt="" width="160" height="160"><span>${name}</span>`;
      if (completed.some((round) => round.target === name)) {
        return `<button type="button" class="person-option completed" data-result="${name}">
          ${card}<span class="badge">✓ Bewertet</span><span class="result-link">Ergebnis öffnen</span>
        </button>`;
      }
      return `<label class="person-option">
        <input type="radio" name="${field}" value="${name}" required>${card}
      </label>`;
    }).join("")}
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
  if (exportButton) exportButton.hidden = true;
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
  if (!response.ok || !data || !Number.isInteger(data.version) || !Object.hasOwn(data, "round") ||
      (action === "history" && !Array.isArray(data.completed))) {
    const error = new Error(data?.error ?? "Das Voting ist gerade nicht erreichbar.");
    error.status = response.status;
    throw error;
  }
  if (admin && action !== "history" && !data.round && data.version > 0 && state?.version !== data.version) {
    return request("history", {}, candidate);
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
  for (const button of screen.querySelectorAll("button.primary, #cancel")) {
    button.disabled = value || button.dataset.ready === "false" || !config?.apiUrl;
  }
  logout.disabled = value;
  if (exportButton) exportButton.disabled = value;
}

async function signIn(candidate) {
  if (busy) return;
  setBusy(true);
  try {
    state = await request("state", {}, candidate);
    identity = candidate;
    sessionStorage.setItem(storageKey, JSON.stringify(candidate));
    logout.hidden = false;
    if (exportButton) exportButton.hidden = false;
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

async function performAction(action, payload) {
  if (busy) return;
  mutation++;
  setBusy(true);
  try {
    state = await request(action, payload);
    renderedRound = "";
    connectionLost = false;
    render();
    message(action === "cancel" ? "Abstimmung abgebrochen. Die Bewertungen dieser Runde wurden gelöscht." : "");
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
    screen.innerHTML = hero("BEREIT FÜRS VOTING", `Hoi ${identity.actor}.`, "Warte, bis die Spielleitung eine Runde startet.");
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
    void performAction("vote", { roundId: round.id, entries });
  });
}

function categorySections(round) {
  return categories.map((name, i) => {
    const own = round.self?.[i];
    const group = round.group?.[i];
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    heading.textContent = name;
    if (own) {
      const ownScore = document.createElement("span");
      ownScore.textContent = `Selbst: ${own.score}`;
      heading.append(ownScore);
    }
    if (group) {
      const average = document.createElement("span");
      average.className = "group-score";
      average.textContent = `Gruppe Ø: ${group.score.toLocaleString("de-CH", { maximumFractionDigits: 2 })}`;
      heading.append(average);
    }
    section.append(heading);
    if (own?.comment) {
      const self = document.createElement("p");
      self.textContent = `${round.target} (Selbstbewertung): ${own.comment}`;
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
}

function showComments(round) {
  document.querySelector("#comments-body").replaceChildren(...categorySections(round));
  dialog.showModal();
}

function legend(round) {
  return `<ul class="legend">${round.self ? "<li><span></span>Selbstbewertung</li>" : ""}
    ${round.group ? '<li class="group-score"><span></span>Gruppenschnitt</li>' : ""}</ul>`;
}

async function exportResults() {
  if (busy || !admin || !identity) return;
  setBusy(true);
  message("PDF wird vorbereitet. Im Druckdialog «Als PDF speichern» wählen.");
  const report = document.createElement("div");
  report.id = "report";
  try {
    const { completed } = await request("history");
    if (!completed.length) {
      message("Noch keine abgeschlossenen Bewertungen für den Export vorhanden.");
      return;
    }
    for (const { name, image } of people) {
      const round = completed.find((entry) => entry.target === name);
      if (!round) continue;
      const article = document.createElement("article");
      article.innerHTML = `<header><strong>Brüetsche Wiehnachtsesse 2026</strong>
        <span>${round.received} von ${round.total} Stimmen</span></header>
        <h2>${name}</h2>
        <div class="report-visual">
          <img src="${image}" alt="${name}">
          <div class="chart">${radar(categories, round.self, round.group, `report-${name}`)}${legend(round)}</div>
        </div>`;
      article.append(...categorySections(round));
      report.append(article);
    }
    document.body.append(report);
    await Promise.all([...report.querySelectorAll("img")].map((image) => image.decode()));
    window.addEventListener("afterprint", () => report.remove(), { once: true });
    window.print();
    message();
  } catch (error) {
    report.remove();
    if (error.status === 401) signOut();
    message(error.name === "EncodingError" ? "Ein Foto konnte nicht geladen werden. Bitte erneut versuchen." : error.message, true);
  } finally {
    setBusy(false);
  }
}

function startForm(completed) {
  const done = completed.length === people.length;
  return `<form id="start" class="start-form">
    ${personPicker("target", done ? "Ergebnisse" : "Wer ist als Nächstes dran?", completed)}
    ${done ? "" : '<button class="primary">Voting starten</button>'}</form>`;
}

function projector(round, completed = []) {
  if (!round) {
    const done = completed.length === people.length;
    screen.innerHTML = hero("SPIELLEITUNG · PROJEKTOR", done ? "Alle sind durch." : "Bühne frei.",
      completed.length ? "Klicke auf eine bewertete Person, um ihr Ergebnis nochmals zu öffnen." :
        "Die Jungs stimmen auf ihren Handys ab. Die Auflösung erscheint hier.") + startForm(completed);
    for (const button of screen.querySelectorAll("[data-result]")) {
      button.addEventListener("click", () => {
        if (busy) return;
        projector(completed.find((result) => result.target === button.dataset.result), completed);
        window.scrollTo(0, 0);
      });
    }
  } else if (round.phase === "voting") {
    const ready = round.received > 0;
    screen.innerHTML = `<div class="live-vote">
      <div class="live-status">
        ${hero("LIVE · ABSTIMMUNG", round.target, "Die Runde stimmt ab. Bis zur Auflösung bleiben die Bewertungen geheim.")}
        <div class="panel progress"><strong>${round.received} / ${round.total}</strong><p>Bewertungen eingegangen</p>
          <progress value="${round.received}" max="${round.total}" aria-label="Eingegangene Bewertungen"></progress></div>
        <div class="controls">
          <button id="reveal" class="primary" data-ready="${ready}" ${ready ? "" : "disabled"}>${round.received < round.total ? "Vorzeitig abschliessen" : "Selbstbewertung zeigen"}</button>
          <button id="cancel" class="quiet">Livevoting abbrechen</button>
        </div>
        ${ready ? "" : '<p class="lead">Zum Abschliessen braucht es mindestens eine Stimme.</p>'}
      </div>
      ${portrait(round.target)}
    </div>`;
    screen.querySelector("#cancel").addEventListener("click", () => {
      if (window.confirm(`Livevoting für ${round.target} abbrechen?\n\nAlle Bewertungen und Kommentare dieser Runde werden unwiderruflich gelöscht. Frühere Ergebnisse bleiben erhalten.`)) {
        void performAction("cancel", { roundId: round.id });
      }
    });
  } else {
    const finished = round.phase === "group";
    const label = !finished ? "01 / 02 · SELBST" : round.self && round.group ? "02 / 02 · GRUPPE" : "ERGEBNIS";
    const copy = !finished ? "So siehst du dich selbst." : !round.self ? "Keine Selbstbewertung abgegeben."
      : !round.group ? "Nur die Selbstbewertung liegt vor." : "So sieht dich die Runde.";
    screen.innerHTML = `<div class="results">
      ${portrait(round.target)}
      <div class="result-meta">${hero(label, round.target, copy)}
        ${legend(round)}
        <button id="open-comments" class="quiet">Kommentare öffnen</button>
        <div class="controls">${finished
          ? '<button id="back" class="primary">Zurück zur Admin-Startseite</button>'
          : '<button id="reveal" class="primary">Gruppenschnitt zeigen</button>'}</div>
      </div>
      <div class="panel chart">${radar(categories, round.self, round.group)}</div></div>`;
    screen.querySelector("#open-comments").addEventListener("click", () => showComments(round));
    screen.querySelector("#back")?.addEventListener("click", () => {
      if (completed.length) projector(null, completed);
      else void performAction("history");
    });
  }
  screen.querySelector("#start")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const target = new FormData(event.currentTarget).get("target");
    void performAction("start", { target, version: state.version });
  });
  screen.querySelector("#reveal")?.addEventListener("click", () => {
    const early = round.phase === "voting" && round.received < round.total;
    if (early && !window.confirm(`Voting für ${round.target} vorzeitig abschliessen?\n\n${round.received} von ${round.total} Stimmen sind eingegangen. Danach sind keine weiteren Bewertungen möglich. Nur abgegebene Stimmen zählen.`)) return;
    void performAction("reveal", { roundId: round.id, phase: round.phase, early });
  });
}

function render() {
  const round = state.round;
  const key = `${state.version}:${round?.phase}:${admin ? round?.received : round?.hasVoted}`;
  if (renderedRound === key) return;
  renderedRound = key;
  if (admin) projector(state.completed && round?.phase === "group" ? null : round, state.completed);
  else {
    player(round);
    window.scrollTo(0, 0);
  }
}

logout.addEventListener("click", signOut);
exportButton?.addEventListener("click", exportResults);
login();
const stored = sessionStorage.getItem(storageKey);
if (stored && config?.apiUrl) await signIn(JSON.parse(stored));
setInterval(sync, 3000);
document.addEventListener("visibilitychange", sync);

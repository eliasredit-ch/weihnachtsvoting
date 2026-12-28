import { radar } from "./chart.js";

const names = ["Elias", "Fabio", "Gianluca", "Jonas", "Michi", "Noah", "Sebastian", "Tim"];
const categories = ["Dating", "Sidequests", "Karriere", "Selbstentwicklung", "Fits", "Lacher"];
const admin = document.body.hasAttribute("data-admin");
const screen = document.querySelector("#screen");
const notice = document.querySelector("#notice");
const logout = document.querySelector("#logout");
const dialog = document.querySelector("#comments");
const storageKey = admin ? "weihnachtsvoting-admin" : "weihnachtsvoting-player";
const submissionKey = "weihnachtsvoting-submission";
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

function options() {
  return names.map((name) => `<option>${name}</option>`).join("");
}

function hero(label, title, copy) {
  return `<div class="hero"><p class="eyebrow">${label}</p><h1>${title}</h1><p class="lead">${copy}</p></div>`;
}

function login() {
  logout.hidden = true;
  screen.innerHTML = `${hero(admin ? "SPIELLEITUNG · PROJEKTOR" : "DIE JAHRESAUSWERTUNG",
    admin ? "Die grosse Auflösung." : "Die Runde urteilt.",
    admin ? "Starte die Runden und zeige die Ergebnisse auf dem grossen Bildschirm."
      : "Sechs Kategorien. Acht Meinungen. Erst abstimmen, dann gemeinsam auflösen.")}
    <form class="panel login">
      ${admin ? "" : `<label for="actor">Wer bist du?</label><select id="actor" name="actor" required><option value="">Name auswählen</option>${options()}</select>`}
      <label for="code">${admin ? "Admin-Code" : "Gemeinsamer Gruppencode"}</label>
      <input id="code" name="code" type="password" spellcheck="false" autocapitalize="off" autocomplete="off" required>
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
  if (!admin) sessionStorage.removeItem(submissionKey);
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

async function mutate(action, payload, confirmation = "") {
  if (busy) return;
  mutation++;
  setBusy(true);
  try {
    state = await request(action, payload);
    if (action === "vote") {
      sessionStorage.setItem(submissionKey, JSON.stringify({
        actor: identity.actor, roundId: payload.roundId, entries: payload.entries,
      }));
    }
    renderedRound = "";
    connectionLost = false;
    render();
    message(confirmation);
  } catch (error) {
    if (error.status === 401) signOut();
    message(error.message, true);
  } finally {
    setBusy(false);
  }
}

function votingForm(hasVoted, entries) {
  const fields = categories.map((name, index) => {
    const ratings = Array.from({ length: 6 }, (_, i) => {
      const score = i + 1;
      return `<label class="rating"><input type="radio" name="score-${index}" value="${score}" required
        ${entries?.[index]?.score === score ? "checked" : ""}><span>${score}</span></label>`;
    }).join("");
    return `<fieldset class="panel category"><legend><span>0${index + 1}</span> ${name}</legend>
      <div class="ratings">${ratings}</div>
      <label for="comment-${index}">Kommentar</label>
      <textarea id="comment-${index}" name="comment-${index}" rows="2" maxlength="300" required placeholder="Ein Satz dazu …"></textarea>
    </fieldset>`;
  }).join("");
  return `<form id="ballot">${fields}<div class="submit">
    <button class="primary">${hasVoted ? "Änderungen speichern" : "Bewertung abschicken"}</button>
  </div></form>`;
}

function player(round) {
  if (round?.phase !== "voting") sessionStorage.removeItem(submissionKey);
  if (!round) {
    screen.innerHTML = hero("BEREIT FÜRS VOTING", `Hoi ${identity.actor}.`, "Warte, bis die Spielleitung die erste Runde startet.");
    return;
  }
  if (round.phase !== "voting") {
    screen.innerHTML = hero("ABSTIMMUNG GESCHLOSSEN", `${round.target} ist dran.`, "Schau auf den grossen Bildschirm. Die Auflösung läuft dort.");
    return;
  }
  const self = round.target === identity.actor;
  const submission = JSON.parse(sessionStorage.getItem(submissionKey));
  const entries = submission?.actor === identity.actor && submission.roundId === round.id ? submission.entries : null;
  screen.innerHTML = hero(self ? "SELBSTBEWERTUNG" : "DEIN STIMMZETTEL", self ? "Jetzt bist du dran." : `Bewerte ${round.target}.`,
    `${round.hasVoted ? "Für diesen Namen ist eine Bewertung gespeichert. Änderungen sind bis zur Auflösung möglich. " : ""}1 ist die tiefste Note, 6 die höchste. Deine Antworten bleiben bis zur Auflösung geheim.`) + votingForm(round.hasVoted, entries);
  entries?.forEach(({ comment }, i) => { screen.querySelector(`#comment-${i}`).value = comment; });
  screen.querySelector("#ballot").addEventListener("submit", (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const entries = categories.map((_, i) => ({ score: Number(values.get(`score-${i}`)), comment: values.get(`comment-${i}`).trim() }));
    if (entries.some(({ comment }) => !comment)) {
      message("Bitte schreibe zu jeder Kategorie einen Kommentar.", true);
      return;
    }
    void mutate("vote", { roundId: round.id, entries }, "Deine Bewertung wurde gespeichert.");
  });
}

function showComments(round) {
  const body = document.querySelector("#comments-body");
  body.replaceChildren(...categories.map((name, i) => {
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    heading.textContent = name;
    const self = document.createElement("p");
    self.textContent = `Selbst: ${round.self[i].comment}`;
    section.append(heading, self);
    if (round.group) {
      const label = document.createElement("p");
      label.textContent = "Kommentare aus der Runde";
      const list = document.createElement("ul");
      for (const comment of round.group[i].comments) {
        const item = document.createElement("li");
        item.textContent = comment;
        list.append(item);
      }
      section.append(label, list);
    }
    return section;
  }));
  dialog.showModal();
}

async function exportResults() {
  if (busy) return;
  setBusy(true);
  try {
    const data = await request("export");
    if (!data.results.length) {
      message("Es gibt noch keine abgeschlossenen Runden zum Exportieren.", true);
      return;
    }
    printResults(data.results);
    message();
  } catch (error) {
    if (error.status === 401) signOut();
    message(error.message, true);
  } finally {
    setBusy(false);
  }
}

function printResults(results) {
  const report = document.createElement("div");
  report.className = "report";
  const title = document.createElement("h1");
  title.textContent = "Weihnachtsvoting · Ergebnisse";
  report.append(title);
  const actions = document.createElement("div");
  actions.className = "report-actions";
  actions.innerHTML = '<button class="primary" id="print-results">Als PDF drucken</button> <button class="quiet" id="back-to-results">Zurück zur Regie</button>';
  report.append(actions);

  for (const result of results) {
    const section = document.createElement("article");
    section.className = "export-result";
    const heading = document.createElement("h2");
    heading.textContent = result.target;
    const chart = document.createElement("div");
    chart.className = "panel chart";
    chart.innerHTML = radar(categories, result.self, result.group);
    const comments = document.createElement("div");
    comments.className = "export-comments";
    for (const [index, category] of categories.entries()) {
      const categorySection = document.createElement("section");
      categorySection.className = "export-category";
      const categoryHeading = document.createElement("h3");
      categoryHeading.textContent = category;
      const self = document.createElement("p");
      self.textContent = `Selbst: ${result.self[index].comment}`;
      const groupLabel = document.createElement("p");
      groupLabel.textContent = "Kommentare aus der Runde";
      const list = document.createElement("ul");
      for (const comment of result.group[index].comments) {
        const item = document.createElement("li");
        item.textContent = comment;
        list.append(item);
      }
      categorySection.append(categoryHeading, self, groupLabel, list);
      comments.append(categorySection);
    }
    section.append(heading, chart, comments);
    report.append(section);
  }

  screen.classList.add("export-report");
  screen.replaceChildren(report);
  document.body.classList.add("printing");
  screen.querySelector("#print-results").addEventListener("click", () => window.print());
  screen.querySelector("#back-to-results").addEventListener("click", () => {
    renderedRound = "";
    render();
  });
}

function startForm() {
  return `<form id="start" class="controls"><div><label for="target">Wer ist als Nächstes dran?</label>
    <select name="target" id="target" required><option value="">Person auswählen</option>${options()}</select></div>
    <button class="primary">Voting starten</button></form>`;
}

function projector(round) {
  if (!round) {
    screen.innerHTML = hero("SPIELLEITUNG · PROJEKTOR", "Bühne frei.", "Die Jungs stimmen auf ihren Handys ab. Die Auflösung erscheint hier.") + startForm();
  } else if (round.phase === "voting") {
    const ready = round.received === round.total;
    screen.innerHTML = hero("LIVE · ABSTIMMUNG", round.target, "Die Runde stimmt ab. Bis zur Auflösung bleiben die Bewertungen geheim.") +
      `<div class="panel progress"><strong>${round.received} / ${round.total}</strong><p>Bewertungen eingegangen</p>
        <progress value="${round.received}" max="${round.total}" aria-label="Eingegangene Bewertungen"></progress></div>
        <div class="controls"><button id="reveal" class="primary" data-ready="${ready}" ${ready ? "" : "disabled"}>Selbstbewertung zeigen</button></div>`;
  } else {
    screen.innerHTML = `<div class="results">
      <div class="result-meta">${hero(round.group ? "02 / 02 · GRUPPE" : "01 / 02 · SELBST", round.target,
        round.group ? "So sieht dich die Runde." : "So siehst du dich selbst.")}
        <ul class="legend"><li><span></span>Selbstbewertung</li>${round.group ? "<li><span></span>Gruppenschnitt</li>" : ""}</ul>
        <button id="open-comments" class="quiet">Kommentare öffnen</button>
        ${round.group ? `${startForm()}<div class="controls"><button id="export-results" class="quiet">Alle Ergebnisse als PDF exportieren</button></div>` : '<div class="controls"><button id="reveal" class="primary">Gruppenschnitt zeigen</button></div>'}
      </div>
      <div class="panel chart">${radar(categories, round.self, round.group)}</div></div>`;
    screen.querySelector("#open-comments").addEventListener("click", () => showComments(round));
    screen.querySelector("#export-results")?.addEventListener("click", exportResults);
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
  const key = `${round?.id}:${round?.phase}:${admin ? round?.received : ""}`;
  if (renderedRound === key) return;
  document.body.classList.remove("printing");
  screen.classList.remove("export-report");
  renderedRound = key;
  if (admin) projector(round);
  else player(round);
}

logout.addEventListener("click", signOut);
login();
const stored = sessionStorage.getItem(storageKey);
if (stored && config?.apiUrl) await signIn(JSON.parse(stored));
setInterval(sync, 3000);
document.addEventListener("visibilitychange", sync);

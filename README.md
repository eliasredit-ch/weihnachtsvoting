# Weihnachtsvoting

Acht Personen, sechs Kategorien und eine gemeinsame Auflösung. Die Teilnehmenden stimmen auf dem Handy ab, die Spielleitung öffnet `admin.html` am Laptop und teilt diese Ansicht auf dem Projektor. Elias stimmt wie alle anderen als Teilnehmer ab.

1. Auf dem Handy Namen wählen, persönlichen Code eingeben und warten, bis die Spielleitung eine Person auswählt.
2. Jede Person vergibt pro Kategorie eine Note von 1 bis 6 und schreibt einen Kommentar. Wer gerade bewertet wird, füllt denselben Stimmzettel für sich selbst aus. Änderungen sind bis zur Auflösung möglich.
3. Sobald alle acht Stimmen da sind, zeigt die Spielleitung zuerst die Selbstbewertung und danach den Schnitt der sieben anderen im Spinnendiagramm. Der Kommentar-Dialog zeigt nur Beiträge der jeweils freigegebenen Stufe. Die Gruppenkommentare erscheinen ohne Namen, ausser jemand nennt sich im Freitext selbst.

## Einmalig einrichten

**Firebase:** Verwende ein eigenes Firebase-Projekt für das Voting, da `firestore.rules` sämtliche direkten Client-Zugriffe sperrt. Für Cloud Functions wird der Blaze-Tarif mit hinterlegter Zahlungsmethode benötigt. Erstelle in der Firebase-Konsole eine Firestore-Datenbank im Native-Modus und idealerweise an einem europäischen Standort. Installiere Node.js 22 und die [Firebase CLI](https://firebase.google.com/docs/cli). Führe im Repo-Ordner aus:

```powershell
firebase login
npm --prefix functions install
node scripts/invites.cjs
firebase functions:secrets:set VOTING_INVITES --data-file invites.local.json --project DEINE-PROJEKT-ID
firebase deploy --only firestore:rules,functions --project DEINE-PROJEKT-ID
```

`invites.local.json` wird nicht eingecheckt. Teile jeder Person nur ihren eigenen Code und behalte den separaten `Admin`-Code bei dir. Codes nie in eine öffentliche Nachricht oder in die URL schreiben. Falls ein Code offengelegt wurde, ersetze ihn in der lokalen Datei, aktualisiere das Firebase-Secret und deploye die Function erneut. Der Generator überschreibt keine bestehenden Codes.

**GitHub Pages:** Unter **Settings → Pages → Build and deployment** `GitHub Actions` als Quelle wählen. Die beim Firebase-Deploy ausgegebene HTTPS-URL der Function `voting` in **Settings → Secrets and variables → Actions → Variables** als `VOTING_API_URL` speichern. Danach den Workflow **GitHub Pages** über **Actions → Run workflow** starten. Die URL der Function ist öffentlich; die neun Codes sind es nicht. Ohne veröffentlichte Backend-URL zeigt Pages den Einstieg, nimmt aber keine Stimmen an.

Teile die Pages-Startseite mit der Gruppe. Für den Projektor öffnest du dieselbe URL mit `/admin.html` am Ende des Repo-Pfads. Die App fragt alle drei Sekunden nach dem aktuellen Stand. Lade vor dem Abend beide Ansichten und melde dich auf unterschiedlichen Geräten an.

## Daten

Stimmen und Kommentare liegen in Firestore und sind nicht Bestandteil von GitHub Pages. Vor der jeweiligen Auflösung liefert die API keine fremden Bewertungen aus, auch nicht an die Spielleitung. Nach der Auflösung sieht nur die Projektoransicht die Ergebnisse; die Spielleitung kann dabei keine individuellen Noten anderer Teilnehmer auslesen. Personen mit Zugriff auf das Firebase-Projekt können die gespeicherten Stimmen unabhängig von der Spielphase einsehen.

Beim Start einer neuen Runde archiviert das Backend die vorherige Runde unter `voting/current/archive`. Für einen neuen Anlass kannst du das Dokument `voting/current` **inklusive der Unterkollektion `archive`** in der Firebase-Konsole vollständig löschen und neue Codes setzen. Dabei gehen die alten Bewertungen unwiderruflich verloren.

Die Regeln für Abstimmung und Auflösung lassen sich mit `node --test functions/voting.test.js` prüfen.

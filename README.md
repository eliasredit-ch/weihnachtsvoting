# Brüetsche Wiehnachtsesse 2026

Acht Personen, sechs Kategorien und eine gemeinsame Auflösung. Die Teilnehmenden stimmen auf dem Handy ab, die Spielleitung öffnet `admin.html` am Laptop und teilt diese Ansicht auf dem Projektor. Elias stimmt wie alle anderen als Teilnehmer ab.

1. Auf dem Handy den eigenen Namen wählen, den gemeinsamen Gruppencode eingeben und warten, bis die Spielleitung eine Person auswählt.
2. Jede Person vergibt pro Kategorie eine Note von 1 bis 6. Kommentare sind freiwillig. Wer gerade bewertet wird, füllt denselben Stimmzettel für sich selbst aus. Nach dem Absenden erscheint ein Wartescreen, bis die Spielleitung die nächste Runde startet.
3. Neben dem Stimmenzähler erscheint das Foto der bewerteten Person. Die Spielleitung kann auf alle acht Stimmen warten oder ab einer beliebigen Stimme «Vorzeitig abschliessen» wählen und bestätigen. Danach sind keine weiteren Stimmen möglich. Das Spinnendiagramm zeigt zuerst die Selbstbewertung und danach den Schnitt der abgegebenen Fremdbewertungen. Liegt nur eine der beiden Bewertungen vor, erscheint direkt dieses Ergebnis. Der Kommentar-Dialog zeigt zu jeder Kategorie die bereits freigegebenen Noten und Kommentare. Bei jedem Kommentar steht der beim Anmelden gewählte Name.
4. Nach dem Gruppenschnitt gelangt die Spielleitung über «Zurück zur Admin-Startseite» zur Auswahl der nächsten Person. Ein Klick auf eine mit «✓ Bewertet» markierte Person öffnet ihr letztes Ergebnis mit Diagramm und Kommentaren, ohne eine Abstimmung zu starten.

Bis zur Auflösung kann die Spielleitung neben dem Stimmenzähler «Livevoting abbrechen» wählen. Nach der Bestätigung werden nur die Stimmen und Kommentare der laufenden Runde gelöscht. Frühere Ergebnisse bleiben erhalten. Die Person kann erneut ausgewählt werden.

**PDF-Export:** In der angemeldeten Admin-Ansicht «Alle als PDF exportieren» anklicken und im Druckdialog «Als PDF speichern» wählen. Das gemeinsame Dokument enthält pro Person das letzte abgeschlossene Ergebnis mit Foto, Spinnendiagramm, Noten und namentlichen Kommentaren. Laufende Runden sind nicht enthalten. Das PDF nur mit dem vorgesehenen Personenkreis teilen.

## Einmalig einrichten

**Firebase:** Erstelle in der [Firebase-Konsole](https://console.firebase.google.com/) ein eigenes Projekt für das Voting. Google Analytics und die Registrierung einer Firebase-Web-App sind nicht nötig. Aktiviere den Blaze-Tarif mit einer Zahlungsmethode für Cloud Functions und lege unter **Firestore Database** die Standarddatenbank (`(default)`) im Native-Modus an, idealerweise an einem europäischen Standort. Wähle den Produktionsmodus, damit die Datenbank nicht öffentlich ist. Das Deployment übernimmt die Regeln aus `firestore.rules`, die sämtliche direkten Client-Zugriffe sperren. Installiere Node.js 22 und führe im Repo-Ordner in PowerShell aus (`DEINE-PROJEKT-ID` jeweils durch die Projekt-ID in der Firebase-Konsole ersetzen):

```powershell
npm install -g firebase-tools
firebase login
npm --prefix functions install
node scripts/invites.cjs
firebase functions:secrets:set VOTING_INVITES --data-file invites.local.json --project DEINE-PROJEKT-ID
firebase deploy --only firestore:rules,functions --project DEINE-PROJEKT-ID
```

`invites.local.json` wird nicht eingecheckt. Sie enthält einen sechsstelligen Gruppencode und einen separaten sechsstelligen `Admin`-Code. Teile den Wert `Gruppe` privat mit allen Teilnehmenden und behalte den `Admin`-Code für die Regie. Wer den Gruppencode kennt, kann jeden Teilnehmernamen wählen und unter diesem Namen abstimmen oder eine Stimme überschreiben, aber keine gespeicherten Stimmen auslesen. Codes nie in eine öffentliche Nachricht oder in die URL schreiben. Falls ein Code offengelegt wurde, ersetze ihn in der lokalen Datei, aktualisiere das Firebase-Secret und deploye die Function erneut. Hast du noch eine Datei mit Einzelcodes, benenne sie ausserhalb des Repos um und generiere die neue Datei. Der Generator überschreibt bestehende Codes nur mit `node scripts/invites.cjs --force`.

**GitHub Pages:** Unter **Settings → Pages → Build and deployment** `GitHub Actions` als Quelle wählen, falls noch nicht gesetzt. Die beim Firebase-Deploy ausgegebene HTTPS-URL der Function `voting` in **Settings → Secrets and variables → Actions → Variables** als `VOTING_API_URL` speichern. Danach den Workflow **GitHub Pages** über **Actions → Run workflow** starten. Die URL der Function ist öffentlich; die beiden Codes sind es nicht. Ohne veröffentlichte Backend-URL zeigt Pages den Einstieg, nimmt aber keine Stimmen an.

Teile die Pages-Startseite mit der Gruppe. Für den Projektor öffnest du dieselbe URL mit `/admin.html` am Ende des Repo-Pfads. Die App fragt alle drei Sekunden nach dem aktuellen Stand. Lade vor dem Abend beide Ansichten und melde dich auf unterschiedlichen Geräten an.

## Daten

Stimmen und Kommentare liegen in Firestore und sind nicht Bestandteil von GitHub Pages. Die API liefert den Teilnehmenden keine einzelnen Stimmzettel, auch nicht für den gewählten Namen. Die Spielleitung sieht zunächst nur die Anzahl eingegangener Stimmen, danach die Selbstbewertung und den Gruppenschnitt mit namentlichen Kommentaren. Die Einzelnoten der anderen bleiben verborgen. Personen mit Zugriff auf das Firebase-Projekt können die gespeicherten Stimmen unabhängig von der Spielphase einsehen.

Beim Start einer neuen Runde archiviert das Backend die vorherige Runde unter `voting/current/archive`. Für einen neuen Anlass kannst du das Dokument `voting/current` **inklusive der Unterkollektion `archive`** in der Firebase-Konsole vollständig löschen und neue Codes setzen. Dabei gehen die alten Bewertungen unwiderruflich verloren.

Die Regeln für Abstimmung und Auflösung lassen sich mit `node --test functions/voting.test.js` prüfen.

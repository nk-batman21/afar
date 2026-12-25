# Die Handy-App

<sub>[English](../phone-app.md) · [Tiếng Việt](../vi/phone-app.md) · [简体中文](../zh-CN/phone-app.md) · [日本語](../ja/phone-app.md) · [한국어](../ko/phone-app.md) · [Español](../es/phone-app.md) · [Português (Brasil)](../pt-BR/phone-app.md) · **Deutsch** · [Français](../fr/phone-app.md)</sub>

Afar läuft im Browser auf deinem Handy, Tablet oder Computer. Scanne den Kopplungs-QR-Code, um die App zu öffnen. Du kannst sie zum Home-Bildschirm hinzufügen und brauchst nichts aus einem App-Store zu installieren. Die Screenshots zeigen den Demomodus mit Beispieldaten.

## Startseite: Alle Sitzungen auf dem Computer

<img src="../media/screens/phone-home.webp" width="300" alt="Startseite für DEV-LAPTOP mit Computerauswahl und Filter „Alle Projekte“. Unter „Braucht dich“ warten zwei Sitzungen auf eine Antwort. Es folgen die zuletzt genutzten Sitzungen mit ihrer Umgebung, die Projekte und ein Feld für eine neue Sitzung in site.">

- Unter **Braucht dich** stehen ganz oben Sitzungen, die auf eine Freigabe oder Antwort warten.
- **Zuletzt** zeigt laufende und kürzlich verwendete Sitzungen mit ihrer Umgebung (Terminal, Desktop, VS Code) und ihrem Konto.
- Hast du mehrere Computer gekoppelt, wechselst du oben zwischen ihnen. Mit **Alle Projekte** grenzt du die Liste auf die gewünschten Projekte ein.
- Zum Aktualisieren ziehst du die Liste ganz oben nach unten. Lass los, sobald sich der Ring um den ausgewählten Computer schließt. Ziehst du nur kurz, springt die Liste zurück.
- Halte eine Sitzung gedrückt, um sie anzuheften, umzubenennen, zu archivieren oder zu löschen. Angeheftete Sitzungen sind nur auf dem Gerät markiert, auf dem du sie angeheftet hast. Eine gerade beschäftigte Sitzung lässt sich nicht löschen. Ist die Unterhaltung noch in einem Claude-Code-Prozess geöffnet, beende sie zuerst am Computer. Gelöschte Sitzungen erscheinen auch nach dem Neuladen weder in der Liste noch in der Suche.
- Das Archiv gibt es nur für Claude-Desktop-Sitzungen. Vor dem Archivieren oder Löschen fragt Claude Desktop am Computer nach. Das Handy wartet auf die Antwort. Unter **Archiviert** auf der Startseite kannst du archivierte Desktop-Sitzungen mit **Wiederherstellen** zurückholen. Wenn du die Claude-Desktop-Sitzung löschst, in der Afar selbst läuft, archiviert Desktop sie stattdessen. Desktop kann die Sitzung, von der die Anfrage ausgeht, nicht löschen.

<img src="../media/screens/phone-home-dark.webp" width="300" alt="Dieselbe Startseite im dunklen Design.">

Für das helle oder dunkle Design übernimmt die App die Einstellung deines Handys.

## Eine Sitzung live verfolgen

<img src="../media/screens/phone-thread.webp" width="300" alt="Die Checkout-Sitzung zeigt eine Codeänderung, eine ausgeführte Migration und Claudes laufende Antwort. Zwei von vier Punkten der Checkliste sind erledigt. Am Eingabefeld stehen Opus 5.5, Hoch und Manuell.">

Du siehst Claudes Antworten schon beim Schreiben. Jeder Tool-Schritt zeigt, was er ausgeführt hat. Tippe ihn an, um die Details zu öffnen. Bei Dateiänderungen siehst du den Diff, auf der Checkliste den Fortschritt. Auch Claudes Gedankengang lässt sich aufklappen. Codeblöcke und Tabellen erscheinen wie auf dem Computer.

- **Ältere Nachrichten** werden beim Hochscrollen nachgeladen, bis zu 100 auf einmal. Das gilt auch für geschlossene Unterhaltungen. Deine Leseposition bleibt erhalten.
- **Unterhaltung neu laden:** Scrolle bis zur neuesten Nachricht. Ziehe von dort aus weit nach oben, über das Ende hinaus. Eine kurze Bewegung am Eingabefeld löst kein Neuladen aus.
- **Antwort anhören:** Tippe auf den Lautsprecher unter einer Antwort, um sie in ihrer Sprache vorlesen zu lassen, und noch einmal, um zu stoppen. Codeblöcke werden ausgelassen. Afar nutzt nur Stimmen, die auf dem Handy gespeichert sind, der Text wird also nirgendwohin gesendet.
- **Fehler und abgelehnte Anfragen.** Endet ein Durchgang mit einem API-Fehler, erscheint die rote Fehlerzeile von Claude Code mit Fehlerart, HTTP-Status und den von Claude Code gelieferten Details. Wenn sich das Problem von selbst lösen könnte, steht ein Hinweis dabei. Bei einer abgelehnten Anfrage siehst du Begründung und Kategorie. Dieselbe Meldung erscheint in der Benachrichtigung. Die Fehlerzeilen siehst du nur live. Sie werden nicht erneut angezeigt, wenn du die Unterhaltung später lädst.
- **Eingeblendete Ansichten** schließt du wie unter iOS mit einem Wisch nach unten. Setze am Griff, am Titel oder an einer Stelle an, die nicht scrollt.

## Freigaben

<img src="../media/screens/phone-approve.webp" width="300" alt="Das Handy fragt nach der Freigabe für npm run migrate:dev in ~/code/shop-api. Yes erlaubt diese Ausführung. Halten der zweiten Option erlaubt künftige migrate:dev-Befehle in diesem Projekt. No lehnt ab.">

Wenn Claude ein Tool nutzen möchte, siehst du auf dem Handy die Antworten der Abfrage von Claude Code, im selben Wortlaut und in derselben Reihenfolge:

- **Yes** erlaubt diesen einen Aufruf. Tippe einmal darauf.
- **Yes, and don't ask again for ...** erscheint, wenn Claude Code eine Regel für die Anfrage vorschlägt. Die Auswahl übernimmt genau diese Regel. Soll sie in den Einstellungen von Claude Code dauerhaft für dieses oder alle Projekte gespeichert werden, musst du die Zeile kurz gedrückt halten. So wird sie nicht versehentlich durch ein Antippen gespeichert. Für eine Regel, die nur in dieser Sitzung gilt, genügt ein Tippen.
- **No, and tell Claude what to do differently** öffnet ein Feld für eine Anmerkung. Möchtest du einfach ablehnen, sende die Antwort ohne Text.

Hat ein Tool keine eigene Ansicht, etwa ein MCP-Tool, erscheint seine Eingabe unter seinem Namen. Wird eine Datei überschrieben, die der Computer wegen ihrer Größe oder eines Lesefehlers nicht vergleichen kann, steht das beim Eintrag. Sie wird nicht als neue Datei angezeigt. Bei einem Plan kannst du auf dem Handy **Yes, manually approve edits** oder **Tell Claude what to change** wählen. Für weitere Optionen antworte am Computer auf die Abfrage von Claude Code.

Die Abfrage ist gleichzeitig am Computer sichtbar. Die erste Antwort zählt. Bricht die Verbindung zum Handy ab, bleibt die Abfrage am Computer offen. Es wird nichts freigegeben.

## Fragen von Claude

<img src="../media/screens/phone-question.webp" width="300" alt="Der vorsichtige Modus fragt, ob Claude pay.example.net im Profil Personal öffnen darf. Die Freigabe für diese Sitzung ist ausgewählt. Weitere Optionen erlauben example.net dauerhaft, lehnen vorerst ab oder lassen eine andere Antwort zu. „Antwort senden“ bestätigt die Auswahl.">

Wenn Claude eine Frage mit mehreren Antwortmöglichkeiten stellt, wähle eine davon. Mit **Anderes** kannst du eine eigene Antwort schreiben. Tippe zum Bestätigen auf **Antwort senden**.

## Prompts, Fotos und Dateien

<img src="../media/screens/phone-composer.webp" width="300" alt="Plus-Menü über dem Eingabefeld mit „Foto hinzufügen“, „Datei hinzufügen“ (Speicherort uploads/ im Projektordner) und „Slash-Befehle“.">
<img src="../media/screens/phone-slash.webp" width="300" alt="Die Eingabe /rev grenzt das Befehlsmenü auf /review und den Projektbefehl /deploy-preview ein.">

- Gib eine Nachricht ein und sende sie ab. Sie erscheint auch in der Sitzung am Computer.
- Mit **+** hängst du Fotos von der Kamera oder aus der Mediathek und beliebige Dateien bis 25 MB an. Die Dateien werden nach Tag sortiert unter `uploads/` im Projektordner gespeichert.
- Tippe `/` für Slash-Befehle. Das Menü enthält die am Handy nutzbaren integrierten Befehle, deine eigenen Befehle und Skills sowie die des Projekts. Befehle wie `/usage` (auch `/cost`, `/stats`), `/skill-doctor` und `/release-notes` öffnen im Terminal einen Bereich, der auf Tastatureingaben wartet. Sie fehlen im Menü, weil das Handy ihn nicht schließen könnte. Die Nutzung siehst du in den Sitzungsoptionen. `/plan` ohne weiteren Text schaltet wie das Modusmenü in den Planmodus.
- Für längere Nachrichten kannst du das Eingabefeld vergrößern. Ziehe am Griff an der oberen Kante oder tippe darauf. Ziehe ihn wieder nach unten, tippe erneut oder sende die Nachricht, um das Feld zu verkleinern.
- Sendest du eine Nachricht, während Claude arbeitet, kommt sie wie eine Eingabe im Terminal in die Warteschlange. Ab Claude Code 2.1.335 geht sie sofort an Claude Code. Claude liest sie nach dem aktuellen Schritt. Bei älteren Versionen hält der Computer die Nachricht zurück, bis der Durchgang beendet ist. **Jetzt senden** stoppt den aktuellen Schritt, damit deine Nachricht als Nächstes ankommt.
- **Bearbeiten** und **Entfernen** stehen nur zur Verfügung, solange der Computer die Nachricht noch zurückhält. Claude Code kann eine übernommene Nachricht nicht zurückgeben. Nach **Entfernen** steht dort **Wird entfernt**, bis der Computer bestätigt. Ist es dafür zu spät, steht an der Nachricht, dass Claude Code sie bereits hat.
- Mit **Aktuelle Antwort stoppen** beendest du den laufenden Durchgang wie mit Esc im Terminal. Damit beendest du auch einen Shell-Befehl, der durch Esc im Hintergrund weiterlaufen würde. Befehle, die Claude ausdrücklich im Hintergrund gestartet hat, laufen weiter. Du kannst sie unter [Agenten](#agenten) stoppen.

## Modell, Aufwand und Berechtigungsmodus

<img src="../media/screens/phone-session-sheet.webp" width="300" alt="Die Sitzung für die Versionshinweise 0.4 nutzt Opus 5.5, den Modus Manuell und den Aufwand Hoch. Der Schnellmodus ist Unbekannt. Der Kontext ist zu 42 % genutzt, das 5-Stunden-Limit zu 83 % und das Wochenlimit zu 31 %. Unter den Balken stehen die nächsten Rücksetzzeiten.">
<img src="../media/screens/phone-model.webp" width="300" alt="Das Modellmenü zeigt „Standard (empfohlen)“ mit Opus 5.5, einen Haken bei Opus 5.5, außerdem Fable 5.2, Sonnet 5.5 und Haiku 5.5. Unter „Weitere Modelle“ stehen Opus 5.5 1M und Opus im Planmodus.">

Tippe auf die Anzeige über dem Eingabefeld, zum Beispiel **Opus 5.5 · Hoch · Manuell**. In den Sitzungsoptionen findest du:

- **Modell** mit derselben Liste wie bei `/model` in Claude Code: **Standard (empfohlen)**, die aktuellen Modellversionen und **Weitere Modelle**.
- **Aufwand** und **Schnellmodus**, falls das Modell sie unterstützt. Nach einem Modellwechsel bleibt die Aufwandsstufe zunächst leer. Erst beim nächsten Schritt meldet die Sitzung, welche Stufe Claude Code tatsächlich verwendet.
- **Berechtigungsmodus.** Das Handy bietet die Modi an, die der Computer in dieser Sitzung zulässt. In Claude Desktop (Claude Code ab 2.1.335) kannst du jeden von Desktop angebotenen Modus wählen. Ein Wechsel in einen Modus mit weniger Rückfragen wird zunächst auf dem Handy bestätigt, per Bildschirmsperre oder Gedrückthalten. Erst nach der Freigabe am Computer tritt er in Kraft. Eine laufende Terminal-Sitzung kannst du vom Handy aus nur auf **Planen** umstellen. Für die übrigen Modi stellt Claude Code Plugins keine Umschaltfunktion zur Verfügung.
- **Schnellmodus** zeigt **Unbekannt**, wenn der Computer die Einstellung nicht auslesen kann.
- Kontextnutzung und alle vom Computer gemeldeten Tariflimits. Die Bezeichnungen entsprechen Claudes Nutzungsübersicht, etwa **5 Stunden**, **Diese Woche** oder **Ausgabenlimit**. Jedes Limit hat einen eigenen Balken mit Rücksetzzeit: für heute die Uhrzeit, sonst den Wochentag. Hat ein Konto nur ein Wochenlimit, erscheint nur dieses. Erreicht eine Sitzung ein Limit, nennt sie das Limit und den Zeitpunkt der Rücksetzung.
- **Bildschirm anlassen**, **Slash-Befehle**, **Auf anderem Konto fortsetzen** ([Konten](accounts.md)) und **Auf Geräten ausblenden**.

## Neue Sitzungen

<img src="../media/screens/phone-new-session.webp" width="300" alt="Startordner auf DEV-LAPTOP wählen: „Ordner auf DEV-LAPTOP wählen“, „Neuer Ordner“ und die Projekte site, dev, shop-api, tools, garden und sketchbook mit ihren Pfaden.">

Tippe auf der Startseite unten ins Eingabefeld. Unter **Neue Sitzung** siehst du gleich Ordner, Modell und Berechtigungsmodus. Tippe auf den Ordnernamen, um ein anderes Projekt zu wählen, die Ordner des Computers zu durchsuchen oder einen neuen Ordner anzulegen. Sind Claude Desktop und ein Terminal verfügbar, wählst du die Umgebung für die neue Sitzung. Wenn Claude Code dem Ordner noch nicht vertraut, fragt es zuerst nach. Du kannst auch eine am Computer geschlossene Unterhaltung fortsetzen.

- **Fotos und Dateien**, die du mit **+** anhängst, werden gleich mit der ersten Nachricht gesendet. Wie bei späteren Nachrichten speichert Afar sie im Ordner der neuen Sitzung.
- **Ordner, in denen Afar ausgeschaltet ist.** Startest du eine Terminal-Sitzung in einem Ordner, in dem Afar nicht aktiviert ist, wird es über die Claude-Code-Option `--settings` nur für diese Sitzung aktiviert. Dabei schreibt Afar keine Einstellungsdatei. Claude Desktop kennt keine solche Option pro Sitzung. Dort lehnt Afar den Start mit Angabe des Grundes ab. Das gilt auch bei einem Ordner, dessen eigene Einstellungen Afar ausdrücklich deaktivieren.
- **Berechtigungsmodus.** Namen und Reihenfolge entsprechen dem Menü in Claude Desktop. **Auto (Empfohlen)** steht dort, wo der Computer diese Empfehlung gibt. **Manuell** ist der Standardmodus von Claude Code. Kann der Computer einen Modus von hier aus nicht starten, ist er ausgegraut. Der Grund steht dabei. Für Terminal-Sitzungen erscheinen **Auto** und **Berechtigungen umgehen**, sobald du sie einmal in Claude Code am Computer akzeptiert hast. Claude Desktop startet vom Handy aus höchstens in dem Modus, in dem die Sitzung mit Afar läuft. **Nicht fragen** steht für einen solchen Start nie zur Verfügung.

## Agenten

<img src="../media/screens/phone-agents.webp" width="300" alt="Über einer Sitzung steht „3 Agenten arbeiten“. Die Ansicht „Agenten“ zeigt drei Aufgaben: Checkout-Tests ausführen, Code für die Rundung suchen und API-Dokumentation prüfen. Bei jeder stehen Typ und Laufzeit, bei der letzten auch „Im Hintergrund“.">

Wenn Claude Unteragenten einsetzt, zeigt eine Leiste oben in der Sitzung, wie viele gerade arbeiten. Tippe darauf, um jeden Agenten einschließlich der Hintergrundagenten zu sehen und seine Arbeitsschritte zu öffnen.

Dieselbe Ansicht listet Befehle und Monitore auf, die im Hintergrund laufen. Öffne einen Eintrag, um die letzten Zeilen der Ausgabe zu lesen. Mit **Aktualisieren** lädst du weitere Ausgaben, mit **Stoppen** beendest du den Vorgang. Dabei gelten die Berechtigungsregeln von Claude Code. Lehnt eine Regel den Stopp ab oder liegt keine Ausgabe vor, zeigt das Handy einen Hinweis. Läuft in einer sonst untätigen Sitzung noch ein Agent oder ein Hintergrundbefehl, steht das auf der Startseite in einer zweiten Zeile unter dem Sitzungstitel.

## Dateien

<img src="../media/screens/phone-files.webp" width="300" alt="Die Ansicht „Dateien“ listet unter „Von Claude geändert“ README.md und src/cart.ts auf. Unter „Alle Dateien“ folgen die Ordner docs und src, das Feld „Nach Namen suchen“ und der Hinweis, dass gesendete Dateien nach Tag sortiert in uploads/ liegen.">

Das Ordnersymbol oben in der Sitzung öffnet **Dateien**. Zuerst siehst du die von Claude geänderten Dateien, darunter den gesamten Projektordner mit einer Suche nach Dateinamen.

## Chrome in einer Sitzung

<img src="../media/screens/phone-chrome.webp" width="300" alt="Claude meldet die Nutzung des Chrome-Profils Work. Die aufgeklappten Schritte zeigen die geöffnete Preisseite, Screenshots der Monats- und Jahrespreise und den Klick auf die Jahresansicht.">

Wenn [Chrome verbunden](chrome.md) ist, siehst du alle Browserschritte und Screenshots in der Sitzung.

## Im Desktop-Browser

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../media/screens/desktop-dark.webp">
  <img src="../media/screens/desktop-light.webp" width="100%" alt="Desktop-Ansicht mit „Neue Sitzung“, „Sitzungen suchen“ (Strg K) und nach Projekt gruppierten Sitzungen links. In der offenen Sitzung wartet ein Befehl auf Freigabe. Eine Zahl wählt die Antwort, die Eingabetaste bestätigt. Rechts unter „Umgebung“ stehen „Dieser Computer“, „Kontext und Limits“, „Checkliste“, „Ergebnisse“ und „Sitzung“.">
</picture>

Auf einem breiten Bildschirm teilt sich die App so auf:

- Links stehen in der **Seitenleiste** deine Sitzungen nach Projekt gruppiert, außerdem **Neue Sitzung** und **Sitzungen suchen** (Strg K).
- In der Mitte liegt die offene Sitzung. Wähle bei einer Freigabe mit einer Ziffer die Antwort und bestätige mit der Eingabetaste.
- Rechts findest du **Umgebung** mit Computer, Kontext und Limits, Checkliste, Ergebnissen und Sitzungsaktionen sowie **Dateien**.
- Zeige mit der Maus auf eine Sitzung und klicke auf **…**, um sie anzuheften, umzubenennen, zu archivieren oder zu löschen. Aktualisiere die Ansicht über die Schaltfläche oben oder mit Alt+R (⌥+R auf dem Mac).
- Das Kontomenü zeigt wie die Sitzungsoptionen jedes Tariflimit mit Balken und Rücksetztag an.

Kopple den Browser mit `/afar pair link` oder öffne den Link unter dem QR-Code im `/afar`-Bereich.

## Benachrichtigungen

Afar meldet sich, wenn Claude deine Entscheidung braucht oder fertig ist. Solange du am Computer arbeitest, bleibt das Handy still. Benachrichtigungen brauchen eine per HTTPS geöffnete App. Mit einem reinen HTTP-Relay funktionieren sie nicht. Auf dem iPhone sind iOS 16.4 oder neuer und die App vom Home-Bildschirm erforderlich. Auf dem Sperrbildschirm erscheint nur ein neutraler Text, bis du in den Einstellungen der App Details aktivierst.

## App-Sperre

Du kannst die App-Sperre direkt nach dem Koppeln oder später in den Einstellungen aktivieren. Wenn du Afar nach fünf Minuten Abwesenheit öffnest, fragt die App nach Face ID, Fingerabdruck oder Gerätecode.

## Sprache

Die App übernimmt die Sprache deines Handys. Du kannst in den Einstellungen auch eine andere wählen: English, Tiếng Việt, 简体中文, 日本語, 한국어, Español, Português (Brasil), Deutsch oder Français.

## Mehrere Computer und Geräte

Du kannst ein Handy mit mehreren Computern koppeln und auf der Startseite zwischen ihnen wechseln. Zum Hinzufügen tippst du in den Einstellungen der App auf **Weiteren Computer koppeln** und scannst den QR-Code aus `/afar` auf dem neuen Computer. Er erscheint in der App, die du schon nutzt, auch wenn er ein eigenes Relay und eine eigene Adresse hat. Auch mehrere Handys und Browser pro Computer sind möglich. Auf dem Computer siehst du für jedes Gerät, wann es zuletzt verbunden war. Du kannst die Kopplung auf beiden Seiten aufheben. Nach 30 Tagen ohne Nutzung wird das Gerät automatisch entfernt.

## Nicht mehr gekoppelt

Hat der Computer das Gerät entfernt oder wurde die Kopplung zurückgesetzt, zeigt die App **Nicht mehr gekoppelt** an. Tippe auf **Neu koppeln** und scanne einen neuen Code aus dem `/afar`-Bereich am Computer.

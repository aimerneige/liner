/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: 'Musikordner auswählen',
    hint: 'Liner liest die Musik darin und stellt sie als Alben ins Regal. Die Dateien bleiben, wo sie sind; nichts wird verschoben oder hochgeladen.',
    choose: 'Ordner auswählen',
    change: 'Ordner wechseln',
    changeHint: 'Cover, Liedtexte und alles andere bleiben erhalten und gehören im neuen Ordner wieder zu denselben Alben.',
  },
  start: {
    failed: 'Liner konnte nicht starten',
    failedHint: 'Ein neuer Versuch hilft oft. Wenn nicht, steht der Grund im Protokoll.',
    retry: 'Erneut versuchen',
    openLogs: 'Protokollordner öffnen',
    quit: 'Beenden',
    unsaved: 'Es gibt ungespeicherte Änderungen. Beim Schließen gehen sie verloren.',
    discard: 'Änderungen verwerfen',
    stay: 'Weiter bearbeiten',
  },
  about: {
    title: 'Über',
    versionHint: 'Bitte gib bei Fehlermeldungen diese Version an und füge das Protokoll bei.',
    data: 'Daten',
    dataHint: 'Cover, Liedtexte, Scans und mehr liegen in diesem Ordner und bleiben auch nach der Deinstallation erhalten. Zum Sichern Liner beenden und den ganzen Ordner kopieren.',
    openData: 'Datenordner öffnen',
    log: 'Protokoll',
    logHint: 'Hält fest, was Liner getan hat und warum etwas fehlgeschlagen ist.',
    openFailed: 'Der Ordner lässt sich nicht öffnen. Er liegt hier: {folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'Liner kann die Musikbibliothek nicht lesen; bitte Liner neu starten',
        navidromeUnreachable: 'Liner kann die Musikbibliothek nicht lesen; bitte Liner neu starten',
        navidromeMadeUpPaths: 'Die Musikdateien dieses Albums wurden nicht gefunden; bitte Liner neu starten und noch einmal versuchen',
      },
    },
    library: {
      empty: 'In diesem Ordner wurde noch keine Musik gefunden. Neue Musik erscheint hier von selbst.',
      issues: { explain: 'In ihren Tags fehlt das Album oder der Interpret, daher stehen sie vorerst unter „[Unknown Album]“ / „[Unknown Artist]“. Mit vollständigen Tags erscheinen sie in der Bibliothek.' },
      writeback: { done: '{count} Änderungen geschrieben; der Musikordner wird neu gelesen' },
    },
    lyrics: { panel: { sourceEmbedded: 'Liedtext aus der Musikdatei (nicht in Liner gespeichert)' } },
    packaging: {
      release: {
        keep: 'Alle Originale auf diesem Computer behalten',
        keepAgain: 'Originale auf diesem Computer vervollständigen',
        keepHint: 'Die Originale bleiben dauerhaft auf diesem Computer; beim Öffnen wird das Cover Art Archive nicht mehr gefragt. Standardmäßig wird nichts behalten.',
        kept: 'Auf diesem Computer gespeichert',
      },
      editor: {
        titles: { hint: 'Ein Lied kann Titel in mehreren Sprachen haben. Der mit Stern wird zuerst angezeigt, gesucht werden kann nach allen. Sie werden nur in Liner gespeichert; Musikdateien bleiben unverändert.' },
        meta: { hint: 'Leer lassen, um die Tags der Musikdateien zu verwenden. Änderungen werden nur in Liner gespeichert und verändern die Dateien nicht.' },
      },
    },
    settings: {
      llm: { privacy: 'Der Schlüssel bleibt auf diesem Computer und wird nicht mehr angezeigt. Beim Übersetzen sendet Liner den Liedtext Zeile für Zeile an diesen Endpunkt.' },
      server: {
        title: 'Onlinequellen',
        scanArchive: 'Scans auf diesem Computer archivieren',
        scanArchiveHint: 'Wenn aktiv, lassen sich Originale aus dem Cover Art Archive dauerhaft auf diesem Computer behalten. Standardmäßig werden sie nur beim Öffnen geladen und nicht behalten. Ausschalten blendet nur die Schaltflächen aus; archivierte Bilder bleiben.',
      },
      library: {
        intro: 'Cover, Verpackung, Liedtexte und mehr liegen in Liner und gehören zu Alben und Liedern. Nach einem Wechsel des Musikordners oder geänderten Tags verknüpft Liner Eindeutiges selbst; der Rest wird hier bestätigt.',
        allGood: 'Alle Daten gehören zu einem Album oder Lied im Musikordner.',
        missingHint: 'Das kommt von selbst zurück, sobald die Musik wieder im Ordner ist. Es lässt sich auch suchen und von Hand verknüpfen. Ohne Eingriff wird nichts gelöscht.',
        albumGone: 'Dieses Album ist nicht mehr im Musikordner. Es könnte sein:',
        albumGoneNoHint: 'Dieses Album ist nicht mehr im Musikordner.',
        errors: { noTarget: 'Die Auswahl ist nicht mehr im Musikordner' },
      },
    },
    tags: {
      save: { doneScan: '{count} Dateien geschrieben; der Musikordner wird neu gelesen' },
      status: { readOnly: 'Liner kann nicht in den Musikordner {folder} schreiben; bitte die Rechte des Ordners prüfen. Das Abspielen ist nicht betroffen.' },
      paths: { elsewhere: 'Einige Lieder wurden im Musikordner {folder} nicht gefunden. Ein Neustart von Liner hilft meistens.' },
      section: {
        intro: 'Die Tags in den Musikdateien bearbeiten. Liner ordnet Alben nach diesen Tags; Fehler (Zeichensalat, ein geteiltes Album, fehlender Albuminterpret) werden in den Dateien behoben.',
        rescan: 'Nach dem Schreiben liest Liner die geänderten Dateien von selbst neu.',
      },
    },
  },
} as const

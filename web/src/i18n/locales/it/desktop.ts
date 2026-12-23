/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: 'Scegli la cartella della musica',
    hint: 'Liner legge la musica che contiene e la dispone sullo scaffale per album. I file restano dove sono; nulla viene spostato o caricato online.',
    choose: 'Scegli cartella',
    change: 'Cambia cartella',
    changeHint: 'Copertine, testi e tutto il resto rimangono e si ricollegano agli stessi album nella nuova cartella.',
  },
  start: {
    failed: 'Impossibile avviare Liner',
    failedHint: 'Riprova. Se non basta, il motivo è nel registro.',
    retry: 'Riprova',
    openLogs: 'Apri la cartella dei registri',
    quit: 'Esci',
    unsaved: 'Ci sono modifiche non salvate che andranno perse alla chiusura.',
    discard: 'Scarta modifiche',
    stay: 'Continua a modificare',
  },
  about: {
    title: 'Informazioni',
    versionHint: 'Quando segnali un problema, indica questa versione e allega il registro.',
    data: 'Dati',
    dataHint: 'Copertine, testi, scansioni e altro sono conservati in questa cartella, anche dopo la disinstallazione. Per un backup, esci da Liner e copia l’intera cartella.',
    openData: 'Apri la cartella dei dati',
    log: 'Registro',
    logHint: 'Riporta che cosa ha fatto Liner e la causa degli errori.',
    openFailed: 'Impossibile aprire la cartella. Si trova qui: {folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'Liner non riesce a leggere la libreria musicale; riavvia Liner',
        navidromeUnreachable: 'Liner non riesce a leggere la libreria musicale; riavvia Liner',
        navidromeMadeUpPaths: 'I file di questo album non si trovano; riavvia Liner e riprova',
      },
    },
    library: {
      empty: 'In questa cartella non c’è ancora musica. Quella che aggiungi comparirà qui da sola.',
      issues: { explain: 'Nei loro tag manca l’album o l’artista, quindi per ora sono in "[Unknown Album]" / "[Unknown Artist]". Completando i tag compariranno nella libreria.' },
      writeback: { done: 'Scritte {count} modifiche; rilettura della cartella della musica in corso' },
    },
    lyrics: { panel: { sourceEmbedded: 'Testo contenuto nel file musicale (non salvato in Liner)' } },
    packaging: {
      release: {
        keep: 'Conserva tutti gli originali su questo computer',
        keepAgain: 'Completa gli originali su questo computer',
        keepHint: 'Gli originali restano per sempre su questo computer; aprirli non richiede più il Cover Art Archive. Di norma non viene conservato nulla.',
        kept: 'Conservato su questo computer',
      },
      editor: {
        titles: { hint: 'Un brano può avere titoli in più lingue. Quello con la stella compare per primo e la ricerca li trova tutti. Sono salvati solo in Liner; i file musicali non cambiano.' },
        meta: { hint: 'Lascia vuoto per usare i tag dei file musicali. Le modifiche sono salvate solo in Liner e non cambiano mai i file.' },
      },
    },
    settings: {
      llm: { privacy: 'La chiave resta su questo computer e non viene più mostrata. Durante la traduzione Liner invia il testo riga per riga a questo servizio.' },
      server: {
        title: 'Fonti online',
        scanArchive: 'Archivia le scansioni su questo computer',
        scanArchiveHint: 'Se attivo, puoi conservare per sempre gli originali del Cover Art Archive su questo computer. Di norma vengono scaricati all’apertura e non conservati. Disattivando si nascondono solo i pulsanti; le immagini archiviate restano.',
      },
      library: {
        intro: 'Copertine, confezioni, testi e altro sono salvati in Liner e appartengono ad album e brani. Dopo un cambio di cartella o di tag, Liner collega da solo ciò che è certo; il resto si conferma qui.',
        allGood: 'Tutti i dati appartengono a un album o a un brano nella cartella della musica.',
        missingHint: 'Torna tutto da solo quando la musica è di nuovo nella cartella. Puoi anche cercare e collegare a mano. Se non fai nulla, niente viene eliminato.',
        albumGone: 'Questo album non è più nella cartella della musica. Potrebbe essere:',
        albumGoneNoHint: 'Questo album non è più nella cartella della musica.',
        errors: { noTarget: 'L’elemento scelto non è più nella cartella della musica' },
      },
    },
    tags: {
      save: { doneScan: 'Scritti {count} file; rilettura della cartella della musica in corso' },
      status: { readOnly: 'Liner non può scrivere nella cartella della musica {folder}; controlla i permessi della cartella. L’ascolto non ne risente.' },
      paths: { elsewhere: 'Alcuni brani non si trovano nella cartella della musica {folder}. Di solito basta riavviare Liner.' },
      section: {
        intro: 'Modifica i tag nei file musicali. Liner ordina gli album in base a questi tag; gli errori (testo illeggibile, album diviso, artista dell’album mancante) si correggono nei file.',
        rescan: 'Dopo la scrittura Liner rilegge da solo i file modificati.',
      },
    },
  },
} as const

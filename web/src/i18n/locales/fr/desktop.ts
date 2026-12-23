/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: 'Choisir le dossier de musique',
    hint: 'Liner lit la musique qu’il contient et la range en albums sur l’étagère. Les fichiers restent où ils sont ; rien n’est déplacé ni envoyé.',
    choose: 'Choisir un dossier',
    change: 'Changer de dossier',
    changeHint: 'Les pochettes, les paroles et tout le reste sont conservés et retrouvent les mêmes albums dans le nouveau dossier.',
  },
  start: {
    failed: 'Liner n’a pas pu démarrer',
    failedHint: 'Un nouvel essai suffit souvent. Sinon, le journal en donne la raison.',
    retry: 'Réessayer',
    openLogs: 'Ouvrir le dossier des journaux',
    quit: 'Quitter',
    unsaved: 'Des modifications ne sont pas enregistrées et seront perdues à la fermeture.',
    discard: 'Abandonner les modifications',
    stay: 'Continuer l’édition',
  },
  about: {
    title: 'À propos',
    versionHint: 'Pour signaler un problème, indiquez cette version et joignez le journal.',
    data: 'Données',
    dataHint: 'Les pochettes, les paroles, les scans et le reste sont conservés dans ce dossier, même après la désinstallation. Pour une sauvegarde, quittez Liner puis copiez tout le dossier.',
    openData: 'Ouvrir le dossier des données',
    log: 'Journal',
    logHint: 'Indique ce que Liner a fait et la cause des erreurs.',
    openFailed: 'Impossible d’ouvrir le dossier. Il se trouve ici : {folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'Liner ne parvient pas à lire la bibliothèque musicale ; redémarrez Liner',
        navidromeUnreachable: 'Liner ne parvient pas à lire la bibliothèque musicale ; redémarrez Liner',
        navidromeMadeUpPaths: 'Les fichiers de cet album sont introuvables ; redémarrez Liner et réessayez',
      },
    },
    library: {
      empty: 'Aucune musique trouvée dans ce dossier pour l’instant. Celle qui y sera ajoutée apparaîtra ici toute seule.',
      issues: { explain: 'Leurs tags n’indiquent pas d’album ou d’artiste ; ils sont donc rangés pour l’instant sous « [Unknown Album] » / « [Unknown Artist] ». Une fois les tags complétés, ils apparaîtront dans la bibliothèque.' },
      writeback: { done: '{count} modifications écrites ; relecture du dossier de musique' },
    },
    lyrics: { panel: { sourceEmbedded: 'Paroles contenues dans le fichier (non enregistrées dans Liner)' } },
    packaging: {
      release: {
        keep: 'Garder tous les originaux sur cet ordinateur',
        keepAgain: 'Compléter les originaux sur cet ordinateur',
        keepHint: 'Les originaux restent définitivement sur cet ordinateur ; les ouvrir ne sollicite plus le Cover Art Archive. Par défaut, rien n’est gardé.',
        kept: 'Conservé sur cet ordinateur',
      },
      editor: {
        titles: { hint: 'Un morceau peut avoir des titres en plusieurs langues. Celui marqué d’une étoile s’affiche en premier et tous sont trouvés par la recherche. Ils sont enregistrés dans Liner uniquement ; les fichiers restent inchangés.' },
        meta: { hint: 'Laisser vide pour utiliser les tags des fichiers. Les modifications sont enregistrées dans Liner uniquement et ne changent jamais les fichiers.' },
      },
    },
    settings: {
      llm: { privacy: 'La clé reste sur cet ordinateur et n’est plus affichée. Lors d’une traduction, Liner envoie les paroles ligne par ligne à ce service.' },
      server: {
        title: 'Sources en ligne',
        scanArchive: 'Archiver les scans sur cet ordinateur',
        scanArchiveHint: 'Une fois activé, il est possible de garder définitivement les originaux du Cover Art Archive sur cet ordinateur. Par défaut, ils sont téléchargés à l’ouverture et ne sont pas gardés. Désactiver masque seulement les boutons ; les images archivées restent.',
      },
      library: {
        intro: 'Pochettes, boîtiers, paroles, etc. sont enregistrés dans Liner et rattachés aux albums et aux morceaux. Après un changement de dossier ou de tags, Liner relie lui-même ce qui est certain ; le reste se confirme ici.',
        allGood: 'Toutes les données correspondent à un album ou à un morceau du dossier de musique.',
        missingHint: 'Tout revient de soi-même quand la musique retrouve le dossier. Il est aussi possible de chercher et de relier à la main. Rien n’est supprimé sans intervention.',
        albumGone: 'Cet album n’est plus dans le dossier de musique. Il s’agit peut-être de :',
        albumGoneNoHint: 'Cet album n’est plus dans le dossier de musique.',
        errors: { noTarget: 'L’élément choisi n’est plus dans le dossier de musique' },
      },
    },
    tags: {
      save: { doneScan: '{count} fichiers écrits ; relecture du dossier de musique' },
      status: { readOnly: 'Liner ne peut pas écrire dans le dossier de musique {folder} ; vérifiez les autorisations du dossier. L’écoute n’est pas concernée.' },
      paths: { elsewhere: 'Certains morceaux sont introuvables dans le dossier de musique {folder}. Redémarrer Liner suffit généralement.' },
      section: {
        intro: 'Modifier les tags des fichiers de musique. Liner classe les albums d’après ces tags ; les erreurs (texte illisible, album éclaté, artiste d’album manquant) se corrigent dans les fichiers.',
        rescan: 'Après l’écriture, Liner relit de lui-même les fichiers modifiés.',
      },
    },
  },
} as const

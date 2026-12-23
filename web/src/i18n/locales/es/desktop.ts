/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: 'Elige tu carpeta de música',
    hint: 'Liner lee la música que contiene y la coloca en la estantería por álbumes. Los archivos se quedan donde están; no se mueve ni se sube nada.',
    choose: 'Elegir carpeta',
    change: 'Cambiar carpeta',
    changeHint: 'Las portadas, las letras y todo lo demás se conservan y vuelven a los mismos álbumes en la nueva carpeta.',
  },
  start: {
    failed: 'Liner no pudo iniciarse',
    failedHint: 'Inténtalo de nuevo. Si no funciona, el registro indica el motivo.',
    retry: 'Reintentar',
    openLogs: 'Abrir la carpeta de registros',
    quit: 'Salir',
    unsaved: 'Hay cambios sin guardar que se perderán al cerrar.',
    discard: 'Descartar cambios',
    stay: 'Seguir editando',
  },
  about: {
    title: 'Acerca de',
    versionHint: 'Al informar de un problema, incluye esta versión y el registro.',
    data: 'Datos',
    dataHint: 'Las portadas, las letras, los escaneos y lo demás se guardan en esta carpeta y se conservan tras desinstalar. Para hacer una copia de seguridad, sal de Liner y copia toda la carpeta.',
    openData: 'Abrir la carpeta de datos',
    log: 'Registro',
    logHint: 'Indica qué hizo Liner y por qué falló algo.',
    openFailed: 'No se pudo abrir la carpeta. Está aquí: {folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'Liner no puede leer la biblioteca de música; reinicia Liner',
        navidromeUnreachable: 'Liner no puede leer la biblioteca de música; reinicia Liner',
        navidromeMadeUpPaths: 'No se encuentran los archivos de este álbum; reinicia Liner e inténtalo de nuevo',
      },
    },
    library: {
      empty: 'Todavía no hay música en esta carpeta. La que añadas aparecerá aquí sola.',
      issues: { explain: 'A sus etiquetas les falta el álbum o el artista, así que por ahora están en "[Unknown Album]" / "[Unknown Artist]". Al completar las etiquetas aparecerán en la biblioteca.' },
      writeback: { done: '{count} cambios escritos; volviendo a leer la carpeta de música' },
    },
    lyrics: { panel: { sourceEmbedded: 'Letra incluida en el archivo de música (sin guardar en Liner)' } },
    packaging: {
      release: {
        keep: 'Guardar todos los originales en este equipo',
        keepAgain: 'Completar los originales en este equipo',
        keepHint: 'Los originales se guardan para siempre en este equipo; al abrirlos ya no se consulta Cover Art Archive. De forma predeterminada no se guarda nada.',
        kept: 'Guardado en este equipo',
      },
      editor: {
        titles: { hint: 'Una canción puede tener títulos en varios idiomas. El de la estrella se muestra primero y todos se pueden buscar. Solo se guardan en Liner; los archivos de música no cambian.' },
        meta: { hint: 'Déjalo vacío para usar las etiquetas de los archivos. Los cambios solo se guardan en Liner y nunca modifican los archivos.' },
      },
    },
    settings: {
      llm: { privacy: 'La clave se queda en este equipo y no se vuelve a mostrar. Al traducir, Liner envía la letra línea por línea a este servicio.' },
      server: {
        title: 'Fuentes en línea',
        scanArchive: 'Archivar escaneos en este equipo',
        scanArchiveHint: 'Si está activado, puedes guardar para siempre los originales de Cover Art Archive en este equipo. De forma predeterminada solo se descargan al abrirlos y no se guardan. Al desactivarlo solo se ocultan los botones; las imágenes archivadas permanecen.',
      },
      library: {
        intro: 'Las portadas, los estuches, las letras y demás se guardan en Liner y pertenecen a álbumes y canciones. Tras cambiar de carpeta o de etiquetas, Liner enlaza por sí solo lo que es seguro; el resto se confirma aquí.',
        allGood: 'Todos los datos corresponden a un álbum o una canción de la carpeta de música.',
        missingHint: 'Vuelve solo cuando la música regresa a la carpeta. También puedes buscarlo y enlazarlo a mano. Si no haces nada, no se elimina nada.',
        albumGone: 'Este álbum ya no está en la carpeta de música. Podría ser:',
        albumGoneNoHint: 'Este álbum ya no está en la carpeta de música.',
        errors: { noTarget: 'Lo que elegiste ya no está en la carpeta de música' },
      },
    },
    tags: {
      save: { doneScan: '{count} archivos escritos; volviendo a leer la carpeta de música' },
      status: { readOnly: 'Liner no puede escribir en la carpeta de música {folder}; comprueba los permisos de la carpeta. La reproducción no se ve afectada.' },
      paths: { elsewhere: 'Algunas canciones no se encuentran en la carpeta de música {folder}. Normalmente basta con reiniciar Liner.' },
      section: {
        intro: 'Edita las etiquetas de los archivos de música. Liner ordena los álbumes según estas etiquetas; los errores (texto ilegible, un álbum dividido, falta el artista del álbum) se corrigen en los archivos.',
        rescan: 'Después de escribir, Liner vuelve a leer por sí solo los archivos modificados.',
      },
    },
  },
} as const

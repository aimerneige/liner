/** The desktop client, main process included (desktop/src/messages.ts). */
export const desktop = {
  folder: {
    title: 'Escolha sua pasta de músicas',
    hint: 'O Liner lê as músicas dela e as organiza na estante por álbum. Os arquivos ficam onde estão; nada é movido nem enviado.',
    choose: 'Escolher pasta',
    change: 'Trocar pasta',
    changeHint: 'Capas, letras e tudo o mais continuam salvos e voltam para os mesmos álbuns na nova pasta.',
  },
  start: {
    failed: 'Não foi possível iniciar o Liner',
    failedHint: 'Tente de novo. Se não resolver, o registro mostra o motivo.',
    retry: 'Tentar de novo',
    openLogs: 'Abrir a pasta de registros',
    quit: 'Sair',
    unsaved: 'Há alterações não salvas que serão perdidas ao fechar.',
    discard: 'Descartar alterações',
    stay: 'Continuar editando',
  },
  about: {
    title: 'Sobre',
    versionHint: 'Ao relatar um problema, inclua esta versão e o registro.',
    data: 'Dados',
    dataHint: 'Capas, letras, digitalizações e o resto ficam nesta pasta e continuam lá após a desinstalação. Para fazer backup, saia do Liner e copie a pasta inteira.',
    openData: 'Abrir a pasta de dados',
    log: 'Registro',
    logHint: 'Mostra o que o Liner fez e a causa dos erros.',
    openFailed: 'Não foi possível abrir a pasta. Ela fica aqui: {folder}',
  },
  // said instead of the text with the same key: on the desktop there is no
  // server, no other users and no Navidrome to know about
  instead: {
    common: {
      errors: {
        navidromeLogin: 'O Liner não consegue ler a biblioteca de músicas; reinicie o Liner',
        navidromeUnreachable: 'O Liner não consegue ler a biblioteca de músicas; reinicie o Liner',
        navidromeMadeUpPaths: 'Os arquivos deste álbum não foram encontrados; reinicie o Liner e tente de novo',
      },
    },
    library: {
      empty: 'Ainda não há músicas nesta pasta. As que você adicionar aparecerão aqui sozinhas.',
      issues: { explain: 'Falta o álbum ou o artista nas tags delas, por isso estão por enquanto em "[Unknown Album]" / "[Unknown Artist]". Complete as tags para que apareçam na biblioteca.' },
      writeback: { done: '{count} alterações gravadas; lendo a pasta de músicas de novo' },
    },
    lyrics: { panel: { sourceEmbedded: 'Letra contida no arquivo de música (não salva no Liner)' } },
    packaging: {
      release: {
        keep: 'Manter todos os originais neste computador',
        keepAgain: 'Completar os originais neste computador',
        keepHint: 'Os originais ficam neste computador para sempre; ao abri-los, o Cover Art Archive não é mais consultado. Por padrão, nada é mantido.',
        kept: 'Mantido neste computador',
      },
      editor: {
        titles: { hint: 'Uma música pode ter títulos em vários idiomas. O que tem estrela aparece primeiro, e todos podem ser pesquisados. Eles são salvos só no Liner; os arquivos de música não mudam.' },
        meta: { hint: 'Deixe em branco para usar as tags dos arquivos. As alterações são salvas só no Liner e nunca modificam os arquivos.' },
      },
    },
    settings: {
      llm: { privacy: 'A chave fica neste computador e não é mostrada de novo. Ao traduzir, o Liner envia a letra linha por linha a este serviço.' },
      server: {
        title: 'Fontes on-line',
        scanArchive: 'Arquivar digitalizações neste computador',
        scanArchiveHint: 'Quando ativado, você pode manter para sempre os originais do Cover Art Archive neste computador. Por padrão, eles são baixados ao abrir e não são mantidos. Desativar só oculta os botões; as imagens arquivadas permanecem.',
      },
      library: {
        intro: 'Capas, embalagens, letras e outros dados ficam no Liner e pertencem a álbuns e músicas. Depois de trocar de pasta ou editar tags, o Liner vincula sozinho o que é certo; o resto é confirmado aqui.',
        allGood: 'Todos os dados pertencem a um álbum ou uma música da pasta de músicas.',
        missingHint: 'Isso volta sozinho quando as músicas retornarem à pasta. Você também pode pesquisar e vincular manualmente. Se não fizer nada, nada é excluído.',
        albumGone: 'Este álbum não está mais na pasta de músicas. Pode ser:',
        albumGoneNoHint: 'Este álbum não está mais na pasta de músicas.',
        errors: { noTarget: 'O item escolhido não está mais na pasta de músicas' },
      },
    },
    tags: {
      save: { doneScan: '{count} arquivos gravados; lendo a pasta de músicas de novo' },
      status: { readOnly: 'O Liner não pode gravar na pasta de músicas {folder}; verifique as permissões da pasta. A reprodução não é afetada.' },
      paths: { elsewhere: 'Algumas músicas não foram encontradas na pasta de músicas {folder}. Reiniciar o Liner geralmente resolve.' },
      section: {
        intro: 'Edite as tags dos arquivos de música. O Liner organiza os álbuns por essas tags; erros (texto ilegível, álbum dividido, artista do álbum ausente) são corrigidos nos arquivos.',
        rescan: 'Depois de gravar, o Liner lê sozinho os arquivos alterados.',
      },
    },
  },
} as const

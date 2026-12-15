import type { Message } from "../types.js";
import type { MessageKey } from "./en.js";

/** Brazilian Portuguese messages. */
export const ptBR: Record<MessageKey, Message> = {
  "error.invalid_json":
    "{file} não é um JSON válido ({detail}). Corrija ou apague o arquivo e tente de novo.",
  "error.unsupported_version":
    "{file} foi criado por uma versão mais nova do river-organizer (formato v{found}; esta versão lê até a v{supported}). Atualize o river-organizer.",
  "error.invalid_schema": {
    one: "{file} tem 1 problema:",
    other: "{file} tem {count} problemas:",
  },
  "error.file_untouched": "O River não alterou este arquivo.",
  "issue.invalid_source_id": "use letras minúsculas, números e hífens",
  "issue.duplicate_source_id": 'o id de fonte "{id}" já está em uso',
  "issue.write_back_required": 'fontes de link precisam de writeBack: "agent" ou "local"',
  "issue.write_back_url_only": "writeBack só vale para fontes de link",
  "path.root": "(arquivo inteiro)",
  "error.no_list_found":
    "O River não encontrou nenhuma lista nesta fonte. Ela precisa ter pelo menos uma lista de tarefas (- item ou - [ ] item).",
  "warning.invalid_due_date": 'linha {line}: "{text}" não é uma data válida e ficou no texto',
  "warning.empty_task": "linha {line}: um item de lista sem texto foi ignorado",
  "render.greeting.morning": "Bom dia!",
  "render.greeting.afternoon": "Boa tarde!",
  "render.greeting.evening": "Boa noite!",
  "render.cycle": "Este é o seu ciclo (dia {day} de {length}):",
  "render.no_progress": "Nenhuma tarefa neste ciclo ainda.",
  "render.priorities": "Prioridades de hoje",
  "render.no_priorities": "Nada pendente. Aproveite o dia!",
  "render.overdue": "atrasada",
  "render.due_today": "vence hoje",
  "render.due": "até {date}",
  "error.not_set_up": "O River ainda não foi configurado. Rode o river_setup primeiro.",
  "error.unknown_source": 'Não existe a fonte "{id}" na configuração.',
  "error.not_syncable":
    'A fonte "{id}" é um arquivo: o River lê direto dele, então não precisa sincronizar.',
  "error.inline_missing":
    'A lista colada da fonte "{id}" sumiu. Rode o river_setup de novo e cole a lista.',
  "sync.saved": {
    one: "{id} sincronizada: 1 tarefa (feitas: {done}).",
    other: "{id} sincronizada: {count} tarefas (feitas: {done}).",
  },
  "sync.completed": {
    one: "Feita desde a última sincronização (1):",
    other: "Feitas desde a última sincronização ({count}):",
  },
  "sync.reopened": {
    one: "Reaberta (1):",
    other: "Reabertas ({count}):",
  },
  "sync.warnings": "Avisos:",
  "sync.patch_with_content": "Envie o conteúdo ou as edições, não os dois.",
  "sync.patch_needs_versions":
    "As edições de {id} precisam de baseVersion (a versão a que se aplicam) e de version (a versão atual da fonte), e as duas devem ser diferentes. Nada foi aplicado.",
  "sync.patch_base_mismatch":
    "A cópia de {id} no River não está na versão {base}. Nada foi aplicado: envie o conteúdo completo, com a versão.",
  "sync.patch_full_required":
    "O River precisa de uma cópia completa de {id} agora (a última tem mais de um dia, ou já recebeu {max} edições). Nada foi aplicado: envie o conteúdo completo, com a versão.",
  "sync.edit_not_found":
    "Edição {n} de {id}: o texto antigo não está na cópia do River. Nada foi aplicado: envie o conteúdo completo, com a versão.",
  "sync.edit_ambiguous":
    "Edição {n} de {id}: o texto antigo aparece {count} vezes na cópia do River. Nada foi aplicado: inclua linhas vizinhas para torná-lo único, ou envie o conteúdo completo.",
  "sync.unchanged": "{id} não mudou: o River mantém a cópia que tem.",
  "sync.content_required":
    "O River não tem uma cópia de {id} nessa versão: envie o conteúdo completo, com a versão.",
  "sync.drift": {
    one: "Não sincronizada: {id} agora tem 1 tarefa, contra {previous} da última vez (mudança de mais de 30%). O River manteve a cópia anterior. Confirme com o usuário que o conteúdo está completo e chame river_sync_source de novo com confirm: true.",
    other:
      "Não sincronizada: {id} agora tem {count} tarefas, contra {previous} da última vez (mudança de mais de 30%). O River manteve a cópia anterior. Confirme com o usuário que o conteúdo está completo e chame river_sync_source de novo com confirm: true.",
  },
  "status.needs_sync":
    "O River precisa que o agente leia estas fontes primeiro. Sincronize cada uma e chame a mesma ferramenta de novo:",
  "status.problems": "Fontes com problemas:",
  "source.file_not_found": "{id}: arquivo não encontrado.",
  "source.file_unreadable": "{id}: o River não consegue ler este arquivo.",
  "source.no_list_found": "{id}: nenhuma lista de tarefas encontrada.",
  "source.inline_missing": "{id}: a lista colada sumiu. Rode o river_setup de novo.",
  "source.drift_kept_previous": {
    one: "{id}: a cópia nova tem 1 tarefa, contra {previous}. Mostrando a cópia anterior; sincronize com confirm: true se a mudança estiver certa.",
    other:
      "{id}: a cópia nova tem {count} tarefas, contra {previous}. Mostrando a cópia anterior; sincronize com confirm: true se a mudança estiver certa.",
  },
  "update.done": { one: "Marcada como feita (1):", other: "Marcadas como feitas ({count}):" },
  "update.undone": { one: "Reaberta (1):", other: "Reabertas ({count}):" },
  "update.rolled_back": {
    one: "Desfeita porque a fonte não foi atualizada (1):",
    other: "Desfeitas porque a fonte não foi atualizada ({count}):",
  },
  "update.unchanged": { one: "Já estava assim (1):", other: "Já estavam assim ({count}):" },
  "update.problems": "Não alteradas:",
  "update.write_back":
    "Aplique estas mudanças nas fontes agora, com as suas ferramentas: marque ou desmarque cada item exatamente como listado. Se uma mudança falhar, chame river_update_tasks de novo com os mesmos taskIds e done, mais writeBackFailed: true.",
  "task.unknown_task":
    "{id}: não existe tarefa com este id. Chame river_status para ver a lista atual.",
  "task.file_changed":
    "o arquivo mudou desde que o River leu, ou sumiu. Chame river_status e tente de novo",
  "task.file_encoding": "o River só edita arquivos UTF-8, então não mexeu neste",
  "task.done_in_source": "ela está marcada na fonte, então o River não consegue reabrir",
  "task.snapshot_changed": "a cópia da fonte no River mudou. Sincronize de novo e tente outra vez",
  "context.title": "Bora trabalhar em:",
  "context.group": "Grupo",
  "context.due": "Prazo",
  "context.priority": "Prioridade",
  "context.source": "Fonte",
  "context.notes": "Notas",
  "checkin.week_priorities": "Prioridades da semana",
  "checkin.elicit_done": "Terminou alguma? Selecione as tarefas que você concluiu.",
  "checkin.field_done": "Feitas",
  "checkin.elicit_pick": "Quer trabalhar em alguma tarefa agora?",
  "checkin.field_pick": "Tarefa",
  "checkin.not_now": "Agora não",
  "checkin.nothing_open": "Nada pendente neste ciclo. Aproveite o dia!",
  "checkin.open_tasks": "Tarefas abertas",
  "checkin.fallback":
    "Pergunte ao usuário quais números ele concluiu e chame river_update_tasks com esses ids e done: true. Depois pergunte em qual tarefa ele quer trabalhar e chame river_pick_task com o id dela. Números e ids:",
  "cycle.next": {
    one: "Os ciclos agora duram 1 dia, a partir do próximo. O atual (dia {day} de {length}) vai até {ends}.",
    other:
      "Os ciclos agora duram {count} dias, a partir do próximo. O atual (dia {day} de {length}) vai até {ends}.",
  },
  "cycle.restarted": {
    one: "Um novo ciclo de 1 dia começou hoje e vai até {ends}.",
    other: "Um novo ciclo de {count} dias começou hoje e vai até {ends}.",
  },
  "prompt.river": "Faça meu check-in do River.",
  "setup.welcome": "Boas-vindas! O River acompanha suas tarefas e prioridades, um ciclo por vez.",
  "setup.elicit": "Vamos configurar o River. Onde estão suas tarefas e quanto tempo dura um ciclo?",
  "setup.field_sources": "Fontes de tarefas",
  "setup.field_sources_help": "Links ou caminhos de arquivo, um por linha, ou cole uma lista.",
  "setup.field_cycle": "Duração do ciclo",
  "setup.cycle_option": { one: "1 dia", other: "{count} dias" },
  "setup.cycle_custom": "Personalizado",
  "setup.field_custom": "Duração personalizada (dias)",
  "setup.field_write_back": "Para links: o River pode marcar as tarefas como feitas lá?",
  "setup.cancelled": "Configuração cancelada. Nada foi salvo.",
  "setup.ask_agent":
    "Pergunte ao usuário: 1) onde estão as tarefas: links ou caminhos de arquivo, um por linha, ou uma lista colada; 2) se ele passou links, se o River pode marcar as tarefas como feitas lá; 3) quantos dias dura um ciclo: 7, 15, 30 ou outro número. Depois chame river_setup com sources, canWriteBack e cycleDays.",
  "setup.custom_missing": "Para um ciclo personalizado, informe um número de dias de 1 a 365.",
  "setup.no_sources":
    "Nenhuma fonte de tarefas foi informada. Adicione pelo menos um link, arquivo ou lista.",
  "setup.invalid_header": "O River não consegue usar estas fontes, então nada foi salvo:",
  "setup.invalid.not_found": '"{text}": arquivo não encontrado',
  "setup.invalid.not_a_file": '"{text}": isto não é um arquivo',
  "setup.invalid.bad_url": '"{text}": link inválido',
  "setup.invalid.no_list": '"{text}": nenhuma lista de tarefas encontrada',
  "setup.sources": "Fontes",
  "setup.source_tasks": { one: "{id}: 1 tarefa", other: "{id}: {count} tarefas" },
  "setup.source_pending": "{id}: o River vai ler pelo agente (abaixo)",
  "setup.cycle": {
    one: "Ciclo: 1 dia, de {start} a {end}.",
    other: "Ciclo: {count} dias, de {start} a {end}.",
  },
  "setup.done": 'Tudo pronto! Diga "bom dia" ou use /river quando quiser fazer um check-in.',
  "render.recap": {
    one: "Hoje você concluiu 1 tarefa:",
    other: "Hoje você concluiu {count} tarefas:",
  },
  "render.recap_none": "Nada concluído hoje ainda.",
  "render.tomorrow": "Prioridades de amanhã",
  "render.planned": "Hoje você planejou começar por: {task}",
  "checkin.elicit_done_evening":
    "Mais alguma concluída hoje? Selecione as tarefas que você terminou.",
  "checkin.elicit_pick_evening": "Quer escolher a primeira tarefa de amanhã?",
  "checkin.planned_saved": "Amanhã você começa por: {task}",
};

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
};

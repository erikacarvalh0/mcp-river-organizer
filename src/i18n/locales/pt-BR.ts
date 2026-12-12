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
};

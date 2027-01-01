import { mountCollectionManager } from "../shared/collection-manager.js";

export function mountLibrary({ container, user } = {}) {
  return mountCollectionManager({
    container, user, collection: "library", title: "Biblioteca",
    description: "Guarde referências, itens, NPCs, criaturas, habilidades e materiais para suas criações.",
    icon: "▤", shareType: "library", emptyMessage: "Sua biblioteca está vazia.",
    fields: [
      { key: "name", label: "Nome do conteúdo", required: true, maxLength: 140 },
      { key: "content", label: "Conteúdo / descrição", type: "textarea", maxLength: 5000 },
      { key: "category", label: "Categoria", maxLength: 80 },
      { key: "tags", label: "Tags (separadas por vírgula)", maxLength: 300 }
    ]
  });
}

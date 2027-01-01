import { mountCollectionManager } from "../shared/collection-manager.js";

export function mountSystems({ container, user } = {}) {
  return mountCollectionManager({
    container, user, collection: "systems", title: "Meus sistemas",
    description: "Crie e organize sistemas de RPG com regras, atributos e mecânicas próprias.",
    icon: "✧", shareType: "system", emptyMessage: "Você ainda não criou nenhum sistema.",
    fields: [
      { key: "name", label: "Nome do sistema", required: true, maxLength: 100 },
      { key: "description", label: "Descrição e proposta", type: "textarea", maxLength: 3000 },
      { key: "genre", label: "Gênero / ambientação", maxLength: 100 },
      { key: "coreMechanic", label: "Mecânica central", type: "textarea", maxLength: 2000 }
    ]
  });
}

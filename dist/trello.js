import { config } from "./config.js";
const BASE = "https://api.trello.com/1";
async function call(method, p, params = {}) {
    const url = new URL(BASE + p);
    url.searchParams.set("key", config.trelloKey);
    url.searchParams.set("token", config.trelloToken);
    for (const [k, v] of Object.entries(params))
        url.searchParams.set(k, v);
    const res = await fetch(url, { method });
    if (!res.ok)
        throw new Error(`Trello ${method} ${p} -> ${res.status} ${await res.text()}`);
    return (await res.json());
}
export const labelName = (l) => l.name || l.color || "label";
export const trello = {
    createCard: (listId, name, desc) => call("POST", "/cards", { idList: listId, name, desc }),
    getCardByNumber: (n) => call("GET", `/boards/${config.boardId}/cards/${n}`, {
        fields: "name,closed",
    }),
    addAttachment: (cardId, url, name) => call("POST", `/cards/${cardId}/attachments`, { url, name }),
    updateCard: (id, params) => call("PUT", `/cards/${id}`, params),
    addComment: (cardId, text) => call("POST", `/cards/${cardId}/actions/comments`, { text }),
    getCard: (id) => call("GET", `/cards/${id}`, { members: "true", list: "true" }),
    getBoardLabels: () => call("GET", `/boards/${config.boardId}/labels`, { limit: "1000" }),
    createLabel: (name) => call("POST", "/labels", { name, color: "null", idBoard: config.boardId }),
    addLabel: (cardId, labelId) => call("POST", `/cards/${cardId}/idLabels`, { value: labelId }),
    removeLabel: (cardId, labelId) => call("DELETE", `/cards/${cardId}/idLabels/${labelId}`),
    getLists: () => call("GET", `/boards/${config.boardId}/lists`),
    getActions: (since) => call("GET", `/boards/${config.boardId}/actions`, {
        filter: "createCard,commentCard,updateCard,addLabelToCard,removeLabelFromCard,addMemberToCard,removeMemberFromCard",
        since,
        limit: "200",
    }),
    listWebhooks: () => call("GET", `/tokens/${config.trelloToken}/webhooks`),
    createWebhook: (callbackURL, idModel) => call("POST", "/webhooks", { callbackURL, idModel, description: "Discord sync" }),
    me: () => call("GET", "/members/me"),
};

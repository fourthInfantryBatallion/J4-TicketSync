import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
let data = {
    cardToThread: {},
    threadToCard: {},
    processedActions: [],
    infoMsg: {},
    lastPoll: new Date().toISOString(),
};
if (fs.existsSync(config.dataFile)) {
    data = { ...data, ...JSON.parse(fs.readFileSync(config.dataFile, "utf8")) };
}
function save() {
    fs.mkdirSync(path.dirname(config.dataFile), { recursive: true });
    fs.writeFileSync(config.dataFile, JSON.stringify(data, null, 2));
}
export const state = {
    threadForCard: (cardId) => data.cardToThread[cardId],
    cardForThread: (threadId) => data.threadToCard[threadId],
    infoMsgFor: (threadId) => data.infoMsg[threadId],
    setInfoMsg(threadId, msgId) {
        data.infoMsg[threadId] = msgId;
        save();
    },
    link(cardId, threadId) {
        data.cardToThread[cardId] = threadId;
        data.threadToCard[threadId] = cardId;
        save();
    },
    /** Returns true if the action was new (and marks it as processed). */
    markAction(id) {
        if (data.processedActions.includes(id))
            return false;
        data.processedActions.push(id);
        if (data.processedActions.length > 500)
            data.processedActions.shift();
        save();
        return true;
    },
    get lastPoll() {
        return data.lastPoll;
    },
    set lastPoll(v) {
        data.lastPoll = v;
        save();
    },
};

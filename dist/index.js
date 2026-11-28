import crypto from "node:crypto";
import http from "node:http";
import { client, handleTrelloAction } from "./bot.js";
import { handleGithubEvent } from "./github.js";
import { config } from "./config.js";
import { state } from "./state.js";
import { trello } from "./trello.js";
async function safeHandle(a) {
    try {
        await handleTrelloAction(a);
    }
    catch (e) {
        console.error("Trello action failed", a.id, a.type, e);
    }
}
function readBody(req) {
    return new Promise((resolve) => {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => resolve(Buffer.concat(chunks)));
    });
}
const safe = (equal, got) => typeof got === "string" && got.length === equal.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(equal));
function startServer() {
    const trelloCallback = `${config.publicUrl}/trello`;
    http
        .createServer(async (req, res) => {
        if (req.url === "/trello") {
            if (req.method !== "POST")
                return res.writeHead(200).end(); // Trello HEAD check
            const body = await readBody(req);
            if (config.trelloSecret) {
                const sig = crypto
                    .createHmac("sha1", config.trelloSecret)
                    .update(body.toString("utf8") + trelloCallback)
                    .digest("base64");
                if (!safe(sig, req.headers["x-trello-webhook"]))
                    return res.writeHead(401).end();
            }
            res.writeHead(200).end();
            try {
                const action = JSON.parse(body.toString("utf8")).action;
                if (action)
                    void safeHandle(action);
            }
            catch (e) {
                console.error(e);
            }
        }
        else if (req.url === "/github" && req.method === "POST" && config.githubSecret) {
            const body = await readBody(req);
            const sig = "sha256=" + crypto.createHmac("sha256", config.githubSecret).update(body).digest("hex");
            if (!safe(sig, req.headers["x-hub-signature-256"]))
                return res.writeHead(401).end();
            res.writeHead(200).end();
            try {
                await handleGithubEvent(String(req.headers["x-github-event"]), String(req.headers["x-github-delivery"] ?? ""), JSON.parse(body.toString("utf8")));
            }
            catch (e) {
                console.error("GitHub event failed", e);
            }
        }
        else {
            res.writeHead(404).end();
        }
    })
        .listen(config.port, "127.0.0.1", () => console.log(`HTTP listening on 127.0.0.1:${config.port}`));
    return trelloCallback;
}
async function ensureWebhook(callback) {
    const existing = await trello.listWebhooks();
    if (!existing.some((w) => w.callbackURL === callback && w.idModel === config.boardId)) {
        await trello.createWebhook(callback, config.boardId);
        console.log("Trello webhook registered:", callback);
    }
}
function startPolling() {
    console.log(`Polling Trello every ${config.pollSeconds}s`);
    let busy = false;
    setInterval(async () => {
        if (busy)
            return;
        busy = true;
        try {
            const now = new Date().toISOString();
            const actions = await trello.getActions(state.lastPoll);
            for (const a of actions.reverse())
                await safeHandle(a);
            state.lastPoll = now;
        }
        catch (e) {
            console.error("poll failed", e);
        }
        finally {
            busy = false;
        }
    }, config.pollSeconds * 1000);
}
client.once("clientReady", async () => {
    console.log(`Discord logged in as ${client.user?.tag}`);
    const cb = config.publicUrl || config.githubSecret ? startServer() : "";
    if (config.publicUrl) {
        // Webhook creation needs the server to answer Trello's HEAD request first.
        await ensureWebhook(cb).catch((e) => console.error("webhook registration failed", e));
    }
    else {
        startPolling();
    }
});
await client.login(config.discordToken);

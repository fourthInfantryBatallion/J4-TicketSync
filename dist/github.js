import { BOT_PREFIX, getThread, say } from "./bot.js";
import { state } from "./state.js";
import { trello } from "./trello.js";
const ticketCache = new Map();
async function cardForNumber(n) {
    if (ticketCache.has(n))
        return ticketCache.get(n);
    const id = await trello
        .getCardByNumber(n)
        .then((c) => c.id)
        .catch(() => null);
    ticketCache.set(n, id);
    return id;
}
const fromBranch = (branch) => {
    const m = branch.match(/(?:^|\/)(\d+)(?=-|\/|$)/);
    return m ? [Number(m[1])] : [];
};
const fromText = (text) => [...text.matchAll(/(?<![\w&])#(\d+)\b/g)].map((m) => Number(m[1]));
const link = (label, url) => `[${label}](<${url}>)`;
const firstLine = (s) => s.split("\n")[0].slice(0, 120);
async function announce(n, text, attach) {
    const cardId = await cardForNumber(n);
    if (!cardId)
        return;
    const thread = await getThread(cardId);
    if (thread)
        await say(thread, text).catch((e) => console.error("discord post failed", e));
    await trello.addComment(cardId, BOT_PREFIX + text).catch((e) => console.error("trello comment failed", e));
    if (attach && state.markAction(`att:${cardId}:${attach.url}`)) {
        await trello.addAttachment(cardId, attach.url, attach.name).catch(console.error);
    }
}
export async function handleGithubEvent(event, deliveryId, p) {
    if (deliveryId && !state.markAction(`gh:${deliveryId}`))
        return;
    const repo = p.repository?.full_name ?? "";
    const branchUrl = (b) => `https://github.com/${repo}/tree/${encodeURIComponent(b).replace(/%2F/g, "/")}`;
    if (event === "create" && p.ref_type === "branch") {
        for (const n of fromBranch(p.ref)) {
            await announce(n, `Branch ${link(`\`${p.ref}\``, branchUrl(p.ref))} was created by **${p.sender?.login}**.`, {
                url: branchUrl(p.ref),
                name: `Branch ${p.ref}`,
            });
        }
    }
    else if (event === "push" && !p.deleted && String(p.ref).startsWith("refs/heads/")) {
        const branch = String(p.ref).slice("refs/heads/".length);
        const commits = p.commits ?? [];
        const byTicket = new Map();
        for (const c of commits) {
            for (const n of new Set([...fromBranch(branch), ...fromText(c.message)])) {
                byTicket.set(n, [...(byTicket.get(n) ?? []), c]);
            }
        }
        for (const [n, list] of byTicket) {
            const lines = list
                .slice(0, 10)
                .map((c) => `• ${link(`\`${c.id.slice(0, 7)}\``, c.url)} ${firstLine(c.message)} - ${c.author?.name ?? "?"}`);
            const more = list.length > 10 ? `\n... and ${list.length - 10} more` : "";
            await announce(n, `${list.length} commit(s) on ${link(`\`${branch}\``, branchUrl(branch))}:\n${lines.join("\n")}${more}`, { url: branchUrl(branch), name: `Branch ${branch}` });
        }
    }
    else if (event === "pull_request") {
        const pr = p.pull_request;
        const action = p.action;
        const label = action === "closed" ? (pr.merged ? "merged" : "closed") : action;
        if (!["opened", "reopened", "ready_for_review", "closed"].includes(action))
            return;
        const ticketNumbers = new Set([...fromBranch(pr.head.ref), ...fromText(pr.title)]);
        for (const n of ticketNumbers) {
            await announce(n, `Pull request ${link(`#${pr.number} ${pr.title}`, pr.html_url)} (\`${pr.head.ref}\` -> \`${pr.base.ref}\`) ${label} by **${p.sender?.login}**.`, action === "opened" ? { url: pr.html_url, name: `PR #${pr.number}: ${pr.title}` } : undefined);
        }
    }
}

import { ChannelType, Client, GatewayIntentBits, } from "discord.js";
import { config } from "./config.js";
import { state } from "./state.js";
import { labelName, trello } from "./trello.js";
const DISCORD_PREFIX = "[Discord] ";
export const BOT_PREFIX = "[Bot] ";
// Comments written by earlier versions used emoji prefixes.
const isBotComment = (t) => /^(\[Discord\] |\[Bot\] |\u{1F4AC} |\u{1F916} )/u.test(t);
const THREAD_MARKER = "discord-thread:";
export const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
    ],
});
async function forum() {
    const ch = await client.channels.fetch(config.forumChannelId);
    if (!ch || ch.type !== ChannelType.GuildForum)
        throw new Error("DISCORD_FORUM_CHANNEL_ID is not a forum channel");
    return ch;
}
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
let tagLock = Promise.resolve();
/** Maps tag names to forum tag ids, creating missing tags (serialized, as it rewrites the tag list). */
function ensureTags(names) {
    const run = async () => {
        try {
            let f = await forum();
            const ids = [];
            for (const raw of names) {
                const name = cut(raw, 20);
                let tag = f.availableTags.find((t) => t.name.toLowerCase() === name.toLowerCase());
                if (!tag && f.availableTags.length < 20) {
                    await f.setAvailableTags([...f.availableTags, { name }]);
                    f = await forum();
                    tag = f.availableTags.find((t) => t.name.toLowerCase() === name.toLowerCase());
                }
                if (tag)
                    ids.push(tag.id);
            }
            return ids;
        }
        catch (e) {
            console.warn("Could not create/apply tags (needs Manage Channels):", e.message);
            return [];
        }
    };
    const p = tagLock.then(run, run);
    tagLock = p;
    return p;
}
async function tagNames(ids) {
    const f = await forum();
    return ids.map((id) => f.availableTags.find((t) => t.id === id)?.name).filter((n) => !!n);
}
/** Cards in this list are not synced to Discord. */
const isIgnoredList = (name) => !!name && /^information$/i.test(name.trim());
const statusName = (n) => (/^update\b/i.test(n.trim()) ? "Update" : n);
/** Forum tag ids that represent a Trello list (status), as opposed to labels. */
async function statusTagIds() {
    const f = await forum();
    const names = (await trello.getLists()).map((l) => cut(statusName(l.name), 20).toLowerCase());
    return f.availableTags.filter((t) => names.includes(t.name.toLowerCase())).map((t) => t.id);
}
async function findOrCreateLabel(name) {
    const labels = await trello.getBoardLabels();
    const hit = labels.find((l) => labelName(l).toLowerCase() === name.toLowerCase() || labelName(l).slice(0, 20).toLowerCase() === name.toLowerCase());
    return hit ?? trello.createLabel(name);
}
export async function getThread(cardId) {
    const id = state.threadForCard(cardId);
    if (!id)
        return null;
    const ch = await client.channels.fetch(id).catch(() => null);
    return ch && ch.isThread() ? ch : null;
}
/** Posts into a thread; threads that were closed stay closed afterwards. */
export async function say(thread, content) {
    const wasClosed = thread.archived || thread.locked;
    if (thread.archived)
        await thread.setArchived(false);
    await thread.send({ content: cut(content, 2000), allowedMentions: { parse: [] } });
    if (wasClosed)
        await thread.setArchived(true);
}
/** Keeps one bot-owned info message per thread (status, assignees, labels) and edits it in place. */
export async function refreshInfo(thread, cardId) {
    const full = await trello.getCard(cardId);
    const starter = await thread.fetchStarterMessage().catch(() => null);
    const botStarter = !!starter && starter.author.id === client.user?.id;
    const lines = [
        ticketInfo(full.idShort, full.shortUrl),
        `**Assigned:** ${(full.members ?? []).map((m) => m.fullName || m.username).join(", ") || "-"}`,
    ];
    if (botStarter) {
        const d = cleanDesc(full.desc);
        if (d)
            lines.push("", d);
    }
    const content = cut(lines.join("\n"), 2000);
    const [statusId] = await ensureTags([full.list?.name].filter(Boolean).map(statusName));
    if (statusId) {
        const old = await statusTagIds();
        const want = [...thread.appliedTags.filter((t) => !old.includes(t)).slice(0, 4), statusId];
        const cur = thread.appliedTags;
        if (want.length !== cur.length || want.some((t) => !cur.includes(t))) {
            if (thread.archived)
                await thread.setArchived(false);
            await thread.setAppliedTags(want);
        }
    }
    const wasClosed = thread.archived || thread.locked;
    if (thread.archived)
        await thread.setArchived(false);
    const opts = { content, allowedMentions: { parse: [] } };
    let msgId = botStarter ? thread.id : state.infoMsgFor(thread.id);
    let msg = msgId ? await thread.messages.fetch(msgId).catch(() => null) : null;
    if (msg) {
        if (msg.content !== content)
            await msg.edit(opts);
    }
    else {
        msg = await thread.send(opts);
        state.setInfoMsg(thread.id, msg.id);
    }
    if (wasClosed)
        await thread.setArchived(true);
}
const stripNumber = (name) => name.replace(/^#\d+ /, "");
const ticketTitle = (n, name) => cut(n ? `#${n} ${stripNumber(name)}` : name, 100);
const trelloTitle = (n, name) => `#${n} ${stripNumber(name)}`;
const ticketInfo = (n, url) => `Trello ticket ${n ? `#${n}` : ""}: ${url}`;
const cleanDesc = (desc) => desc.replace(/\n*discord-thread:\d+\s*$/, "").trim();
/** Starter message of a Trello-created post mirrors the card description. */
function starterContent(n, url, desc) {
    return cut(`${ticketInfo(n, url)}\n\n${cleanDesc(desc)}`.trim(), 2000);
}
/** Lists whose cards count as finished: the thread gets closed there. */
const isClosingList = (name) => !!name && /^(discarded|update\b)/i.test(name.trim());
async function closeThread(thread, closed) {
    if (closed) {
        await thread.setLocked(true);
        await thread.setArchived(true);
    }
    else {
        await thread.setArchived(false);
        await thread.setLocked(false);
    }
}
// ---------- Trello -> Discord ----------
export async function handleTrelloAction(a) {
    if (!state.markAction(a.id))
        return;
    const card = a.data.card;
    if (!card)
        return;
    const who = a.memberCreator?.fullName || a.memberCreator?.username || "Trello";
    if (a.type === "createCard" || (a.type === "updateCard" && a.data.listAfter && !state.threadForCard(card.id))) {
        if (state.threadForCard(card.id))
            return;
        const full = await trello.getCard(card.id);
        if (isIgnoredList(full.list?.name))
            return;
        const m = full.desc.match(new RegExp(`${THREAD_MARKER}(\\d+)`));
        if (m) {
            // Card was created from a Discord thread by this bot
            state.link(card.id, m[1]);
            return;
        }
        const f = await forum();
        const post = await f.threads.create({
            name: ticketTitle(full.idShort, full.name),
            message: { content: starterContent(full.idShort, full.shortUrl, full.desc) },
            appliedTags: (await ensureTags(full.labels.map(labelName))).slice(0, 5),
        });
        state.link(card.id, post.id);
        await refreshInfo(post, card.id).catch(console.error);
        if (full.name !== trelloTitle(full.idShort, full.name)) {
            await trello.updateCard(card.id, { name: trelloTitle(full.idShort, full.name) }).catch(console.error);
        }
        return;
    }
    const thread = await getThread(card.id);
    if (!thread)
        return;
    if (a.type === "addLabelToCard" || a.type === "removeLabelFromCard") {
        if (!a.data.label)
            return;
        const [id] = await ensureTags(a.type === "addLabelToCard" ? [labelName(a.data.label)] : []);
        const current = [...thread.appliedTags];
        if (a.type === "addLabelToCard") {
            if (id && !current.includes(id) && current.length < 5)
                await thread.setAppliedTags([...current, id]);
        }
        else {
            const f = await forum();
            const name = cut(labelName(a.data.label), 20).toLowerCase();
            const rm = f.availableTags.find((t) => t.name.toLowerCase() === name)?.id;
            if (rm && current.includes(rm))
                await thread.setAppliedTags(current.filter((t) => t !== rm));
        }
        await refreshInfo(thread, card.id);
    }
    else if (a.type === "addMemberToCard" || a.type === "removeMemberFromCard") {
        await refreshInfo(thread, card.id);
    }
    else if (a.type === "commentCard") {
        const text = a.data.text ?? "";
        if (isBotComment(text))
            return; // came from the bot
        await say(thread, `**${who}** (Trello): ${text}`);
    }
    else if (a.type === "updateCard") {
        const old = a.data.old;
        if (old?.idLabels) {
            const full = await trello.getCard(card.id);
            const want = (await ensureTags(full.labels.map(labelName))).slice(0, 5);
            const statusIds = await statusTagIds();
            const cur = thread.appliedTags.filter((t) => !statusIds.includes(t));
            if (want.length !== cur.length || want.some((t) => !cur.includes(t)))
                await thread.setAppliedTags([...want, ...thread.appliedTags.filter((t) => statusIds.includes(t))].slice(0, 5));
            await refreshInfo(thread, card.id);
        }
        if (old?.name !== undefined && card.idShort) {
            const wanted = ticketTitle(card.idShort, card.name);
            if (thread.name !== wanted)
                await thread.setName(wanted);
            if (card.name !== trelloTitle(card.idShort, card.name)) {
                await trello.updateCard(card.id, { name: trelloTitle(card.idShort, card.name) });
            }
        }
        if (old?.desc !== undefined) {
            await refreshInfo(thread, card.id);
        }
        if (a.data.listAfter) {
            const closing = isClosingList(a.data.listAfter.name);
            await refreshInfo(thread, card.id);
            if (!card.closed)
                await closeThread(thread, closing);
        }
        if (old?.closed !== undefined) {
            await refreshInfo(thread, card.id);
            if (card.closed) {
                await closeThread(thread, true);
            }
            else {
                const listName = a.data.list?.name ?? a.data.listAfter?.name;
                await closeThread(thread, isClosingList(listName));
            }
        }
    }
}
// ---------- Discord -> Trello ----------
client.on("threadCreate", async (thread, isNew) => {
    if (!isNew || thread.parentId !== config.forumChannelId)
        return;
    try {
        let starter = null;
        for (let i = 0; i < 5 && !starter; i++) {
            starter = await thread.fetchStarterMessage().catch(() => null);
            if (!starter)
                await new Promise((r) => setTimeout(r, 1000));
        }
        if (starter?.author.bot)
            return;
        const owner = starter?.member?.displayName || starter?.author.username || "Discord";
        const files = starter ? [...starter.attachments.values()].map((x) => x.url) : [];
        const desc = [
            `Created by **${owner}** in Discord: ${thread.url}`,
            starter?.content ?? "",
            ...files,
            `\n${THREAD_MARKER}${thread.id}`,
        ].join("\n\n");
        const card = await trello.createCard(config.defaultListId, stripNumber(thread.name), desc);
        // Link before the webhook can race us; the marker in desc covers the other direction.
        state.link(card.id, thread.id);
        await trello.updateCard(card.id, { name: trelloTitle(card.idShort, thread.name) }).catch(console.error);
        await thread.setName(ticketTitle(card.idShort, thread.name)).catch(console.error);
        const statusIds = await statusTagIds();
        for (const name of await tagNames(thread.appliedTags.filter((t) => !statusIds.includes(t)))) {
            await trello.addLabel(card.id, (await findOrCreateLabel(name)).id).catch(console.error);
        }
        await refreshInfo(thread, card.id);
    }
    catch (e) {
        console.error("threadCreate failed", e);
    }
});
client.on("messageCreate", async (msg) => {
    if (msg.author.bot || !msg.channel.isThread())
        return;
    if (msg.channel.parentId !== config.forumChannelId)
        return;
    if (msg.id === msg.channel.id)
        return; // starter message is part of the card description
    const cardId = state.cardForThread(msg.channel.id);
    if (!cardId)
        return;
    try {
        const files = [...msg.attachments.values()].map((x) => x.url);
        const body = [msg.content, ...files].filter(Boolean).join("\n");
        if (!body)
            return;
        await trello.addComment(cardId, `${DISCORD_PREFIX}**${msg.member?.displayName || msg.author.username}**:\n${body}`);
    }
    catch (e) {
        console.error("messageCreate failed", e);
    }
});
client.on("threadUpdate", async (oldT, newT) => {
    if (newT.parentId !== config.forumChannelId)
        return;
    const cardId = state.cardForThread(newT.id);
    if (!cardId)
        return;
    try {
        const card = await trello.getCard(cardId);
        const plain = stripNumber(newT.name);
        const wantedTrello = trelloTitle(card.idShort, plain);
        if (oldT.name !== newT.name && card.name !== wantedTrello) {
            await trello.updateCard(cardId, { name: wantedTrello });
        }
        if (oldT.name !== newT.name && newT.name !== ticketTitle(card.idShort, plain)) {
            await newT.setName(ticketTitle(card.idShort, plain));
        }
        const statusIds = await statusTagIds();
        const added = newT.appliedTags.filter((t) => !oldT.appliedTags.includes(t) && !statusIds.includes(t));
        const removed = oldT.appliedTags.filter((t) => !newT.appliedTags.includes(t) && !statusIds.includes(t));
        if (!added.length && !removed.length)
            return;
        const has = (n) => card.labels.find((l) => labelName(l).slice(0, 20).toLowerCase() === n.toLowerCase());
        for (const n of await tagNames(added)) {
            if (!has(n))
                await trello.addLabel(cardId, (await findOrCreateLabel(n)).id);
        }
        for (const n of await tagNames(removed)) {
            const l = has(n);
            if (l)
                await trello.removeLabel(cardId, l.id);
        }
    }
    catch (e) {
        console.error("threadUpdate failed", e);
    }
});

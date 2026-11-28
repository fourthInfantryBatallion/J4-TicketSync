function req(name) {
    const v = process.env[name];
    if (!v)
        throw new Error(`Missing env var ${name}`);
    return v;
}
export const config = {
    discordToken: req("DISCORD_TOKEN"),
    forumChannelId: req("DISCORD_FORUM_CHANNEL_ID"),
    trelloKey: req("TRELLO_API_KEY"),
    trelloToken: req("TRELLO_TOKEN"),
    trelloSecret: process.env.TRELLO_API_SECRET || "",
    githubSecret: process.env.GITHUB_WEBHOOK_SECRET || "",
    boardId: req("TRELLO_BOARD_ID"),
    defaultListId: req("TRELLO_DEFAULT_LIST_ID"),
    publicUrl: (process.env.PUBLIC_URL || "").replace(/\/$/, ""),
    port: Number(process.env.PORT || 3000),
    pollSeconds: Number(process.env.POLL_INTERVAL_SECONDS || 20),
    dataFile: process.env.DATA_FILE || "data/state.json",
};

// Stands in for webR in the MCP server's build, which never runs R (ProjectFile bans it).
export class WebR
{
    public constructor()
    {
        throw new Error("R can't be run here");
    }
}
export class RObject
{
}
export const ChannelType = {};

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { env } from "@/lib/env";
import { SourceError } from "./http";

export const IdeaSchema = z.object({
  channel: z.string().min(2).max(60),
  idea: z.string().min(20).max(600),
  reach: z.string().min(1).max(40),
  cost: z.string().min(1).max(40),
  confidence: z.enum(["High", "Medium", "Low"]),
});
export type Idea = z.infer<typeof IdeaSchema>;

export type CampaignBrief = {
  title: string; language: string; genres: string[]; releaseDate: string | null; daysToRelease: number | null;
  overview: string | null; pulse: number | null; pulseTrend: string; views: number | null;
  sentiment: { positive: number; neutral: number; negative: number } | null;
  topCities: { city: string; value: number }[];
  moments: { at: string; label: string; share: number }[];
  forecast: { low: number; high: number } | null;
};

const tool: Anthropic.Tool = {
  name: "save_campaign_ideas",
  description: "Save the campaign ideas for this film.",
  input_schema: {
    type: "object",
    properties: {
      ideas: {
        type: "array", minItems: 4, maxItems: 5,
        items: {
          type: "object",
          properties: {
            channel: { type: "string", description: "Channel, e.g. Instagram Reels, YouTube pre-roll, theatre lobby, regional press" },
            idea: { type: "string", description: "One or two concrete sentences: what to make, who to target, where" },
            reach: { type: "string", description: "Expected reach range, e.g. 6–9M" },
            cost: { type: "string", description: "Indicative cost range in rupees, e.g. ₹18–24L" },
            confidence: { type: "string", enum: ["High", "Medium", "Low"] },
          },
          required: ["channel", "idea", "reach", "cost", "confidence"],
        },
      },
    },
    required: ["ideas"],
  },
};

export async function generateCampaignIdeas(brief: CampaignBrief): Promise<{ ideas: Idea[]; model: string }> {
  if (!env.ANTHROPIC_API_KEY) throw new SourceError("Claude", 0, "ANTHROPIC_API_KEY is not set");
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com", timeout: 60_000, maxRetries: 2 });

  let res: Anthropic.Message;
  try {
    res = await client.messages.create({
    model: env.ANTHROPIC_MODEL,
    max_tokens: 1500,
    system:
      "You are a film marketing strategist for Indian theatrical releases. Use only the data provided. " +
      "Ground every idea in a specific signal from it (a city, a trailer moment, sentiment, timing). " +
      "Reach and cost are planning estimates for the Indian market; keep them realistic and say Low confidence when the data is thin.",
    tools: [tool],
    tool_choice: { type: "tool", name: tool.name },
    messages: [{ role: "user", content: `Film data (JSON):\n${JSON.stringify(brief, null, 2)}\n\nSuggest 4 campaign moves for the period before release.` }],
    });
  } catch (e) {
    // Log the provider's detail on the server; show users a short, safe message.
    console.error("Claude request failed", e);
    const status = e instanceof Anthropic.APIError ? e.status ?? 0 : 0;
    const reason = status === 401 ? "the API key was rejected" : status === 429 ? "rate limit reached, try again shortly" : status >= 500 ? "the service is busy, try again shortly" : "the request failed";
    throw new SourceError("Claude", status, reason);
  }

  const block = res.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") throw new SourceError("Claude", 0, "No ideas returned");
  const parsed = z.object({ ideas: z.array(IdeaSchema).min(1).max(5) }).safeParse(block.input);
  if (!parsed.success) throw new SourceError("Claude", 0, "Ideas did not match the expected format");
  return { ideas: parsed.data.ideas, model: res.model };
}

/**
 * Ask Claude for structured output through a single forced tool call, validated with zod.
 * Used by the trailer optimizer, partner proposals and the marketing autopilot.
 */
export async function askClaudeTool<T>(opts: {
  system: string; user: string; toolName: string; description: string;
  inputSchema: Anthropic.Tool["input_schema"]; parse: z.ZodType<T>; maxTokens?: number;
}): Promise<{ data: T; model: string }> {
  if (!env.ANTHROPIC_API_KEY) throw new SourceError("Claude", 0, "ANTHROPIC_API_KEY is not set");
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com", timeout: 90_000, maxRetries: 2 });
  let res: Anthropic.Message;
  try {
    res = await client.messages.create({
      model: env.ANTHROPIC_MODEL,
      max_tokens: opts.maxTokens ?? 2500,
      system: opts.system,
      tools: [{ name: opts.toolName, description: opts.description, input_schema: opts.inputSchema }],
      tool_choice: { type: "tool", name: opts.toolName },
      messages: [{ role: "user", content: opts.user }],
    });
  } catch (e) {
    console.error("Claude request failed", e);
    const status = e instanceof Anthropic.APIError ? e.status ?? 0 : 0;
    const reason = status === 401 ? "the API key was rejected" : status === 429 ? "rate limit reached, try again shortly" : status >= 500 ? "the service is busy, try again shortly" : "the request failed";
    throw new SourceError("Claude", status, reason);
  }
  const block = res.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") throw new SourceError("Claude", 0, "No answer returned");
  const parsed = opts.parse.safeParse(block.input);
  if (!parsed.success) throw new SourceError("Claude", 0, "The answer did not match the expected format");
  return { data: parsed.data, model: res.model };
}

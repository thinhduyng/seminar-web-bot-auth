// User-Agent allowlist: accept if the User-Agent matches one of N regexes.
// 1 regex is the test bot; the others mimic real crawler patterns. The bot regex is
// placed LAST so legitimate traffic pays for evaluating the whole list (worst case).
const FILLER = [
  "Googlebot", "bingbot", "DuckDuckBot", "Baiduspider", "YandexBot", "Slurp", "Applebot", "facebookexternalhit",
  "Twitterbot", "LinkedInBot", "Pinterestbot", "AhrefsBot", "SemrushBot", "MJ12bot", "DotBot", "PetalBot",
  "SeznamBot", "Sogou", "Exabot", "ia_archiver", "CCBot", "GPTBot", "ClaudeBot", "PerplexityBot", "Bytespider",
  "Amazonbot", "anthropic-ai", "cohere-ai", "Diffbot", "Discordbot", "Slackbot", "TelegramBot", "WhatsApp",
  "redditbot", "Embedly", "Quora Link Preview", "SkypeUriPreview", "Qwantify", "MojeekBot", "BLEXBot",
  "Barkrowler", "DataForSeoBot", "serpstatbot", "ZoominfoBot", "Neevabot", "YisouSpider", "coccocbot",
  "Mail.RU_Bot", "Yeti", "NaverBot",
];

function escape(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

export function buildUaAllowlist(size = 50) {
  const list = [];
  for (let i = 0; list.length < size - 1; i++) {
    const name = FILLER[i % FILLER.length] + (i >= FILLER.length ? `-${Math.floor(i / FILLER.length)}` : "");
    list.push(new RegExp(`(?:^|[\\s;(])${escape(name)}/\\d+(?:\\.\\d+)*`, "i"));
  }
  list.push(/^LabBot\/1\.0 \(\+https:\/\/bot\.lab\.test\)$/);
  return list;
}

export async function createAuth({ uaAllowlistSize = 50 } = {}) {
  const list = buildUaAllowlist(uaAllowlistSize);
  return {
    name: "ua",
    check(req) {
      const ua = req.headers["user-agent"];
      if (typeof ua !== "string") return { ok: false, reason: "no-user-agent" };
      for (let i = 0; i < list.length; i++) if (list[i].test(ua)) return { ok: true, reason: "ua-match" };
      return { ok: false, reason: "ua-not-allowed" };
    },
    async reset() {},
    async close() {},
  };
}

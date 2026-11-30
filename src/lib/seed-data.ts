import type {
  Category,
  Channel,
  Entity,
  Priority,
  Sentiment,
} from "@/db/schema";

/** Small deterministic PRNG so seeds and benchmarks are reproducible. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Template = {
  body: (n: number) => string;
  category: Category;
  priority: Priority;
  sentiment: Sentiment;
  summary: string;
  reply: string;
  entities: (n: number) => Entity[];
};

const TEMPLATES: Template[] = [
  {
    body: (n) =>
      `Hi, I was charged twice for order #${n} this morning. Please refund the duplicate payment of $49.`,
    category: "billing",
    priority: "high",
    sentiment: "negative",
    summary: "Customer was charged twice for one order and wants the duplicate refunded.",
    reply: "Sorry about the double charge. I have flagged the duplicate payment for a refund and will confirm once it is processed.",
    entities: (n) => [
      { type: "order_id", value: `#${n}` },
      { type: "amount", value: "$49" },
    ],
  },
  {
    body: () =>
      "The export button on the reports page does nothing since yesterday. No error, the file just never downloads.",
    category: "bug",
    priority: "medium",
    sentiment: "neutral",
    summary: "Report export stopped working silently since yesterday.",
    reply: "Thanks for the report. Could you tell me which browser you use? We are looking into the export issue now.",
    entities: () => [{ type: "product", value: "reports export" }],
  },
  {
    body: () =>
      "Our whole team is locked out, the dashboard returns a 500 error for everyone. We have a client demo in an hour!!",
    category: "bug",
    priority: "urgent",
    sentiment: "negative",
    summary: "Dashboard returns 500 for the whole team right before a client demo.",
    reply: "I have escalated this to our on-call engineer right now. I will update you within 15 minutes.",
    entities: () => [{ type: "product", value: "dashboard" }],
  },
  {
    body: () =>
      "Would be great if we could schedule reports to be emailed every Monday. Love the product otherwise!",
    category: "feature_request",
    priority: "low",
    sentiment: "positive",
    summary: "Request for scheduled weekly report emails.",
    reply: "Thank you, that is a great idea. I have added your vote for scheduled report emails.",
    entities: () => [{ type: "product", value: "scheduled reports" }],
  },
  {
    body: (n) =>
      `I need to change the login email on my account to finance${n}@acme.io, the old address no longer exists.`,
    category: "account",
    priority: "medium",
    sentiment: "neutral",
    summary: "Customer wants to change the login email because the old one was deleted.",
    reply: "I can help with that. For security, please confirm the request from the new address and I will update it.",
    entities: (n) => [{ type: "email", value: `finance${n}@acme.io` }],
  },
  {
    body: () => "Do you have an office in Berlin? We might visit next month.",
    category: "other",
    priority: "low",
    sentiment: "neutral",
    summary: "Question about a Berlin office for a possible visit.",
    reply: "We are fully remote, but we would be happy to set up a video call instead.",
    entities: () => [],
  },
  {
    body: (n) =>
      `Invoice INV-${n} shows the old VAT number. Can you reissue it before the end of the month?`,
    category: "billing",
    priority: "medium",
    sentiment: "neutral",
    summary: "Invoice has an outdated VAT number and needs reissuing before month end.",
    reply: "Of course. Please send the correct VAT number and I will reissue the invoice today.",
    entities: (n) => [{ type: "order_id", value: `INV-${n}` }],
  },
];

const NAMES = [
  "Maya Cohen",
  "Lukas Berzins",
  "Sofia Rossi",
  "Daniel Levi",
  "Ana Pereira",
  "Tom Becker",
  "Elif Kaya",
  "Noah Smith",
];

export type SeedRow = {
  customerName: string;
  channel: Channel;
  body: string;
  createdAt: Date;
  triage: {
    category: Category;
    priority: Priority;
    sentiment: Sentiment;
    summary: string;
    suggestedReply: string;
    entities: Entity[];
  };
};

/** Generates `count` messages spread over the last 90 days, newest first. */
export function generateSeedRows(count: number, seed = 42): SeedRow[] {
  const rand = mulberry32(seed);
  const pick = <T,>(items: readonly T[]) => items[Math.floor(rand() * items.length)];
  const now = Date.UTC(2026, 10, 30, 12, 0, 0);
  const span = 90 * 24 * 60 * 60 * 1000;

  const rows: SeedRow[] = [];
  for (let i = 0; i < count; i++) {
    const template = pick(TEMPLATES);
    const n = 10000 + Math.floor(rand() * 89999);
    rows.push({
      customerName: pick(NAMES),
      channel: pick(["email", "chat", "form"] as const),
      body: template.body(n),
      createdAt: new Date(now - Math.floor(rand() * span)),
      triage: {
        category: template.category,
        priority: template.priority,
        sentiment: template.sentiment,
        summary: template.summary,
        suggestedReply: template.reply,
        entities: template.entities(n),
      },
    });
  }
  return rows;
}

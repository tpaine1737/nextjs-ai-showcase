/**
 * Plain SQL migrations, applied in order and recorded in `_migrations`.
 * Kept in code (not files) so the same list runs on PGlite, on a real
 * Postgres server and inside tests without a separate migration step.
 */
export const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: "0001_init",
    sql: `
      CREATE TYPE channel AS ENUM ('email', 'chat', 'form');
      CREATE TYPE category AS ENUM ('billing', 'bug', 'feature_request', 'account', 'other');
      CREATE TYPE priority AS ENUM ('low', 'medium', 'high', 'urgent');
      CREATE TYPE sentiment AS ENUM ('negative', 'neutral', 'positive');

      CREATE TABLE messages (
        id serial PRIMARY KEY,
        customer_name text NOT NULL,
        channel channel NOT NULL,
        body text NOT NULL,
        idempotency_key text UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE triages (
        id serial PRIMARY KEY,
        message_id integer NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
        category category NOT NULL,
        priority priority NOT NULL,
        sentiment sentiment NOT NULL,
        summary text NOT NULL,
        suggested_reply text NOT NULL,
        entities jsonb NOT NULL,
        provider text NOT NULL,
        model text NOT NULL,
        attempts integer NOT NULL,
        latency_ms integer NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: "0002_inbox_indexes",
    sql: `
      -- Cursors are built from JS Dates (millisecond precision). Store the
      -- sort key at the same precision so a cursor matches its row exactly.
      ALTER TABLE messages ALTER COLUMN created_at TYPE timestamptz(3);
      CREATE INDEX IF NOT EXISTS messages_created_at_id_idx ON messages (created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS triages_category_priority_idx ON triages (category, priority);
    `,
  },
];

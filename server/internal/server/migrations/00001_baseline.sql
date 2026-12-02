-- +goose Up
CREATE TABLE IF NOT EXISTS documents (
  id         TEXT PRIMARY KEY,
  format     TEXT NOT NULL,
  name       TEXT NOT NULL,
  root_ids   TEXT NOT NULL,           -- JSON array
  version    INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  archived   INTEGER NOT NULL DEFAULT 0, -- 1: hidden from the overview and list_workspaces
  folder_id  TEXT NOT NULL DEFAULT ''    -- overview folder, empty = root
);
CREATE TABLE IF NOT EXISTS folders (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
  doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  name   TEXT NOT NULL,
  ord    INTEGER NOT NULL,            -- insertion order (JSON key order)
  value  TEXT NOT NULL,               -- JSON string or number
  PRIMARY KEY (doc_id, name)
);
CREATE TABLE IF NOT EXISTS modes (
  doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  name   TEXT NOT NULL,               -- theme mode (document.modes key)
  ord    INTEGER NOT NULL,            -- insertion order (JSON key order)
  tokens TEXT NOT NULL,               -- JSON object: the tokens this mode overrides
  PRIMARY KEY (doc_id, name)
);
CREATE TABLE IF NOT EXISTS token_meta (
  doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  name   TEXT NOT NULL,
  ord    INTEGER NOT NULL,            -- insertion order of document.tokenMeta
  meta   TEXT NOT NULL,               -- JSON object: type and collection
  PRIMARY KEY (doc_id, name)
);
CREATE TABLE IF NOT EXISTS assets (
  doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  name   TEXT NOT NULL,
  ord    INTEGER NOT NULL,            -- insertion order of document.assets
  src    TEXT NOT NULL,               -- the asset data URI
  PRIMARY KEY (doc_id, name)
);
CREATE TABLE IF NOT EXISTS nodes (
  doc_id    TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  id        TEXT NOT NULL,
  ord       INTEGER NOT NULL,         -- insertion order of doc.nodes
  parent_id TEXT,
  type      TEXT NOT NULL,
  name      TEXT NOT NULL,
  data      TEXT NOT NULL,            -- the validated node as JSON
  PRIMARY KEY (doc_id, id)
);
CREATE INDEX IF NOT EXISTS nodes_parent ON nodes(doc_id, parent_id);
CREATE TABLE IF NOT EXISTS history (
  doc_id  TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  stack   TEXT NOT NULL CHECK (stack IN ('undo', 'redo')),
  seq     INTEGER NOT NULL,
  actor   TEXT NOT NULL,
  label   TEXT NOT NULL,
  ops     TEXT NOT NULL,              -- JSON array of the original ops
  inverse TEXT NOT NULL,              -- JSON array of the ops that revert them
  at      INTEGER NOT NULL,           -- Unix ms
  meta    TEXT NOT NULL DEFAULT '',   -- JSON: ord, mark, by, keys, wide (see historyMeta)
  PRIMARY KEY (doc_id, stack, seq)
);
CREATE TABLE IF NOT EXISTS covers (
  doc_id     TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  mime       TEXT NOT NULL,           -- image/png, image/jpeg, image/webp or image/gif
  data       BLOB NOT NULL,
  updated_at INTEGER NOT NULL         -- Unix ms (cache-busting key of the cover URL)
);
CREATE TABLE IF NOT EXISTS workspace_ops (
  seq        INTEGER PRIMARY KEY AUTOINCREMENT,
  at         INTEGER NOT NULL,           -- Unix ms
  actor      TEXT NOT NULL,              -- "user" or the MCP agent name
  op         TEXT NOT NULL,              -- create | rename | open | delete
  doc_id     TEXT NOT NULL,
  doc_name   TEXT NOT NULL,              -- the name at the time of the operation
  detail     TEXT NOT NULL DEFAULT '{}'  -- JSON: for a delete, what went with it
);
CREATE INDEX IF NOT EXISTS workspace_ops_recent ON workspace_ops(seq DESC);
CREATE TABLE IF NOT EXISTS history_steps (
  seq    INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  kind   TEXT NOT NULL CHECK (kind IN ('undo', 'redo')),
  actor  TEXT NOT NULL,              -- "user" (canvas) or the MCP agent name
  label  TEXT NOT NULL,              -- label of the transaction that was moved
  at     INTEGER NOT NULL            -- Unix ms
);
CREATE INDEX IF NOT EXISTS history_steps_doc ON history_steps(doc_id, seq DESC);
CREATE TABLE IF NOT EXISTS doc_changes (
  doc_id  TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,           -- the version this write produced
  change  TEXT NOT NULL,              -- JSON: the keys it set or deleted per map, and whether name or rootIds changed
  PRIMARY KEY (doc_id, version)
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pins (
  id          TEXT PRIMARY KEY,
  doc_id      TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  n           INTEGER NOT NULL,           -- number shown on the pin, per workspace
  page_id     TEXT NOT NULL DEFAULT '',   -- page the pin is on ('' when the document has no pages)
  node_id     TEXT NOT NULL DEFAULT '',   -- target node ('' for an area)
  region      TEXT NOT NULL,              -- JSON {x,y,width,height} in canvas coordinates
  text        TEXT NOT NULL,
  author      TEXT NOT NULL,              -- "user" (canvas, HTTP API) or "agent:<name>"
  status      TEXT NOT NULL CHECK (status IN ('open', 'claimed', 'resolved', 'deleted')),
  claimed_by  TEXT NOT NULL DEFAULT '',
  reply       TEXT NOT NULL DEFAULT '',
  resolved_by TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,           -- Unix ms
  updated_at  INTEGER NOT NULL,           -- Unix ms
  rev         INTEGER NOT NULL            -- global change counter: what wait_for_pins and /ws follow
);
CREATE INDEX IF NOT EXISTS pins_doc ON pins(doc_id, status);
CREATE INDEX IF NOT EXISTS pins_rev ON pins(rev);
CREATE TABLE IF NOT EXISTS pin_replies (
  id         TEXT PRIMARY KEY,
  pin_id     TEXT NOT NULL REFERENCES pins(id) ON DELETE CASCADE,
  author     TEXT NOT NULL,
  text       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pin_replies_pin ON pin_replies(pin_id, created_at);

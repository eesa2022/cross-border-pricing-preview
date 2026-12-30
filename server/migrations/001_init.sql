-- 业务单据：一条业务记录一行，data 是完整内容（用 json 而不是 jsonb，字段顺序原样保留，方案比对才准确）。唯一编号由业务层生成，(kind, id) 全局唯一
CREATE TABLE records (
  kind text NOT NULL,
  id text NOT NULL,
  ord double precision NOT NULL,
  data json NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT '',
  PRIMARY KEY (kind, id)
);
CREATE INDEX records_order ON records ((data->>'orderId')) WHERE (data->>'orderId') IS NOT NULL;
-- 单号不能重复：即使程序有错，数据库也会拦下
CREATE UNIQUE INDEX records_no ON records (kind, (data->>'no')) WHERE (data->>'no') IS NOT NULL;
-- 修改历史：每次变更前的内容，追查和恢复用
CREATE TABLE record_history (
  hid bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL, id text NOT NULL, version integer NOT NULL, data json NOT NULL,
  at timestamptz NOT NULL DEFAULT now(), by_user text NOT NULL, action text NOT NULL
);
CREATE INDEX record_history_key ON record_history (kind, id, version);
CREATE TABLE meta (key text PRIMARY KEY, value json NOT NULL);
-- 审计日志：只能追加
CREATE TABLE audit (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id text NOT NULL UNIQUE, at timestamptz NOT NULL, who text NOT NULL, act text NOT NULL, ok boolean NOT NULL, data json NOT NULL
);
CREATE FUNCTION append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '审计日志不能修改或删除'; END $$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit FOR EACH ROW EXECUTE FUNCTION append_only();
-- 登录
CREATE TABLE credentials (
  user_id text PRIMARY KEY, hash text NOT NULL, must_change boolean NOT NULL DEFAULT true,
  fails integer NOT NULL DEFAULT 0, locked_until timestamptz, changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY, user_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL, ip text NOT NULL DEFAULT '', agent text NOT NULL DEFAULT ''
);
CREATE INDEX sessions_user ON sessions (user_id);
-- 同一次提交只执行一次
CREATE TABLE idempotency (
  user_id text NOT NULL, key text NOT NULL, name text NOT NULL, response json NOT NULL, at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, key)
);
-- 附件的登记信息，文件内容存磁盘
CREATE TABLE files (
  id text PRIMARY KEY, name text NOT NULL, mime text NOT NULL, size integer NOT NULL, sha256 text NOT NULL, by_user text NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
-- 核价页的个人草稿和生产货单
CREATE TABLE prefs (user_id text NOT NULL, key text NOT NULL, value json NOT NULL, at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, key));

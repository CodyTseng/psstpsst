import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const migrationDirectory = `${process.cwd()}/src/db/migrations`;
const migration = '0097_conversation-history-deletion.sql';

it('purges legacy deleted history but keeps newer activity and the original group roster', () => {
  const sqlite = new DatabaseSync(':memory:');
  const account = 'a'.repeat(64);
  const peer = 'b'.repeat(64);
  const third = 'c'.repeat(64);
  const hash = 'ab'.repeat(32);
  const run = (name: string) => {
    const source = readFileSync(`${migrationDirectory}/${name}`, 'utf8');
    for (const statement of source.split('--> statement-breakpoint')) {
      if (statement.trim()) sqlite.exec(statement);
    }
  };

  try {
    sqlite.exec('PRAGMA foreign_keys = ON');
    for (const name of readdirSync(migrationDirectory)
      .filter((name) => /^\d{4}_.+\.sql$/.test(name))
      .sort()) {
      if (name === migration) break;
      run(name);
    }
    const tags = JSON.stringify([
      ['p', third],
      ['p', 'invalid'],
      ['p', account],
      ['p', third],
    ]);
    sqlite
      .prepare(
        `INSERT INTO conversations (
      account_pubkey, conversation_key, created_at, created_order_at, updated_at, updated_order_at,
      last_message_id, last_message_at, last_message_order_at, unread_count, deleted_order_at,
      group_id, members_bootstrap_event_id
    ) VALUES (?, 'group', 1, 1000, 1, 1000, 'first', 1, 1000, 2, 2000, 'group-id', 'first')`,
      )
      .run(account);
    const insert = sqlite.prepare(`INSERT INTO messages (account_pubkey, conversation_key, id,
      sender_pubkey, kind, content, created_at, order_at, tags, rumor) VALUES (?, ?, ?, ?, 14, ?, ?, ?, ?, '{}')`);
    insert.run(account, 'group', 'first', peer, 'cleared', 1, 1000, tags);
    insert.run(account, 'group', 'boundary', peer, 'cleared', 2, 2000, '[]');
    insert.run(account, 'group', 'fresh', peer, 'remaining', 3, 3000, '[]');
    insert.run(
      account,
      'another',
      'other',
      peer,
      'unrelated',
      1,
      1000,
      JSON.stringify([['ox', '']]),
    );
    sqlite.exec(`INSERT INTO message_media (account_pubkey, message_id, conversation_key, url,
      source, media_kind, gallery, created_at, order_at)
      SELECT account_pubkey, id, conversation_key, 'https://example.com/attachment',
      'attachment', 'image', 1, created_at, order_at FROM messages WHERE id = 'first'`);
    const insertMapping = sqlite.prepare('INSERT INTO attachment_urls (url, ox) VALUES (?, ?)');
    insertMapping.run('https://example.com/attachment', hash.toUpperCase());
    const signedHash = '01cd'.repeat(16);
    sqlite
      .prepare('UPDATE messages SET tags = ? WHERE id = ?')
      .run(JSON.stringify([['ox', signedHash.toUpperCase()]]), 'fresh');
    sqlite.exec(`INSERT INTO message_media (account_pubkey, message_id, conversation_key, url,
      source, media_kind, gallery, created_at, order_at)
      SELECT account_pubkey, id, conversation_key, 'https://example.com/attachment',
      'attachment', 'image', 1, created_at, order_at FROM messages WHERE id IN ('fresh', 'other')`);
    insertMapping.run('https://example.com/retained', 'aB'.repeat(32));
    sqlite
      .prepare("INSERT INTO stored_files (ox, mime, downloaded_at) VALUES (?, 'image/png', 1)")
      .run(hash);
    sqlite.exec(`INSERT INTO relay_outbox_jobs (account_pubkey, message_id, scope, created_at)
      SELECT account_pubkey, id, 'all_recipient_relays', 1 FROM messages WHERE id = 'first'`);

    run(migration);

    expect(sqlite.prepare('SELECT id FROM messages ORDER BY id').all()).toEqual([
      { id: 'fresh' },
      { id: 'other' },
    ]);
    expect(sqlite.prepare('SELECT id FROM message_fts ORDER BY id').all()).toEqual([
      { id: 'fresh' },
      { id: 'other' },
    ]);
    expect(
      sqlite.prepare('SELECT message_id, plain_hash FROM message_media ORDER BY message_id').all(),
    ).toEqual([
      { message_id: 'fresh', plain_hash: signedHash },
      { message_id: 'other', plain_hash: null },
    ]);
    expect(sqlite.prepare('SELECT ox FROM conversation_attachment_cleanup').all()).toEqual([
      { ox: hash },
    ]);
    expect(
      sqlite
        .prepare("SELECT ox FROM attachment_urls WHERE url = 'https://example.com/retained'")
        .get(),
    ).toEqual({ ox: hash });
    expect(sqlite.prepare('SELECT message_id FROM relay_outbox_jobs').all()).toEqual([]);
    expect(
      sqlite
        .prepare(
          `SELECT last_message_id, updated_order_at, unread_count, last_read_order_at,
      members_bootstrap_pubkeys FROM conversations WHERE conversation_key = 'group'`,
        )
        .get(),
    ).toEqual({
      last_message_id: 'fresh',
      updated_order_at: 3000,
      unread_count: 1,
      last_read_order_at: 2000,
      members_bootstrap_pubkeys: JSON.stringify([account, peer, third]),
    });
  } finally {
    sqlite.close();
  }
});

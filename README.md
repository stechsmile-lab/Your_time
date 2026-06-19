# Time Enigma

白い画面に、30秒ごとに変化する暗号文だけを表示する暗号パズル。

表示される暗号文は `iv.ciphertext.tag`。解く人はページ上の情報とX投稿の情報を集め、AES-GCMで本当に復号できる。

## Current Design

鍵そのものは公開しない。代わりに、鍵の材料を分割して置く。

```text
key_material = title + reset + tweet_time + hidden_comment
AES key = SHA-256(key_material)
```

例:

```text
t-30|reset8|2026-06-20T00:30:00+09:00|waste
```

材料:

- `title`: ブラウザタイトル。今は `t-30`
- `reset`: 画面に表示されるリセット回数
- `tweet_time`: X投稿時刻
- `hidden_comment`: HTMLコメントに隠した単語

## Run Locally

```bash
TIME_ENIGMA_ANSWER="replace-with-final-answer" \
TIME_ENIGMA_TARGET_URL="https://example.com/final" \
TIME_ENIGMA_SERVER_SECRET="$(openssl rand -hex 32)" \
TIME_ENIGMA_TWEET_TIME="2026-06-20T00:30:00+09:00" \
INTERVAL_SECONDS=30 \
npm start
```

Open:

```text
http://localhost:4173
```

## API

```text
GET /api/cipher
```

Returns the current cipher, countdown, reset count, and interval.

```text
POST /api/solve
```

Keeps the old answer-form route available. The main intended puzzle path is direct AES-GCM decryption using the public key material.

```text
GET /healthz
```

Health check for deployment platforms.

## Deploy

See [DEPLOY.md](./DEPLOY.md).

This app needs a Node server. GitHub Pages alone is not enough.

## Security Note

This is a puzzle, not a production security system.

Do not commit real values for:

- `TIME_ENIGMA_ANSWER`
- `TIME_ENIGMA_TARGET_URL`
- `TIME_ENIGMA_SERVER_SECRET`

The final URL is not present in the frontend source. It is encrypted into the rotating cipher by the server.

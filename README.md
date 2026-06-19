# Time Enigma

白い画面に、30秒ごとに変化する暗号文だけを表示する暗号パズル。

表示される暗号文は `iv.ciphertext.tag`。解く人はページ上の情報とX投稿の情報を集め、AES-GCMで復号できる。

## Current Design

鍵そのものは公開しない。代わりに、鍵の材料になる断片をページと投稿の周辺に分割して置く。

```text
visible clues + temporal clue + hidden clue -> SHA-256 -> AES-GCM key
```

具体的な組み立て方は作品側では明示しない。見える情報、時間、ソース内の微細な手がかりを拾って推測する。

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

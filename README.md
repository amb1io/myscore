# MyScore

MyScore is a free web app that reads PDF and image sheet music, recognizes it with homr, and lets you review, play, annotate, correct notes, and export PDF, MusicXML, and MIDI.

The interface is in Portuguese and English. Accounts use email and password through Better Auth. Google, Facebook, and Apple stay configured and disabled.

## License

MyScore is licensed under AGPL-3.0. Because the app is offered over the network, the corresponding source is published at https://github.com/amb1io/myscore.

See [CREDITS.md](CREDITS.md) for homr, model weights, Verovio, and the other libraries.

## Develop

```bash
pnpm install
pnpm build
bash scripts/stage-ort.sh
npx wrangler d1 migrations apply myscore --remote
bash scripts/fetch-models.sh
bash scripts/upload-models.sh
npx wrangler secret put BETTER_AUTH_SECRET
npx wrangler deploy
```

Local UI: `pnpm dev`. The Worker API is expected at the same origin after deploy.

## Recognition order

1. On-device homr through the homr-rs WASM wrapper.
2. On-device homr through homr-web if homr-rs cannot finish.
3. Cloudflare Workers AI (Moondream 3.1) if the device cannot finish.
4. Review is required before a result is treated as a finished score.

Import accepts only PDF and images.

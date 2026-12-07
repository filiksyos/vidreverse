# VidReverse

[VidReverse](https://vidreverse.com) turns public Instagram videos and Facebook Reels into copyable AI prompts. Paste a link, or replace the domain with `vidreverse.com` in an Instagram `/reel/`, `/reels/`, or `/p/` link or a Facebook `/reel/<numeric-id>/` link. Facebook playback depends on the media Facebook exposes to logged-out visitors.

VidReverse samples timestamped video frames, transcribes speech with OpenAI Whisper, and writes the prompt with GPT-5.4 mini through Vercel AI Gateway. The maximum source size is 80 MB, and videos above 14 MB can be up to 5 minutes long.

Copied prompts include public JPEG links to up to five timestamped reference frames selected for their visual importance. The prompt tells video tools how to use the frames as visual guidance while creating original assets.

## Run locally

1. Install Node.js 22 and pnpm 10, then run `pnpm install`.
2. Copy `.env.example` to `.env.local`. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for your Supabase project.
3. Apply the SQL files in `supabase/migrations` in filename order. Generate a random 32-byte token with `openssl rand -hex 32` and use it for `VIDREVERSE_CACHE_TOKEN`. Compute the token's SHA-256 digest without a trailing newline and insert the hex digest into `vidreverse_private.settings (token_sha256)`. Keep the token in the app's server environment.
4. Set `AI_GATEWAY_API_KEY` in `.env.local` for local video analysis. Vercel deployments can use Vercel OIDC. `SEARCHAPI_API_KEY` is optional and provides a fallback for public Instagram posts whose embeds omit the video.
5. Run `pnpm dev` and open [localhost:3000](http://localhost:3000).

Run `pnpm lint` and `pnpm build` to check changes.

## License

[MIT](LICENSE)

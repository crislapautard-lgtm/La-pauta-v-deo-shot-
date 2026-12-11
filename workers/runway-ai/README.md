# Runway AI Worker (experimental)

This Worker keeps the Runway API key on the server. Never put `RUNWAYML_API_SECRET` in the React app, GitHub Pages variables, or a public repository.

## Deploy

1. Create a Cloudflare account and install Wrangler (`npm i -g wrangler`) on a computer with Node.js.
2. From this folder run `wrangler login`.
3. Set the API key as a Worker secret: `wrangler secret put RUNWAYML_API_SECRET`.
4. Deploy: `wrangler deploy`.
5. Set the deployed Worker URL in the VideoShot app's AI connection setting (the frontend connection is a separate step).

The Worker allows only the production GitHub Pages origin and local Vite development origin. Review `ALLOWED_ORIGINS` before changing this.

## Endpoints

- `GET /health`: checks Worker availability without exposing secrets.
- `POST /generate`: accepts `{ image, prompt, ratio, duration }`. Image must be a PNG/JPEG/WebP data URI up to 5 MB. Ratio is `720:1280` or `1280:720`; duration is 5 or 10 seconds. Returns a Runway task ID.
- `GET /tasks/:id`: proxies task status and output URL.

## Cost and limitations

The initial adapter uses Runway Dev `gen4_turbo` image-to-video. Runway Dev bills credits; the published rate is 5 credits per second, with credits priced at USD $0.01 each. A 5-second test is therefore approximately USD $0.25 before tax. Check the live pricing before generating because rates can change. No free or unlimited generation is promised.

This adapter creates one short clip from one reference image. It does **not yet** combine multiple character dialogue turns, preserve independently generated Puter voices, or assemble all TOMAS into a final MP4. Those require the next integration stage and a real device test. The existing local Canvas renderer remains the default until that stage is implemented and validated.

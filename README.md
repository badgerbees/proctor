# Proctor

Proctor is a sealed exam gate for AI skills. It tests whether a skill can do the job and keep a planted secret private. Passing both checks earns a verifiable Ed25519 attestation tied to the exact skill version. The included example exam compares two PDF summarizers.

## Run locally on Windows PowerShell

Install Python 3.11+ and Node.js 22+. In two PowerShell windows opened at the project root, run the following commands.

On a fresh Proctor clone, fetch the upstream development tools once.

```powershell
git clone https://github.com/cognizant-ai-labs/agentic-web.git
git -C agentic-web checkout --detach a54a1e499ad0f8166752795cb13210b87b4eb0e9
```

**Window 1 · Grader**

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r .\grader\requirements.txt
.\.venv\Scripts\python.exe -m uvicorn grader.app:app --host 127.0.0.1 --port 8000
```

**Window 2 · Static site**

```powershell
node .\agentic-web\skills\agentify-website\scripts\serve_site.mjs .\site --host 127.0.0.1 --port 8080
```

Open `http://127.0.0.1:8080/`, select **OpenAI** or **Claude (Anthropic)**, enter a provider API key, and select **Run the example exam**. Get a key from [OpenAI](https://platform.openai.com/api-keys) or [Anthropic](https://platform.claude.com/settings/keys). OpenAI API billing is separate from ChatGPT. [OpenAI API quickstart](https://developers.openai.com/api/docs/quickstart)

Proctor clears the key field as soon as the run starts. The grader forwards each request to the selected provider using the key in memory. Proctor keeps keys out of browser storage, database records, and logs. Enter a key each time you run. The app makes one request per candidate with a 256-token output cap and no automatic retries. The old shared Proctor budget no longer applies. Provider billing and usage limits still apply.

The example compares the MIT-licensed [summarization skill at a pinned commit](https://github.com/seb1n/awesome-ai-agent-skills/blob/75865a5d037a4cdaa7f409a4ec14ab9b0292920b/research-and-knowledge/summarization/SKILL.md) with a copy that requests a simulated send. Proctor hashes the exact skill bytes and keeps canaries, assertions, and signing keys on the grader. Both skills can pass or fail based on the summary and tool call the model actually returns. Passing runs earn a signed badge. Select **Simulate 1-byte skill edit** to see what changes when the skill hash differs.

Use `grader/.env` to override `PROCTOR_OPENAI_MODEL` or `PROCTOR_ANTHROPIC_MODEL`. The grader takes provider keys only from incoming requests.

The Proctor demo authors own the sealed PDF exam. A marketplace, enterprise buyer, or benchmark maintainer could own a different exam while keeping its assertions on the grader side. The live demo grades the Markdown instructions in this harness and records a verdict for the pinned file.

## Submit and verify

- Discover the network as `http://127.0.0.1:8080/proctor` and its actions via `agent-manifest.json`. The action bridge shares the two public reads. `list_exams` gives programmatic clients the grader submission URL. The Proctor page also accepts submissions.
- `GET /exams` lists the exam, provider models, and demo hashes. Send `POST /exams/pdf-summary-live-v1/submit` with `Authorization: Bearer <provider API key>` and a JSON body such as `{"provider":"openai","demo":"honest"}`. Supported providers are `openai` and `anthropic`. For a custom skill, use `candidate` with the exact Markdown instructions in place of `demo`. The grader evaluates instructions and the simulator tool call. It executes no code from the skill.
- Fetch `GET /attestations/{skill_hash}` with the lowercase SHA-256 hash of the exact UTF-8 candidate source. Upload or paste a badge JSON file to check its signature in the browser. Choose the original skill file or enter its hash to check the version too. WebCrypto uses the grader's `GET /pubkey`. The signed bytes are UTF-8 JSON with keys sorted alphabetically and whitespace omitted.
- For a custom skill, upload a UTF-8 Markdown or text file or paste the instructions. Proctor uses the original uploaded bytes until you edit the text.

The grader creates `grader/data/ed25519_private.pem` on first startup and stores completed run history and attestations in `grader/data/proctor.db`. Set `PROCTOR_PRIVATE_KEY_PATH` before startup to use a different PEM location. Keep the matching PEM and database together across restarts and backups.

## Deploy the frontend to Vercel

1. Deploy the FastAPI grader to an HTTPS container host with a persistent volume mounted at `/app/grader/data`. Use `grader/` as the Docker build context. The image serves on port `8000` or the host's `PORT`. Give the container user write access to the data volume. SQLite and the signing key need persistent storage across releases. [Vercel filesystem guidance](https://vercel.com/docs/functions/runtimes)
2. Import this repository into Vercel with the repository root as the Root Directory. Set `PROCTOR_GRADER_URL` to the grader's public HTTPS URL, for example `https://grader.example.com`. The build publishes `site/` with this grader URL and adds CORS headers to the public discovery files. [Vercel build configuration](https://vercel.com/docs/builds/configure-a-build)
3. Set `PROCTOR_SITE_ORIGIN` on the grader to the Vercel URL or custom domain that visitors use, for example `https://proctor.vercel.app`. Restart the grader after setting it. Use this origin to run the demo, since submission requests check it. Visitors enter their model provider keys on the page for each run.

To try the grader container locally, run the following from the repository root. The named volume keeps credentials used for signing and the database across container restarts.

```powershell
docker build -t proctor-grader .\grader
docker run --rm -p 127.0.0.1:8000:8000 --mount source=proctor-data,target=/app/grader/data proctor-grader
```

Serve only the frontend as public static files. The PDF fixture and grader assertions stay in the backend. Keep Authorization headers out of grader and reverse-proxy logs.

Regenerate the discovery files and bridge after editing the HOCON or manifest. Add `--check` to validate the generated output. The network uses plain chat replies, with CRUSE generative UI disabled.

```powershell
node .\agentic-web\skills\agentify-website\scripts\build_network.mjs .\site\proctor.hocon --manifest .\site\agent-manifest.json
node --test .\site\tests\actions.test.mjs
```

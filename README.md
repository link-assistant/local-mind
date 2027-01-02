# Local Mind

Start a local language model server from a terminal or SSH session. Use the same port, context and access options across Strata, llama.cpp, vLLM and Ollama.

## Quick Start

Install the backend separately and put its executable on your `PATH`. The npm command uses Node.js 26+. From a checkout, run `bun install` and use `bun bin/local-mind.js` in place of `local-mind`.

```sh
npm install --global @link-assistant/local-mind
local-mind launch strata \
  --family qwen4-35b-a3b \
  --model GSQ-RCO-IQ3_XXS \
  --port 9932 \
  --context 196608 \
  --access local \
  --reasoning-loop-recovery recover
```

The global command uses its Node shebang. If you explicitly run the installed symlink with Deno outside the project, use `deno run -A --node-modules-dir=manual "$(command -v local-mind)" launch ollama --dry-run` so Deno can find the npm dependencies.

Add `--dry-run` to inspect the initial command, environment overrides and requested recovery value without running the backend. Strata may download model files on a real launch. It starts a background service and returns its addresses. The other servers run in the foreground.

```sh
local-mind launch llama.cpp --model "./models/my model.gguf" --port 8080 --context 8192
local-mind launch vllm --model org/model --port 8000 --context 8192
local-mind launch ollama --port 11434 --context 8192
```

| Backend   | Executable      | Model selection                                                 |
| --------- | --------------- | --------------------------------------------------------------- |
| Strata    | `strata launch` | `--model` build and optional `--family`                         |
| llama.cpp | `llama-server`  | `--model` GGUF file                                             |
| vLLM      | `vllm serve`    | `--model` model ID or directory                                 |
| Ollama    | `ollama serve`  | Select the model in each API request. Omit `--model` at launch. |

## Following a launch

A real launch writes a timeline to stderr, including over SSH or from a script. The plan shows the backend options. Each [Start](https://github.com/link-foundation/start/pull/324) session records its start time, duration and exit status. The `$` line shows the executable, arguments and environment overrides that Local Mind passes to command-stream. The display quotes unusual filenames for readability. Local Mind passes them directly as arguments. Foreground servers keep their own stdout and stderr. A dry run still writes just JSON to stdout.

With explicit Strata recovery, expect a Python adapter command followed by Strata progress and a read-only `runtime restart --plan` check. For example, part of a launch might look like this.

```text
│ engine  Checking the engine for this computer…
│ model 20%  Preparing test model
│ config  Writing this launch's settings…
```

The adapter sends progress to stderr while reserving stdout for Strata's JSON. Local Mind shows status and notices, keeps private runtime plans out of the transcript and checks that the advertised loopback port accepts a connection before printing the serving URL. This checks connectivity and Strata's ready state. It does not run an inference request. Without recovery the native Strata CLI owns its output and readiness checks.

If a launch takes time, the timeline reports elapsed time every 15 seconds while waiting for a Strata JSON response. A first launch can download tens of gigabytes and tune the model before it listens. Check `strata launch --status` and `strata logs --follow` in another terminal. Ctrl+C stops the current command with status 130. Check the status of any background service separately.

For diagnostics, add `--verbose` or set `LOCAL_MIND_DEBUG=1`. This includes stream settings, interpreter and Terminal versions for recovery, response sizes and a Python stack trace after a minute in a slow adapter stage. To save a trace, run `./strata_launch.sh 2>launch.txt` with that setting. Local Mind disables command-stream tracing for each launch and preserves the child’s own trace settings. The published package bundles Start’s timeline formatters without installing its CLI or log sanitizer. Review paths, model identifiers and backend messages before sharing the file.

## Configuration

Use `--config FILE` or `-c FILE` for a Links Notation file like [examples/strata.lino](examples/strata.lino). Supply one value per key and quote paths containing spaces. CLI settings override file settings. The launcher reads only the file you select.

```text
family: qwen4-35b-a3b
model: GSQ-RCO-IQ3_XXS
port: 9932
context: 196608
access: local
reasoning_loop_recovery: recover
```

```sh
local-mind launch strata -c examples/strata.lino --port 9933 --dry-run
```

- `--port` accepts 1–65535. `--context` is a positive number of tokens. Omit either to use the backend default. Ollama uses port 11434 by default.
- Access defaults to `local` (loopback). A file with `access: lan` now takes effect unless you override it with `--access local`. Either `access: lan` or `--access lan` exposes the service on network interfaces. Check authentication and firewall settings first. Strata also supports `tailscale` and `cloudflare`.
- `--yes --no-tui` are implicit. Strata receives both switches. The other backends use noninteractive server commands with closed stdin. llama.cpp also gets `--no-webui`.
- Strata alone accepts `--reasoning-loop-recovery`. Use `false` or `off` to disable it, `stop` to end a looping response, or `recover` or `true` to try recovery. Omit it to leave Strata's choice intact. Model restrictions still apply. For example, Strata falls back to `stop` for NemoChonk.

### How Strata applies recovery

For explicit recovery, use a recent Strata Terminal distribution with its Python launch modules and JSON runtime plans. Local Mind follows the `strata` symlink on PATH. For a custom install, set `LOCAL_MIND_STRATA_ROOT` to the directory containing `strata.py` and `strata_cli`. It uses `STRATA_PYTHON` if set, then the bundled interpreter or a system Python 3.10+ for source checkouts.

On first start a small adapter runs inside the Terminal CLI process. It adds the typed value while Strata builds the exact model and context config and verifies it before starting the server. No client can reach a preliminary server with default recovery. The adapter leaves Strata's installed code unchanged. Without the flag, Local Mind runs the native command directly and leaves all config keys to Strata. Repeat the option when you need it on subsequent launches because Strata rebuilds its launch file.

Changing recovery on a reused server requires `--restart`, which can interrupt requests. Local Mind checks the advertised loopback port, runtime profile, instance, owner and config digest before updating only its private `launch/<name>.json`. It waits for Strata to confirm readiness before reporting success. A failed restart can leave the original server running. Inspect it with `strata launch --status`.

**Reasoning effort matters.** For Qwen4, the `recover` retry that switches to low effort targets `high` and `xhigh` instructions in the first system message. With `effort_position: "end"`, the requested effort can be in a later message, so that rule need not match the request's effort. In the [examined Strata version](dev/log/issues/1/pulls/2/README.md), when there is no eligible instruction to swap, Strata can end thinking and let the model answer. With `stop`, it ends the turn immediately upon loop detection.

## Development

```bash
# Install dependencies
bun install

# Run tests
bun test --timeout 30000

# Or with other runtimes:
npm test
deno test -A --parallel

# Lint code
bun run lint

# Format code
bun run format

# Check all (lint + format + file size)
bun run check

# Build the universal React example app
npm install --prefix examples/universal-app
npm run example:web:build
npm run example:desktop:package

# Try the CLI locally
bun bin/local-mind.js launch strata -c examples/strata.lino --dry-run
```

## Project Structure

```
.
├── .changeset/           # Changeset configuration
├── .github/workflows/    # GitHub Actions CI/CD
├── .husky/               # Git hooks (pre-commit)
├── examples/             # Usage examples
│   └── universal-app/    # React + GitHub Pages + Electron + Capacitor app
├── scripts/              # Build and release scripts
├── src/                  # Source code
│   ├── index.js          # Main entry point
│   └── index.d.ts        # TypeScript definitions
├── tests/                # Test files
├── .eslintrc.js          # ESLint configuration
├── .prettierrc           # Prettier configuration
├── bunfig.toml           # Bun configuration
├── deno.json             # Deno configuration
└── package.json          # Node.js package manifest
```

## Design Choices

### Multi-Runtime Support

This template is designed to work seamlessly with all major JavaScript runtimes:

- **Bun**: Primary runtime with highest performance, uses native test support (`bun test`)
- **Node.js**: Alternative runtime, uses built-in test runner (`node --test`)
- **Deno**: Secure runtime with built-in TypeScript support (`deno test`)

The [test-anywhere](https://github.com/link-foundation/test-anywhere) framework provides a unified testing API that works identically across all runtimes.

### Package Manager Agnostic

While `package.json` is the source of truth for dependencies, the template supports:

- **bun**: Primary choice, uses `bun.lockb`
- **npm**: Uses `package-lock.json`
- **yarn**: Uses `yarn.lock`
- **pnpm**: Uses `pnpm-lock.yaml`
- **deno**: Uses `deno.json` for configuration

Note: `package-lock.json` is not committed by default to allow any package manager.

### Universal App Example

The template includes `examples/universal-app`, a Vite React app that imports
`add` and `multiply` from `src/index.js` and renders a visual calculator UI.
The same static build is used by:

- GitHub Pages (`npm run example:web:build`)
- Electron desktop packaging (`npm run example:desktop:package`)
- Capacitor Android/iOS sync (`npm run example:mobile:sync`)

The example app has its own `package.json` and lockfile so template users can
opt into the frontend stack without adding React, Electron, or Capacitor to the
library package itself.

See [examples/universal-app/README.md](examples/universal-app/README.md) for
local web, desktop, Android, and iOS testing instructions.

### Code Quality

- **ESLint**: Configured with recommended rules + Prettier integration
- **Prettier**: Consistent code formatting
- **Husky + lint-staged**: Pre-commit hooks ensure code quality
- **File size limit**: Files must stay under 1500 lines for maintainability (enforced via ESLint and CI)

### Release Workflow

The release workflow uses [Changesets](https://github.com/changesets/changesets) for version management:

1. **Creating a changeset**: Run `bun run changeset` to document changes
2. **PR validation**: CI checks for valid changeset in each PR
3. **Automated versioning**: Merging to `main` triggers version bump
4. **npm publishing**: Automated via OIDC trusted publishing (no tokens needed)
5. **Optional Docker Hub publishing**: When configured, waits for the exact npm version and tags the Docker image with that version
6. **GitHub releases**: Auto-created with formatted release notes

> **First release of a brand-new package**: OIDC trusted publishing cannot
> create a package that does not exist yet (the first publish fails with
> `E404`, because a trusted publisher can only be configured for an existing
> package). To bootstrap, add a repository secret named `NPM_TOKEN` (a
> short-lived granular token limited to scope write access with Bypass 2FA where required). The release workflow passes
> it as `NODE_AUTH_TOKEN` only after bootstrap verification. Configure the trusted
> publisher for `release.yml` with **Allowed actions → npm publish** and remove
> the secret. In a copy, first select an owned npm package and update the repository
> URL and changeset targets. A 404 cannot establish namespace ownership.

#### Manual Releases

Open draft PRs for fast validation. Relevant drafts run Node on Linux. Mark the
PR ready for review to run all nine combinations on the merge revision before
merging. Require Pipeline Status in branch protection and keep drafts unmerged.
Default-branch pushes run the full matrix. Manual retries retain the primary
macOS image. Automated acquisition retries of portable tests use separate pinned
Intel images on attempts two and three. Desktop builds retain their architecture.

Manual runs default to validation. Choose a writer explicitly to release.

- **Checks** runs the full matrix and lock audits without release credentials or writes.

- **Instant release**: Immediately bump version and publish
- **Changeset PR**: Create a PR with changeset for review

### CI/CD Pipeline

The GitHub Actions workflow (`.github/workflows/release.yml`) implements a fast-fail pipeline:

**Fast checks** (~7-30s each, run first for fastest feedback):

1. **Test compilation**: Syntax-checks all `.mjs` files with `node --check`
2. **Lint, format & secrets scan**: ESLint, Prettier, jscpd, and [secretlint](https://github.com/secretlint/secretlint) for credential leak detection
3. **File line limits**: Enforces the 1500-line limit on JavaScript (`.js`, `.mjs`, `.cjs`) and Markdown (`.md`) files plus `release.yml`
4. **Changeset check**: Validates PR has exactly one changeset (added by that PR)
5. **Version check**: Blocks manual version changes in `package.json`
6. **Documentation validation**: Checks required doc files (doc line limits are enforced by the file line limits check)

**Slow checks** (only run after all fast checks pass):

7. **Test matrix**: 3 runtimes × 3 OS = 9 test combinations
8. **Broken link checks**: Validates all links in Markdown/HTML files (separate workflow)

**Release** (on merge to main):

9. **Changeset merge**: Combines multiple pending changesets at release time
10. **Release**: Automated versioning and npm publishing
11. **Optional Docker publish**: Publishes Docker Hub `latest` and npm-version tags after the npm package is visible

#### Reasonable Timeouts

Every CI job declares an explicit `timeout-minutes` so hung steps fail
in minutes instead of reaching the GitHub Actions default of six hours.
Fast checks use 5-10 minute caps, release jobs use 50 minutes, and the
link checker uses 10 minutes for external network variance.

That cap is a backstop, never the deadline: GitHub reports a job it
kills as **cancelled**, not **failed**. Long steps therefore own an
explicit budget via `scripts/run-with-budget-warning.sh`, which warns at
70% of the budget and fails the step with exit code 124 when it expires.
See [CI-TIMEOUT-BUDGETS.md](docs/CI-TIMEOUT-BUDGETS.md).

Individual tests are also capped inside supported runners:
`npm test` runs `node --test --test-timeout=30000`, and the CI Bun
runner uses `bun test --timeout 30000`. Both bound a _single test_, not
the suite, which is why the suite budget above exists. Deno does not
provide a single global per-test timeout flag, so Deno tests are
protected by their step budget and the matrix job backstop.

See [BEST-PRACTICES.md](docs/BEST-PRACTICES.md) for detailed explanations of each practice.

#### Hosted Runner Capacity

GitHub sometimes cannot hand out a hosted runner, most often macOS arm64. It
then gives up with "The job was not acquired by Runner of type hosted even
after multiple attempts", and the job ends cancelled or failed with no runner
and no steps. The template requires that message in the job's check-run
annotations before treating it as a runner shortage:

- Every `Pipeline Status` gate stays red, because nothing was tested, and adds
  a `Hosted runner not acquired` annotation naming those jobs. The gates get
  `actions: read` to list jobs and `checks: read` to confirm the cause.
- `.github/workflows/rerun-unacquired.yml` (`scripts/rerun-unacquired.mjs`)
  reruns the failed jobs of such a run, and with them the gates and the
  release, at most twice. It never reruns a run in which a job failed after
  running steps, a run someone already reran, or a run a newer run of the same
  branch supersedes. `workflow_run` only fires for this file on the default
  branch.

The macOS legs stay required: a release is only published when every runtime
on every OS passed. If a fork does not need macOS to release, it can mark the
leg `continue-on-error`, at the cost of `needs.test.result` reporting success
when that leg fails.

#### Robust Changeset Handling

The CI/CD pipeline is designed to handle concurrent PRs gracefully:

- **PR Validation**: Only validates changesets **added by the current PR**, not pre-existing ones from other merged PRs. This prevents false failures when multiple PRs merge before a release cycle completes.

- **Release-time Merging**: If multiple changesets exist when releasing, they are automatically merged into a single changeset with:
  - The highest version bump type (major > minor > patch)
  - All descriptions preserved in filename order

This design decouples PR validation from the need to pull changes from the default branch, reducing conflicts and ensuring that even if CI/CD fails, all unpublished changesets will still get published when the error is resolved.

### Deploying the example app

The `example-app.yml` workflow deploys the universal example app to GitHub
Pages on every push to `main`. Before the first run on `main` in a new
repository created from this template, open **Settings → Pages** and set
**Source = GitHub Actions**. This is a one-time manual step and cannot be
configured from a workflow because the Pages source defaults to
_Deploy from a branch_. Without it, the `pages-deploy` job fails with
`Get Pages site failed` or a permanent `Creating the Pages deployment failed`
error. After flipping the source, the workflow
provisions the Pages site on its first run.

### Auto-regenerated preview screenshots

The same `example-app.yml` workflow contains a `preview-regen` job that boots
the built example app in a headless Chromium via
[`browser-commander`](https://www.npmjs.com/package/browser-commander) +
Playwright and writes fresh screenshots to
`docs/screenshots/example-app/example-app-{locale}-{theme}.png` on every
push to `main` (and on `workflow_dispatch`). Any drift is committed back to
`main` so README/site images never go stale between releases. Screenshot-only
pushes do not match this workflow's path filter, while a protected-branch
fallback PR remains eligible for its required checks. The job runs in the
official Playwright container with the browser already installed, avoiding CI
stalls from live Chromium downloads.

The same script is available locally:

```bash
npm install --prefix examples/universal-app
npm run example:web:preview-images
# Verbose probe of <html data-theme>, <html lang>, and PNG signatures:
PREVIEW_VERBOSE=1 npm run example:web:preview-images
```

The matrix defaults to `{en, ru} × {light, dark}`. The shipped example app
has no localization or theme toggle yet, so every cell currently renders
the same UI — when a fork adds either, the matrix produces real per-cell
variants without script edits.

### Broken Link Checker

The link checker workflow (`.github/workflows/links.yml`) validates all links in Markdown and HTML files:

1. **Detection**: Uses [lychee](https://github.com/lycheeverse/lychee-action) to scan all `*.md` and `*.html` files
2. **Web Archive fallback**: For any broken links found, automatically checks the [Wayback Machine](https://web.archive.org) for archived versions
3. **Actionable suggestions**: Reports one of three outcomes for each broken link:
   - **Archived**: Suggests the Web Archive URL as a replacement
   - **Not archived**: Clearly reports the link is unrecoverable
4. **Scheduled checks**: Runs weekly to catch links that break over time (even if no files changed)
5. **Issue creation**: On scheduled runs, creates a GitHub Issue with the full broken links report

Add regex patterns to `.lycheeignore` to exclude URLs from checks (e.g., local dev URLs, example.com, known rate-limited sites).

## Release configuration

### Protected-Branch Release Pull Requests

If `main` requires pull requests and the `Pipeline Status` check, the release
and instant-release jobs can use their built-in `GITHUB_TOKEN` to open a release
PR. Enable **Allow GitHub Actions to create and approve pull requests** in
repository Actions settings. The helper verifies that the version commit is a
direct child of the validated workflow SHA and contains only package metadata
and consumed changesets. It then creates a successful `Pipeline Status` check
on that exact commit, linked to the validating run, waits for every required
check, and merges the PR only after they pass. The release jobs alone receive
`checks: write`. Set `RELEASE_METADATA_PATHS` to a comma-separated list of
additional exact metadata paths for other package layouts.

An optional `RELEASE_PR_TOKEN` secret keeps the existing dedicated-token path
and takes precedence when set. Give that actor Contents and Pull requests write
access and Checks read access. The manual changeset-PR and generated-preview
paths still require the dedicated token. A short-lived GitHub App installation
token can be wired to the same inputs instead of a PAT.

### Optional Docker Hub Publishing

Docker publishing is disabled by default. To enable it for a project that ships
a Docker image, add a `Dockerfile` and configure these GitHub Actions settings:

| Setting              | Type               | Description                                                                           |
| -------------------- | ------------------ | ------------------------------------------------------------------------------------- |
| `DOCKERHUB_IMAGE`    | Variable           | Docker Hub image name, for example `namespace/image`. This enables Docker publishing. |
| `DOCKERHUB_USERNAME` | Variable           | Docker Hub username used by `docker/login-action`.                                    |
| `DOCKERHUB_TOKEN`    | Secret             | Docker Hub access token used for registry authentication.                             |
| `DOCKER_CONTEXT`     | Variable, optional | Docker build context. Defaults to `.`.                                                |
| `DOCKERFILE`         | Variable, optional | Dockerfile path. Defaults to `./Dockerfile`.                                          |

When enabled, the release workflow waits until the exact published npm version
is visible in the npm registry, then publishes Docker Hub tags for `latest` and
that same version. The Docker build also receives `NPM_PACKAGE_VERSION` as a
build argument so Dockerfiles can install the matching published package.

### ESLint Rules

Customize ESLint in `eslint.config.js`. Current configuration:

- ES Modules support
- Prettier integration
- No console restrictions (common in CLI tools)
- Strict equality enforcement
- Async/await best practices
- **Strict unused variables rule**: No exceptions - all unused variables, arguments, and caught errors must be removed (no `_` prefix exceptions)

### Prettier Options

Configured in `.prettierrc`:

- Single quotes
- Semicolons
- 2-space indentation
- 80-character line width
- ES5 trailing commas
- LF line endings

## Scripts Reference

| Script                               | Description                                           |
| ------------------------------------ | ----------------------------------------------------- |
| `bun test --timeout 30000`           | Run tests with Bun and a 30s per-test cap             |
| `npm test`                           | Run tests with Node.js and a 30s per-test cap         |
| `bun run lint`                       | Check code with ESLint                                |
| `bun run lint:fix`                   | Fix ESLint issues automatically                       |
| `bun run format`                     | Format code with Prettier                             |
| `bun run format:check`               | Check formatting without changing files               |
| `bun run check`                      | Run all checks (lint + format)                        |
| `npm run example:web:dev`            | Start the universal app Vite dev server               |
| `npm run example:web:build`          | Build the universal app static web bundle             |
| `npm run example:web:preview-images` | Regenerate preview screenshots via browser-commander  |
| `npm run example:desktop:package`    | Package the Electron desktop app locally              |
| `npm run example:mobile:sync`        | Build and sync the app bundle into Capacitor projects |
| `bun run changeset`                  | Create a new changeset                                |

## Contributing

See [CONTRIBUTING.md](docs/CONTRIBUTING.md) for detailed contribution guidelines.

Quick steps:

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/my-feature`
3. Make your changes
4. Create a changeset: `bun run changeset`
5. Commit your changes (pre-commit hooks will run automatically)
6. Push and create a Pull Request

## Best Practices

This template implements CI/CD best practices for AI-driven development. See [BEST-PRACTICES.md](docs/BEST-PRACTICES.md) for details on:

- File size limits for AI readability
- Automated formatting and linting
- Multi-runtime and cross-platform testing
- Changeset-based versioning
- Concurrency control for CI/CD pipelines

## License

[Unlicense](LICENSE) - Public Domain

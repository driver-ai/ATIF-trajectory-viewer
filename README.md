# ATIF Trajectory Viewer

Built by [**Lin Shi** (Slimshilin)](https://github.com/Slimshilin) -- core
contributor to [**Terminal-Bench**](https://www.tbench.ai/) and
[**Harbor**](https://www.harborframework.com/), leading the
[Harbor Adapter Team](https://www.harborframework.com/docs/datasets/adapters-human).

**Live demo → https://atif-trajectory-viewer.vercel.app/**

As agent trajectories become longer, multi-modal, multi-turn, and more
difficult to comprehend and analyze, we need better visualization. This repo
serves as a demo for a **trajectory viewer, analyzer, and annotator** platform
for Harbor-format tasks and ATIF agent trajectories. Source code and sample
[Terminal-Bench](https://www.tbench.ai/) and [Harbor Adapter](https://www.harborframework.com/docs/datasets/adapters-human)
tasks are provided to show features. You are welcome to use, refer to, or
build on top of the repo to optimize your own agent-trajectory visualization.

This is a static, browser-only React + Vite app -- no backend, no login, no upload required;
everything runs in your tab.

> **Known limitations.** Not all features are perfectly implemented -- e.g. the
> reconstructed agent-view of the container filesystem is inferred from the
> trajectory's tool calls and is not always faithful, and the example Agent
> Failure Taxonomy will not apply cleanly to every scenario. Treat the audit
> output as an example, not a confident verdict.

## This fork: session viewer for Driver captures

This fork (`driver-ai/ATIF-trajectory-viewer`) departs from upstream's
static-browser-only positioning: it adds a **session-first surface for locally
captured Claude Code sessions**, served by a localhost backend. The app lands
on `/sessions` — every captured session with its sync status — and each session
opens as a chat-style transcript with a PII-scan panel. Selected sessions can
be uploaded to the internal S3 trajectory bucket **only** through an explicit
confirm gate that shows the scan's by-type finding counts (low-signal types
marked) and the caveat that names/usernames and home-directory paths are not
detected. Nothing egresses without that click; the AFT tab (which posts run
content to external LLM APIs) is not offered on session runs. All benchmark
pages remain URL-reachable and unchanged.

### Running it

The sessions feature requires the capture backend from the Driver SDLC plugin —
launch everything with `/drvr:capture-viewer` in Claude Code (it resolves your
identity, builds this app if needed, and serves it same-origin at
`http://127.0.0.1:5273`).

### Dev workflow

```bash
# terminal 1: the backend (from the plugin checkout)
python3 scripts/capture/capture_viewer_server.py --no-build \
  --principal-id … --principal-type user --org-id …   # port 5273
# terminal 2: this repo
npm run dev
```

- The vite dev proxy (`vite.config.ts`) forwards `/api`, `/dataset.json`, and
  `/runs` to `http://127.0.0.1:5273`. It assumes the default backend port — a
  backend `--port` override requires editing the proxy target.
- **Port 5173 contention:** another local service may already hold IPv4
  `*:5173` (e.g. a Docker-published port). Vite then binds `[::1]:5173` only
  and reports "Local: http://localhost:5173/" without erroring — so
  `http://localhost:5173` reaches this app while `http://127.0.0.1:5173`
  reaches the other service. Prefer `localhost`; if the page looks like a
  different app, check `lsof -nP -iTCP:5173 -sTCP:LISTEN`. (Verified on
  Node 24 / vite 5.4.21.)
- In dev, the proxy **shadows** the fork's own `public/dataset.json` and
  `public/runs/*` (`server.proxy` wins over `public/` on vite 5.4.21 — verified;
  re-check on a vite major upgrade). Benchmark trajectories therefore 404 in
  dev — accepted, since they are equally data-dead when the backend serves the
  built `dist/`.
- Session runs also appear in the benchmark aggregate pages (`/overview`,
  `/tasks`) as not-passed rows — accepted dead weight, not worth diverging the
  aggregation code for.

### Upstream-merge notes

New, fork-only files: `src/lib/sessions.ts`, `src/lib/api.ts` (+ their tests,
`src/lib/egress-governance.test.ts`), `src/pages/Sessions.tsx`,
`src/pages/SessionDetail.tsx`, `src/components/SessionTranscript.tsx`,
`src/components/ScanPanel.tsx`, `src/components/GateModal.tsx`. Shared files
carry small, additive edits only: `src/App.tsx` (two session routes + index
redirect), `src/components/Layout.tsx` (one nav entry), `src/lib/types.ts`
(optional `Run` extension fields), `src/lib/dataset.tsx` (`reload()` +
`truncated` pass-through), `src/pages/TrajectoryViewer.tsx` (one tab filter),
`vite.config.ts` (dev proxy), `package.json` (real `tsc -b` lint/build +
vitest). `npm run test` runs the unit + governance suite.

## Samples

- **Terminal-Bench 2.1** -- 10 task definitions × 4 agent submissions (Anthropic / OpenAI / Google / Z-AI), 40 trajectories fetched lazily from the official leaderboard.
- **Harbor-Index annotate bundle** -- 35 tasks, **every agent trial ingested** (~20 per task, 761 trajectories total), each task carrying one **pre-baked AFT report** on its annotated trial. Trajectories are externalized to `public/runs/<runId>.json` and lazy-loaded when a run opens, so `dataset.json` stays small. Tasks span spreadsheets, ARC-AGI grids, web search, lab images, SWE bug fixes, ML pipelines, scientific reasoning, and python performance.
- Everything cited above is Apache-2.0.

## Features

### 1. Task page -- Human ⇄ Agent file system, multi-run table

Browse the raw task directory (`task.toml`, `instruction.md`, `environment/`, `tests/`, `solution/`) or switch to the container filesystem the agent sees, reconstructed from the Dockerfile's `COPY` / `WORKDIR` rules. Click any file to render it inline -- markdown, code, images, multi-tab spreadsheets, ARC-AGI grids -- and the run table below lists every trial that's been ingested for the task.

![Task page](./img/task_image.png)

### 2. Trajectory page -- film-style replay + agent file system + terminal

A scrubbable step timeline on the left, the agent's live workspace (terminal + filesystem with the **Human ⇄ Agent** toggle and GitHub-style **A / M / T / D** status badges) in the middle, and the active step's message / reasoning / tool call / observation on the right. The viewer parses Write / Edit / apply_patch tool calls **and** shell-based writes (`cat > x << EOF`, `python3 << EOF`, `python3 -c`, `echo > x`, `tee`, `cp / mv / rm / sed -i`) so files appear in the agent view regardless of how the agent wrote them.

![Trajectory page](./img/traj_page.png)

### 3. AFT failure-mode analysis (Agent Failure Taxonomy v1.0)

A four-axis audit (**A** Stage · **B** Root cause · **C** Behaviour · **D** Impact). A pre-computed report loads instantly for each task's annotated trial; for every other ingested trial, **Apply AFT analysis** uses your browser-stored Anthropic / OpenAI key to generate one. Each failure mode lists its A×B×C×D code, an evidence quote, the implicated step indices (clickable -- they jump the whole viewer to that step), and a counterfactual fix. Reward, verifier log, rubric subscores, and step-level human annotation all live in the same right rail.

![AFT panel](./img/AFT_demo.png)

### 4. Specialised renderers

Spreadsheets become multi-tab grids. `.xlsx` workbooks parse with openpyxl into `@@SHEET:` blocks. **ARC-AGI** tasks auto-detect their 2D number arrays and render colored cells with an **expected ↔ actual** comparison. Web fetches render as the page the agent saw. Computer-use steps show screenshots.

### 5. Bring your own data

Drop a Harbor task zip on `/upload`; it parses in-browser and never leaves your machine. Or rewrite `scripts/ingest.py` to emit `public/dataset.json` for whatever benchmark format you have.

## Use it

1. **Online:** open https://atif-trajectory-viewer.vercel.app/ and click `▶ Start guided tour` (or `Feature showcase`).
2. **Locally:**
   ```bash
   npm install
   npm run dev          # http://localhost:5173
   ```

## Citation

If this viewer helps your work, please cite it:

```bibtex
@software{shi_atif_trajectory_viewer_2026,
  author  = {Shi, Lin},
  title   = {ATIF Trajectory Viewer: a visualization platform for Harbor-format agent tasks and ATIF trajectories},
  year    = {2026},
  url     = {https://github.com/Slimshilin/ATIF-trajectory-viewer},
  version = {0.1}
}
```

Inline: *Lin Shi, ATIF Trajectory Viewer, 2026. https://github.com/Slimshilin/ATIF-trajectory-viewer*

## License

Apache-2.0. Terminal-Bench 2.1 and the Harbor-Index annotate bundle are
redistributed under their original Apache-2.0 terms with attribution
preserved in each source's `coverage` note.

# Supabase Multi-Instance Portal

Web portal to create, operate, and observe multiple Supabase stacks on a single host using Docker Compose. The portal generates per-instance configs, runs `docker compose` to start/stop/restart containers, lets you edit the generated `docker-compose.yml`, view logs, and manage Edge Functions (including AI-assisted generation).

> Authentication: The first time you open the Studio for a new instance, it will prompt for user/password. Use the same credentials you set on the portal’s first access. There is no automatic login on first access to a new instance.

## What this portal does
- Spin up many Supabase instances side by side (each with its own `docker-compose.yml`, `.env`, and volumes).
- Start/stop/restart and inspect status directly from the UI.
- Edit the instance’s `docker-compose.yml` from the browser (validated with `docker compose config`, then `docker compose down` + `docker compose up -d`).
- Open Studio with the shared credentials you chose on first portal login.
- Manage Edge Functions: view/save code, edit shared `.env`, and generate new functions with AI using the provided prompt (loads env via `load({ envPath: "../.env" })` if needed).
- View creation/update progress with step-by-step modals (config generation, volumes/networks, containers up/down).

## Requirements
- Docker Engine with the `docker compose` plugin.
- Access to the host Docker socket (`/var/run/docker.sock` is mounted into the portal container).
- Absolute host path to this repo for volume mounts (use forward slashes `/` even on Windows).

## Quick start
1) Copy `portal/.env.example` to `portal/.env` and set:
   - `HOST_WORKSPACE_PATH` (required) – absolute path of this repo on the host, e.g. `/d/Projetos/Multiplos Supabase`.
   - `OPENAI_API_KEY` (optional) – enable AI Edge Function generation.
2) Start the portal:
   ```bash
   docker compose -f portal/docker-compose.yml up -d
   ```
3) Open `http://localhost:8080` (or `http://<host>:8080`) and set the initial portal user/password. Reuse these credentials when the Studio of a new instance prompts for login the first time.

## Managing instances
- **Create instance:** click “New Instance”, fill name/slug, base host, and Kong HTTP/HTTPS ports. The portal runs `generate.bash`, writes files under `instances/<slug>/`, and starts containers (`docker compose up -d`).
- **Status & commands:** start/restart/stop trigger compose commands; the UI turns green only after all containers are up.
- **Edit docker-compose:** browser editor validates with `docker compose config`, then runs `docker compose down` and `docker compose up -d --remove-orphans`, showing each step.
- **Studio access:** first access prompts for credentials (use the portal credentials). Subsequent access follows the same auth flow; no auto-login is injected.
- **Logs & Functions:** shortcuts to view logs and manage Edge Functions, including AI generation with the env-loading snippet noted above.

## Layout generated
- `instances/<id>/docker-compose.yml` and `.env` per instance.
- `instances/<id>/volumes-<id>/...` for data/config of services.
- `portal-data/portal.json` stores portal users, shared credentials, and instance metadata.

## Useful environment variables (portal)
- `HOST_WORKSPACE_PATH` (required): absolute host path to this repo; used for volume mounts.
- `PORT` (optional): portal port (default 8080).
- `PORTAL_DATA_DIR` (optional): where to store `portal.json` (default `portal-data` at repo root).
- `DEFAULT_HOST` (optional): suggested base host when creating instances (default `http://127.0.0.1`).
- `DOCKER_HOST_GATEWAY` (optional): host gateway for containers (default `host.docker.internal`).
- `GENERATE_SCRIPT`, `TEMPLATE_DIR` (optional): override paths to `generate.bash` and templates.
- `OPENAI_API_KEY` (optional): enable AI Edge Function generation.

## Tips
- Always use `/` in paths, even on Windows (e.g., `/d/...`).
- Avoid port collisions if running multiple instances.
- To stop only the portal: `docker compose -f portal/docker-compose.yml down`. Use the portal UI to stop/remove individual instances.
# supabase-panel
# supabase-panel
# supabase-panel
# supabase-panel
# supabase-panel

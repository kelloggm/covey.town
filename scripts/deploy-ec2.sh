#!/usr/bin/env bash
# AI-assistance disclaimer: Developed with OpenAI Codex assistance.
# Rebuild the course demo app in its EC2 checkout.
set -euo pipefail
export GIT_TERMINAL_PROMPT=0

if [[ $# -ne 2 || ! "$1" =~ ^[0-9a-f]{40}$ ]]; then
  echo 'Usage: deploy-ec2.sh COMMIT_SHA APP_DIRECTORY' >&2
  exit 1
fi
commit=$1
app_dir=$2
node_bin="$HOME/.nvm/versions/node/v18.18.2/bin/node"
pm2_bin="$HOME/.nvm/versions/node/v18.20.8/bin/pm2"
export PATH="$(dirname "$node_bin"):$PATH"

if [[ "$("$node_bin" --version)" != v18.18.2 ]]; then
  echo "Deployment requires Node 18.18.2" >&2
  exit 1
fi
[[ -x "$pm2_bin" ]]
cd "$app_dir"

# Refresh GitHub's refs. Skip old runs when a newer commit is already on the branch.
git fetch --prune origin < /dev/null
if [[ "$(git rev-parse origin/main)" != "$commit" ]]; then
  echo "Skipping superseded deployment $commit"
  exit 0
fi
# Preserve operator changes by stopping for inspection when tracked files are modified.
git diff --quiet
git diff --cached --quiet
git switch main
git merge --ff-only "$commit"
if [[ "$(git rev-parse HEAD)" != "$commit" ]]; then
  echo "Checkout does not match tested commit $commit" >&2
  exit 1
fi
[[ "$(tr -d '[:space:]' < .nvmrc)" == 18.18.2 ]]

# These are the existing process names verified on the instance.
"$pm2_bin" describe covey-backend > /dev/null
"$pm2_bin" describe covey-frontend > /dev/null
"$pm2_bin" stop covey-backend
"$pm2_bin" stop covey-frontend

echo "Building commit $commit with Node 18.18.2"
unset NODE_ENV
export NEXT_TELEMETRY_DISABLED=1
cd townService
npm ci --include=dev --no-audit --no-fund < /dev/null
npm run prestart < /dev/null
npm run build < /dev/null
cd ../frontend
npm ci --include=dev --no-audit --no-fund < /dev/null
npm run prestart < /dev/null
npm run build < /dev/null

"$pm2_bin" restart covey-backend --update-env
"$pm2_bin" restart covey-frontend --interpreter "$node_bin" --update-env

for url in http://127.0.0.1:8081/towns http://127.0.0.1:3000/; do
  healthy=false
  for attempt in {1..30}; do
    if curl --fail --silent --max-time 5 "$url" > /dev/null; then
      healthy=true
      break
    fi
    sleep 2
  done
  if [[ "$healthy" != true ]]; then
    echo "Health check failed at $url. Inspect the PM2 logs before retrying." >&2
    exit 1
  fi
done
"$pm2_bin" save
echo "Deployed $commit successfully"

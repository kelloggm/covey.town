<!-- AI-assistance disclaimer: Developed with OpenAI Codex assistance. -->

# Course demo CI/CD

```text
Push to main
  -> GitHub lint, tests, API generation, and both production builds
  -> SSH to EC2 after checks pass
  -> Update the EC2 checkout to the checked commit
  -> Stop the existing PM2 apps, install dependencies, regenerate APIs, and rebuild
  -> Restart covey-backend and covey-frontend with Node 18.18.2
  -> Check HTTP responses and save the PM2 configuration
```

This uses the existing live app, repository directory, Nginx configuration, and
process names. Downtime during builds is expected for the course demo.
Application `.env` files stay on EC2. Deployment uses `npm ci` and the checked-in
lockfiles. A failed command stops deployment and appears as a failed Actions run.
A failed build can leave the demo stopped until the problem is fixed and the job retried.

## Branch behavior

- Pushes to `main` run CI and deploy the live demo after success.
- PRs into `deployed_branch`, `main`, or `milestone/**` run CI.
- Pushes to `deployed_branch`, `ec2-deployment`, or `milestone/**` run CI.
- Manual dispatch on `main` runs CI and deployment.

PR #17 established the existing SSH/PM2 pipeline. Deployment now requires a push
or manual run on `main`, after the same run's `build-and-test` job succeeds.
Both checkouts explicitly use `github.sha`, and that SHA is passed to EC2.
PR CI tests GitHub's PR merge commit and cannot deploy. Deployment concurrency,
host-key verification, clean-checkout checks, fast-forward updates, and HTTP health
checks remain in place.

Merge this change into `deployed_branch` first. That merge runs CI only. Then
merge `deployed_branch` into `main` through the milestone integration PR
(currently #27). The resulting `main` push runs CI on its actual merge commit
and first deploys from `main` after those checks pass. If #27 lands first, a
subsequent PR must bring these changes from `deployed_branch` into `main`.
EC2 switches its existing checkout to `main` automatically. If its local
`main` has diverged, the fast-forward safeguard stops deployment for inspection.

## One-time setup after approval

The instance already has the tested Node 18.18.2 runtime. These known paths and names
are used in `scripts/deploy-ec2.sh`.

| Setting | Value |
| --- | --- |
| Repository | `/home/ubuntu/au26-003-team-03` |
| Node | `~/.nvm/versions/node/v18.18.2/bin/node` |
| Existing PM2 command | `~/.nvm/versions/node/v18.20.8/bin/pm2` |
| Backend | `covey-backend`, port 8081 |
| Frontend | `covey-frontend`, port 3000 |

The backend retains its existing Bash/ESM-loader command and receives the refreshed
Node 18.18.2 PATH. The frontend restart explicitly sets its Node interpreter.

Add the following repository secrets in GitHub after reviewing this implementation.

| Secret | Value |
| --- | --- |
| `EC2_HOST` | Instance public IP or hostname |
| `EC2_USER` | `ubuntu` |
| `EC2_SSH_KEY` | Dedicated deployment private key authorized for that EC2 account |
| `EC2_KNOWN_HOSTS` | Verified known-hosts entry for the instance |

The optional repository variable `EC2_APP_DIR` overrides the directory above.
`EC2_SSH_PORT` defaults to 22. For a custom port, the known-hosts entry uses
`[hostname]:port` followed by the public host key.

The temporary inspection key only permits the reporting script. A separate key must
allow GitHub Actions to execute deployment commands. Keep the personal `.pem` for
operator access. The runner needs network access to the instance's SSH port.

The EC2 account also needs noninteractive read access to the private GitHub repository.
GitHub-to-EC2 login and EC2-to-GitHub fetch use separate credentials.
Keep the existing `townService/.env` and `frontend/.env` files in the checkout.
The frontend `.env` must contain the public town-service URL before its build.

## Git commands used by deployment

| Command | Purpose and design |
| --- | --- |
| `git fetch --prune origin` | Download remote commits, refresh remote-tracking refs, and remove stale refs for deleted branches. |
| `git diff --quiet` | Stop if tracked working-tree files have local modifications. |
| `git diff --cached --quiet` | Stop if staged changes exist. |
| `git switch main` | Select the live deployment branch. Git creates a tracking branch from `origin/main` when needed. |
| `git merge --ff-only <sha>` | Advance to the checked commit only when the history can fast-forward. Divergence stops deployment for inspection. |
| `git rev-parse HEAD` | Confirm that EC2 checked out the exact commit tested by GitHub. |

The script checks the fetched branch head before changing the checkout. An older
queued run is skipped when a newer commit is already on `main`.
GitHub serializes deployment jobs so they cannot rebuild the same checkout concurrently.

## Verify after merging

The four repository secrets were configured for the successful live proof.
After the changes reach `main`, its push event starts CI and deployment.
A merge into `deployed_branch` runs CI only. In the `main` Actions run, verify
`build-and-test` passes and `Deploy to EC2` runs successfully.

On EC2, verify the checked-out commit and process state.

```bash
cd ~/au26-003-team-03
git status
git log -1 --oneline
PM2_BIN="$HOME/.nvm/versions/node/v18.20.8/bin/pm2"
"$PM2_BIN" list
curl --fail -I http://127.0.0.1:3000/
curl --fail http://127.0.0.1:8081/towns
```

`git status` shows the selected branch and local changes. `git log -1 --oneline`
shows the deployed commit. Compare it with the successful Actions run.
Then verify the public site, town joining, and a file transfer between two browsers.

For failures, read the Actions log and the PM2 logs. Fix the cause, then retry the
latest workflow run or push the corrected commit. This initial course pipeline uses
an in-place rebuild and operator-assisted recovery.

## Local checks

```bash
bash -n scripts/deploy-ec2.sh
python3 scripts/test-deploy-ec2.py
```

The fixture scenarios cover success, stale runs, modified files, diverged branches,
staged changes, mismatched checkout SHAs, wrong Node versions, failed builds, and
failed health checks. They execute the script
through stdin, matching the SSH invocation, while replacing external commands.
The existing application tests remain in CI. API generation and both production
builds also run before deployment.

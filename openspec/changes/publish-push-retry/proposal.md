## Why
The `publish` job's push of the SHA tag to GHCR failed with `unknown blob` on the first attempt in runs 51191399744, 51223923810 and 51226374702; a rerun passed each time, so every release needed a manual rerun.

## What Changes
- The three GHCR pushes in `publish` (SHA, `latest`, version) go through `scripts/ghcr-push.sh`: up to three attempts, 5s then 15s apart.
- The `latest` head-of-main check now runs before every attempt.

This is a mitigation. It does not address the cause, and the build/push architecture is unchanged.

## Capabilities
- Modified: `deployment`

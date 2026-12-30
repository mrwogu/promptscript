---
title: Docker
description: 'Run the PromptScript CLI in Docker: image tags, volume mounts, environment variables, and validate or compile commands in containers.'
---

# Docker

Run PromptScript CLI in Docker containers for consistent environments across development and CI/CD.

## Quick Start

Pull the image and validate your PromptScript files:

```bash
# Pull the image
docker pull ghcr.io/mrwogu/promptscript:2

# Validate files in current directory
docker run --rm -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 validate

# Compile to all targets
docker run --rm -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 compile
```

## Image Tags

| Tag      | Description                        | Example                              |
| -------- | ---------------------------------- | ------------------------------------ |
| `latest` | Latest stable release              | `ghcr.io/mrwogu/promptscript:latest` |
| `next`   | Latest pre-release (alpha/beta/rc) | `ghcr.io/mrwogu/promptscript:next`   |
| `X.Y.Z`  | Specific version                   | `ghcr.io/mrwogu/promptscript:2.0.0`  |
| `X.Y`    | Latest patch of minor version      | `ghcr.io/mrwogu/promptscript:2.0`    |
| `X`      | Latest minor of major version      | `ghcr.io/mrwogu/promptscript:2`      |

All tags are generated automatically by CI/CD when a new version is released.

The examples on this page use the major version tag. With `latest` a pipeline gets the next major
version on the day of its release, with its breaking changes.

For production environments, pin to a specific version:

```bash
docker pull ghcr.io/mrwogu/promptscript:2.0.0
```

## Basic Usage

### Initialize a New Project

```bash
docker run --rm -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 \
  init --name myproject --targets github claude opencode gemini
```

### Validate PromptScript Files

```bash
# Basic validation
docker run --rm -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 validate

# Strict mode (treat warnings as errors)
docker run --rm -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 validate --strict

# JSON output for parsing
docker run --rm -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 validate --format json
```

### Compile to Target Formats

```bash
# Compile to all configured targets
docker run --rm -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 compile

# Dry run (preview without writing files)
docker run --rm -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 compile --dry-run

# Watch mode for development
docker run --rm -it -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 compile --watch
```

### Check Configuration

```bash
docker run --rm -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 check
```

## Environment Variables

Configure the CLI behavior through environment variables:

| Variable               | Description                           | Example    |
| ---------------------- | ------------------------------------- | ---------- |
| `GITHUB_TOKEN`         | Authentication for private registries | `ghp_xxxx` |
| `PROMPTSCRIPT_VERBOSE` | Enable verbose output                 | `1`        |
| `NO_COLOR`             | Disable colored output                | `1`        |

### Using Environment Variables

```bash
# With private registry authentication
docker run --rm \
  -v $(pwd):/workspace \
  -e GITHUB_TOKEN="$GITHUB_TOKEN" \
  ghcr.io/mrwogu/promptscript:2 pull

# Verbose output
docker run --rm \
  -v $(pwd):/workspace \
  -e PROMPTSCRIPT_VERBOSE=1 \
  ghcr.io/mrwogu/promptscript:2 compile

# Disable colors (useful for CI logs)
docker run --rm \
  -v $(pwd):/workspace \
  -e NO_COLOR=1 \
  ghcr.io/mrwogu/promptscript:2 validate
```

## CI/CD Integration

### GitHub Actions

```yaml
name: PromptScript

on:
  push:
    paths:
      - '.promptscript/**'
      - 'promptscript.yaml'

jobs:
  validate:
    runs-on: ubuntu-latest
    container:
      image: ghcr.io/mrwogu/promptscript:2
    steps:
      - uses: actions/checkout@v4

      - name: Validate
        run: node /app/bin/prs.js validate --strict

      - name: Compile
        run: node /app/bin/prs.js compile

      - name: Check drift
        run: |
          git config --global --add safe.directory "$GITHUB_WORKSPACE"
          if ! git diff --quiet; then
            echo "::error::Compiled files are out of sync"
            exit 1
          fi
```

### GitLab CI

```yaml
promptscript:
  image: ghcr.io/mrwogu/promptscript:2
  script:
    - node /app/bin/prs.js validate --strict
    - node /app/bin/prs.js compile
    - git diff --exit-code
  rules:
    - changes:
        - .promptscript/**/*
        - promptscript.yaml
```

### Jenkins

```groovy
pipeline {
    agent {
        docker {
            image 'ghcr.io/mrwogu/promptscript:2'
        }
    }
    stages {
        stage('Validate') {
            steps {
                sh 'node /app/bin/prs.js validate --strict'
            }
        }
        stage('Compile') {
            steps {
                sh 'node /app/bin/prs.js compile'
            }
        }
        stage('Check Drift') {
            steps {
                sh 'git diff --exit-code'
            }
        }
    }
}
```

### Azure DevOps

```yaml
pool:
  vmImage: 'ubuntu-latest'

container: ghcr.io/mrwogu/promptscript:2

steps:
  - checkout: self

  - script: node /app/bin/prs.js validate --strict
    displayName: 'Validate PromptScript'

  - script: node /app/bin/prs.js compile
    displayName: 'Compile PromptScript'

  - script: git diff --exit-code
    displayName: 'Check drift'
```

## Private Registries

When using a private PromptScript registry, pass your authentication token:

```bash
# Pull from private registry
docker run --rm \
  -v $(pwd):/workspace \
  -e GITHUB_TOKEN="$GITHUB_TOKEN" \
  ghcr.io/mrwogu/promptscript:2 pull

# Compile with registry access
docker run --rm \
  -v $(pwd):/workspace \
  -e GITHUB_TOKEN="$GITHUB_TOKEN" \
  ghcr.io/mrwogu/promptscript:2 compile
```

For CI/CD, use secrets:

```yaml
# GitHub Actions
- name: Compile with registry
  run: |
    docker run --rm \
      -v ${{ github.workspace }}:/workspace \
      -e GITHUB_TOKEN=${{ secrets.REGISTRY_TOKEN }} \
      ghcr.io/mrwogu/promptscript:2 compile
```

## Playground Server

Run the PromptScript playground connected to your local files using Docker:

```bash
# Using docker compose
docker compose up playground

# Or directly
docker run --rm -p 127.0.0.1:3000:3000 -v $(pwd):/workspace \
  ghcr.io/mrwogu/promptscript:2 \
  serve --host 0.0.0.0
```

The server has no authentication. A plain `-p 3000:3000`, which `docker-compose.yaml` also uses, publishes the port on all host interfaces. Use `-p 127.0.0.1:3000:3000` to keep it on your machine. Inside the container the server binds to `0.0.0.0`, so it prints a warning.

The server answers `403` to DNS names other than `localhost`, including a Compose service name. Connect by `localhost` or an IP address. See the [Security note](../reference/cli.md#prs-serve).

Then open: `https://getpromptscript.dev/playground/?server=localhost:3000`. A link with the address of another computer asks before it connects.

The playground will load your local `.prs` files and sync changes in real time. See [`prs serve`](../reference/cli.md#prs-serve) for all options.

For read-only access (e.g. demos or shared environments):

```bash
docker run --rm -p 127.0.0.1:3000:3000 -v $(pwd):/workspace:ro \
  ghcr.io/mrwogu/promptscript:2 \
  serve --host 0.0.0.0 --read-only
```

---

## Building Locally

Build the Docker image from source:

```bash
# Clone the repository
git clone https://github.com/mrwogu/promptscript.git
cd promptscript

# Build the image
docker build -t promptscript:local .

# Test your build
docker run --rm promptscript:local --version
docker run --rm -v $(pwd):/workspace promptscript:local validate
```

## Troubleshooting

### Permission Denied

If you see permission errors when writing files:

```
Error: EACCES: permission denied
```

The container runs as non-root user (UID 1000). Ensure your mounted directory is writable:

```bash
# Check current user ID
id -u

# If not 1000, you may need to adjust permissions or run as root
docker run --rm -u root -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 compile
```

### Git Safe Directory

If you see git errors about unsafe directories:

```
fatal: detected dubious ownership in repository
```

The image configures `/workspace` as a safe directory. Ensure you're mounting to `/workspace`:

```bash
# Correct - mount to /workspace
docker run --rm -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 compile

# Incorrect - different mount point
docker run --rm -v $(pwd):/app ghcr.io/mrwogu/promptscript:2 compile
```

### Interactive Commands

For commands that require input (like `init` without flags), use `-it`:

```bash
docker run --rm -it -v $(pwd):/workspace ghcr.io/mrwogu/promptscript:2 init
```

### Container Not Found

If the image pull fails:

```bash
# Verify you can access GitHub Container Registry
docker login ghcr.io

# Try pulling with explicit registry
docker pull ghcr.io/mrwogu/promptscript:2
```

### Debug Mode

Enable verbose output for troubleshooting:

```bash
docker run --rm \
  -v $(pwd):/workspace \
  -e PROMPTSCRIPT_VERBOSE=1 \
  ghcr.io/mrwogu/promptscript:2 compile
```

### Shell Access

For debugging, access the container shell:

```bash
docker run --rm -it --entrypoint sh ghcr.io/mrwogu/promptscript:2
```

## Image Details

| Property          | Value                        |
| ----------------- | ---------------------------- |
| Base image        | `node:24-alpine`             |
| Working directory | `/workspace`                 |
| User              | `node` (UID 1000)            |
| Entrypoint        | `node /app/bin/prs.js`       |
| Platforms         | `linux/amd64`, `linux/arm64` |

The image includes:

- Node.js 24 runtime
- Git (required for `prs pull`)
- PromptScript CLI with production dependencies

## See Also

- [CI/CD Integration](ci.md) - npm-based CI/CD configuration
- [CLI Reference](../reference/cli.md) - Full CLI command reference
- [Configuration](../reference/config.md) - `promptscript.yaml` options

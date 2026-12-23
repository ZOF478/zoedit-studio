# syntax=docker/dockerfile:1
# Zoedit Studio REST API + MCP server (and dashboard) container image.

FROM node:22-bookworm-slim

ENV npm_config_update_notifier=false \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4789 \
    DATA_DIR=/data

# ffmpeg/ffprobe are required for video rendering and audio duration probing.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install root dependencies first (better layer caching).
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# Install dashboard/API dependencies.
COPY dashboard/package.json dashboard/package-lock.json ./dashboard/
RUN npm --prefix dashboard ci --legacy-peer-deps --no-audit --no-fund

# Copy the application sources.
COPY . .

# Build the Remotion bundle and the dashboard UI, and pre-fetch the Remotion browser.
RUN npm run build \
    && npm --prefix dashboard run build \
    && (./node_modules/.bin/remotion browser ensure || true)

# Runtime state + generated media live in volumes.
RUN mkdir -p /data /app/out /app/public/audio
VOLUME ["/data", "/app/out", "/app/public/audio", "/root/.zoedit-studio"]

EXPOSE 4789

# The server mounts the dashboard, /api/v1 and /mcp on the same port.
CMD ["node", "dashboard/node_modules/tsx/dist/cli.mjs", "dashboard/server.ts"]

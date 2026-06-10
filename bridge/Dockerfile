# WhatsApp R1 bridge
FROM node:20-bookworm-slim

# ffmpeg is required to transcode voice notes (in + out).
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first for better layer caching.
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY src ./src

# Session + chat cache live here; mount a volume so you stay linked.
ENV DATA_DIR=/app/data
RUN mkdir -p /app/data
VOLUME ["/app/data"]

EXPOSE 8787
CMD ["node", "src/server.js"]

# WhatsApp R1 bridge
FROM node:20-bookworm-slim

# ffmpeg transcodes voice notes; git is needed because Baileys pulls its
# libsignal dependency from a git URL.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates git \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Trust optional host CA bundles — needed on networks / antivirus that
# intercept TLS (otherwise npm + Baileys hit UNABLE_TO_VERIFY_LEAF_SIGNATURE).
# Any *.crt dropped in certs/ is merged into the system store, which git and
# curl already use; with no certs present this is a no-op.
COPY certs/ /usr/local/share/ca-certificates/host-extra/
RUN update-ca-certificates
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt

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

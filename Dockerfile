FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && find node_modules -name '*.map' -delete

FROM alpine:3 AS talosctl
ARG TARGETARCH
ARG TALOS_VERSION=v1.15.0
# Prüfsummen fest hinterlegt. Beim Anheben der Version aus sha256sum.txt der Veröffentlichung übernehmen.
RUN case "$TARGETARCH" in \
      amd64) sum=609de34d0484df86edd70c75b6718e5de7260f11ca7b55cd68bc629d8fccd8da ;; \
      arm64) sum=039f7b831dabb96a7811d9e7330a974e9cbf16d6e6f81406a54b1a47ec146399 ;; \
      *) exit 1 ;; esac \
 && wget -q -O /talosctl "https://github.com/siderolabs/talos/releases/download/${TALOS_VERSION}/talosctl-linux-${TARGETARCH}" \
 && echo "$sum  /talosctl" | sha256sum -c - && chmod 0755 /talosctl

FROM node:26-alpine
LABEL org.opencontainers.image.source=https://github.com/dhartmann1979/TalosVirtManager
WORKDIR /app
ENV NODE_ENV=production
# Paketverwaltung wird zur Laufzeit nicht gebraucht: weniger Angriffsfläche.
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn* /opt/yarn*
COPY --from=talosctl /talosctl /usr/local/bin/talosctl
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY web ./web
USER 1000
EXPOSE 8443
CMD ["node", "--max-old-space-size=256", "server/index.js"]

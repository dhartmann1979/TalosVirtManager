FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM alpine:3 AS talosctl
ARG TARGETARCH
ARG TALOS_VERSION=v1.15.0
RUN wget -q "https://github.com/siderolabs/talos/releases/download/${TALOS_VERSION}/talosctl-linux-${TARGETARCH}" \
 && wget -q "https://github.com/siderolabs/talos/releases/download/${TALOS_VERSION}/sha256sum.txt" \
 && grep " talosctl-linux-${TARGETARCH}$" sha256sum.txt | sha256sum -c - \
 && install -m 0755 "talosctl-linux-${TARGETARCH}" /talosctl

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=talosctl /talosctl /usr/local/bin/talosctl
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY web ./web
USER 1000
EXPOSE 8443
CMD ["node", "server/index.js"]

# walletd — af-wallet Go backend.
#
# Build context is the REPO ROOT (the Go module lives in backend/):
#   docker build -f deploy/Dockerfile -t af-wallet/walletd .
# or from deploy/:  docker build -f Dockerfile -t af-wallet/walletd ..
#
# deploy/Dockerfile.dockerignore (BuildKit) trims the context to backend/ only.

# ---- build stage -----------------------------------------------------------
FROM golang:1.23 AS build
WORKDIR /src

# Cache module downloads separately from source changes.
COPY backend/go.mod backend/go.sum ./
RUN go mod download

COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/walletd ./cmd/walletd

# ---- runtime stage ---------------------------------------------------------
# alpine (not distroless) so the compose healthcheck can use busybox wget.
# The base image ships ca-certificates-bundle, needed for HTTPS upstreams.
FROM alpine:3.21

RUN adduser -D -H -u 10001 walletd
COPY --from=build /out/walletd /usr/local/bin/walletd

USER walletd
EXPOSE 8080

# Config is mounted read-only by docker-compose.yml.
ENTRYPOINT ["/usr/local/bin/walletd", "-config", "/etc/walletd/config.yaml"]

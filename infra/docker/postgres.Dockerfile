# syntax=docker/dockerfile:1.7
# Preserve Debian/glibc PostgreSQL compatibility; refresh OS fixes and the entrypoint privilege helper.
FROM golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e AS gosu-builder
ADD --checksum=sha256:2b70da8a5480fafedc16bb1fc91b572f064d03df736cbd91a616af2f1b66ab51 https://codeload.github.com/tianon/gosu/tar.gz/29b939aa5bd4dc588af765b8248f6e39150d2565 /tmp/gosu.tar.gz
RUN mkdir /src && tar -xzf /tmp/gosu.tar.gz -C /src --strip-components=1
WORKDIR /src
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags="-s -w" -o /gosu .

FROM postgres:17.12-bookworm@sha256:b05ed042e6779f57c6a9b67eb475035c254a7ac8b6dfb1280491aa5bd83da3b8
ARG STUDIO_SOURCE_SHA=development
LABEL org.opencontainers.image.revision=$STUDIO_SOURCE_SHA
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get dist-upgrade -y && DEBIAN_FRONTEND=noninteractive apt-get purge -y gnupg gpg dirmngr && DEBIAN_FRONTEND=noninteractive apt-get autoremove --purge -y && rm -rf /var/lib/apt/lists/*
COPY --from=gosu-builder --chmod=0755 /gosu /usr/local/bin/gosu
RUN gosu nobody true

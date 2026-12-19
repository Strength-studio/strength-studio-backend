# syntax=docker/dockerfile:1.7
# Preserve Debian/glibc PostgreSQL compatibility; refresh OS fixes and the entrypoint privilege helper.
FROM golang:1.27.4-bookworm@sha256:ce59b41415e2524ae99926fe1f37ce48ba8c194dcbd2a56a65436cdcefa2bd34 AS gosu-builder
ADD --checksum=sha256:2b70da8a5480fafedc16bb1fc91b572f064d03df736cbd91a616af2f1b66ab51 https://codeload.github.com/tianon/gosu/tar.gz/29b939aa5bd4dc588af765b8248f6e39150d2565 /tmp/gosu.tar.gz
RUN mkdir /src && tar -xzf /tmp/gosu.tar.gz -C /src --strip-components=1
WORKDIR /src
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags="-s -w" -o /gosu .

FROM postgres:17.12-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7
ARG STUDIO_SOURCE_SHA=development
LABEL org.opencontainers.image.revision=$STUDIO_SOURCE_SHA
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get dist-upgrade -y && rm -rf /var/lib/apt/lists/*
COPY --from=gosu-builder --chmod=0755 /gosu /usr/local/bin/gosu
RUN gosu nobody true

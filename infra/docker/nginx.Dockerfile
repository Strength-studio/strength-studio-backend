# syntax=docker/dockerfile:1.7
FROM nginx:1.30.8-alpine@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3
ARG STUDIO_SOURCE_SHA=development
LABEL org.opencontainers.image.revision=$STUDIO_SOURCE_SHA
RUN apk upgrade --no-cache
